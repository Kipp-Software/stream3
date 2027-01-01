import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  ApiInput,
  AutomationInput,
  CommunityConfiguration,
  HueApproval,
  HueCertificate,
  HueResource,
} from "@stream3/contracts";
import type { PluginWebhookVault } from "../plugins/vault.ts";
import type { hueBridge } from "./hue.ts";
import { RequestError } from "@stream3/workflows/errors";

type Bridge = ReturnType<typeof hueBridge>;
type Connect = ApiInput<"/api/community-settings/hue-connect">;
type Save = ApiInput<"/api/community-settings/save">;
type Offer = {
  revision: number;
  bridge: HueCertificate;
  token: string;
  resources: readonly HueResource[];
  expire: NodeJS.Timeout;
};
type Subscription = { binding: HueApproval; reference: string };
type Session = {
  controller: AbortController;
  candidates: Map<string, HueApproval>;
  active?: string;
};
type Dispatch = (
  input: AutomationInput,
  allows: (appId: string | undefined) => boolean,
) => Promise<void>;
const key = ({ address, fingerprint }: HueCertificate) =>
  address + ":" + fingerprint;
/** One stream per pinned bridge. Admit each event only against current owner selections. */
export function hueAccess(vault: PluginWebhookVault, adapter: Bridge | null) {
  const offers = new Map<string, Offer & { ticket: string }>();
  const subscribers = new Map<string, Subscription>();
  const sessions = new Map<string, Session>();
  let dispatch: Dispatch | undefined;
  function clearOffer(app: string) {
    const offer = offers.get(app);
    if (offer) clearTimeout(offer.expire);
    offers.delete(app);
  }
  async function connect(
    input: Connect,
    bridge: HueCertificate,
    reference: string | undefined,
    signal: AbortSignal,
  ) {
    if (!adapter) throw new RequestError("Hue is unavailable.", 403);
    const token = reference
      ? await vault.read(reference)
      : await adapter.pair(bridge, signal);
    if (!token) throw new RequestError("Pair this bridge first.", 403);
    const catalog = await adapter.catalog(bridge, token, signal);
    signal.throwIfAborted();
    if (!catalog.resources.length)
      throw new RequestError(
        "This bridge has no selectable lights or buttons.",
        422,
      );
    clearOffer(input.appId);
    if (offers.size >= 32)
      throw new RequestError("Finish a pending Hue setup first.", 429);
    const ticket = randomUUID();
    const expire = setTimeout(() => clearOffer(input.appId), 10 * 60_000);
    expire.unref();
    offers.set(input.appId, {
      ticket,
      bridge,
      token,
      resources: catalog.resources,
      revision: input.expectedRevision,
      expire,
    });
    return { ticket, catalog };
  }
  function change(
    config: CommunityConfiguration,
    input: Save,
    changes: Record<string, string | null>,
  ): CommunityConfiguration["hue"] {
    const hue = config.hue;
    if (!hue) {
      if (input.hue !== undefined)
        throw Error("This plugin has no Hue access.");
      return;
    }
    if (input.hue === null) {
      changes[hue.credential] = null;
      return { requestId: hue.requestId, credential: hue.credential };
    }
    if (changes[hue.credential] !== undefined)
      throw Error("Approve Hue devices in bridge setup.");
    if (!input.hue) return hue;
    const offer = offers.get(input.appId);
    if (
      !offer ||
      offer.ticket !== input.hue.ticket ||
      offer.revision !== input.expectedRevision
    )
      throw Error("Refresh the Hue device list before saving.");
    const chosen = new Set(input.hue.selected);
    const resources = offer.resources.filter((row) => chosen.has(row.id));
    if (
      resources.length !== input.hue.selected.length ||
      resources.length !== chosen.size ||
      !resources.length ||
      resources.length > 64
    )
      throw Error("Select up to 64 different devices on the approved bridge.");
    if (
      resources.some((r) => r.kind === "switch") &&
      new Set(
        [...subscribers]
          .filter(([app]) => app !== input.appId)
          .map(([, s]) => key(s.binding)),
      ).add(key(offer.bridge)).size > 32
    )
      throw Error("Up to 32 bridges may stream switch events.");
    changes[hue.credential] = offer.token;
    const { address, fingerprint, identity } = offer.bridge;
    return {
      ...hue,
      binding: { address, fingerprint, identity, resources, approved: true },
    };
  }
  async function consume(id: string, session: Session, bridge: Bridge) {
    const { signal } = session.controller;
    let delay = 1000;
    while (!signal.aborted) {
      // Pairings are independent. A missing key or rejected stream must
      // not strand other subscribers to this bridge behind a failing key.
      for (const [reference, binding] of session.candidates) {
        if (signal.aborted) break;
        session.active = reference;
        try {
          const token = await vault.read(reference);
          if (!token || signal.aborted) continue;
          await bridge.watch(binding, token, signal, async (event) => {
            if (!dispatch || signal.aborted) return;
            delay = 1000;
            // Admission can wait on the automation transaction. Require
            // the same grant at observation and admission, even on re-pair.
            const recipients = new Map<string, Subscription>();
            for (const [app, sub] of subscribers) {
              if (
                key(sub.binding) === id &&
                sub.binding.resources.some(
                  (row) =>
                    row.kind === "switch" && row.id === event.fields.switchId,
                )
              )
                recipients.set(app, sub);
            }
            if (!recipients.size) return;
            try {
              await dispatch(
                {
                  id: event.id,
                  type: "event",
                  source: "hue",
                  event: "switch",
                  userId: "",
                  fields: event.fields,
                },
                (app) =>
                  !signal.aborted &&
                  !!app &&
                  recipients.has(app) &&
                  recipients.get(app) === subscribers.get(app),
              );
            } catch {
              // A local admission failure must not discard later presses
              // in this batch or restart a healthy stream.
              console.warn(
                "Hue switch delivery failed. A press may be missing.",
              );
            }
          });
        } catch {
          // Never log a bridge response, user key or address.
        }
      }
      if (signal.aborted) break;
      delete session.active;
      console.warn(
        "Hue switch stream interrupted. Some presses may be missing. Reconnecting.",
      );
      await sleep(delay, undefined, { signal }).catch(() => undefined);
      delay = Math.min(60_000, delay * 2);
    }
  }
  function reconcile() {
    const required = new Map<string, Map<string, HueApproval>>();
    if (dispatch && adapter) {
      for (const { binding, reference } of subscribers.values()) {
        const id = key(binding);
        const candidates = required.get(id) ?? new Map<string, HueApproval>();
        candidates.set(reference, binding);
        required.set(id, candidates);
      }
    }
    for (const [id, session] of sessions) {
      const candidates = required.get(id);
      // Keep a healthy stream when another app joins or leaves. While
      // backing off, a newly paired credential warrants an immediate try.
      if (
        candidates &&
        (session.active
          ? candidates.has(session.active)
          : [...candidates.keys()].every((ref) => session.candidates.has(ref)))
      ) {
        // Update the live iterator so failover skips revoked references
        // and includes keys paired while the current stream was open.
        for (const ref of session.candidates.keys())
          if (!candidates.has(ref)) session.candidates.delete(ref);
        for (const [ref, binding] of candidates)
          session.candidates.set(ref, binding);
        continue;
      }
      session.controller.abort();
      sessions.delete(id);
    }
    if (!adapter || !dispatch) return;
    for (const [id, candidates] of required) {
      if (sessions.has(id)) continue;
      const session = { controller: new AbortController(), candidates };
      sessions.set(id, session);
      void consume(id, session, adapter);
    }
  }
  return {
    connect,
    change,
    suspend(app: string) {
      // Preserve setup tickets until the settings mutation has settled.
      if (subscribers.delete(app)) reconcile();
    },
    index(
      app: string,
      configuration?: CommunityConfiguration,
      references?: Record<string, string>,
    ) {
      if (offers.get(app)?.revision !== configuration?.revision)
        clearOffer(app);
      const device = configuration?.hue;
      const reference = device && references?.[device.credential];
      if (
        reference &&
        device?.binding?.resources.some((row) => row.kind === "switch")
      ) {
        // A changed Hue approval always receives a new vault reference.
        // Unrelated settings saves must not invalidate an in-flight press.
        if (subscribers.get(app)?.reference !== reference)
          subscribers.set(app, { binding: device.binding, reference });
      } else subscribers.delete(app);
      reconcile();
    },
    start: (accept: Dispatch) => {
      dispatch = accept;
      reconcile();
    },
    close() {
      dispatch = undefined;
      reconcile();
      subscribers.clear();
      for (const app of offers.keys()) clearOffer(app);
    },
  };
}
