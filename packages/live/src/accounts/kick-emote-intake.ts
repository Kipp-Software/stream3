import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  KickEmoteBroadcasterSchema,
  KickEmoteFieldsSchema,
  KickUserIdSchema,
  type AutomationInput,
  type KickEmoteBroadcaster,
} from "@stream3/contracts";
import { PersistenceError, workflow, type Workflow } from "@stream3/workflows";
import { AutomationInputAdmissionError } from "../activity-journal";
import type {
  ChannelEmoteChange,
  ChannelEmoteObservation,
} from "./emote-observer";
export type KickEmoteAdmission = {
  accountId: string;
  changes: readonly ChannelEmoteChange[];
  observation: ChannelEmoteObservation;
  broadcaster?: KickEmoteBroadcaster;
  isCurrent: () => boolean;
  accept: (
    inputs: readonly AutomationInput[],
    observedAt: number,
    fence: { isCurrent: () => boolean },
  ) => Workflow<unknown>;
  retrying?: (waiting: boolean) => void;
};
const invalid = () =>
  new AutomationInputAdmissionError(
    "invalid",
    "Kick emote batch has invalid or unsupported captured identity, time or selected fields.",
  );
const superseded = () =>
  new AutomationInputAdmissionError(
    "superseded",
    "Kick emote observation or account was superseded before admission.",
  );
/** A callback retains one immutable SQL batch while its owning observer awaits acknowledgement. */
export function admitKickEmoteBatch(
  options: KickEmoteAdmission,
): Workflow<void> {
  let inputs: readonly AutomationInput[], observedAt: number;
  const accountCurrent = options.isCurrent,
    resourceCurrent = options.observation.isCurrent,
    accept = options.accept,
    retrying = options.retrying,
    current = () => accountCurrent() && resourceCurrent();
  try {
    const accountId = Schema.decodeUnknownSync(KickUserIdSchema)(
      options.accountId,
    );
    const changes = structuredClone(options.changes);
    const { epoch, sequence } = options.observation;
    observedAt = options.observation.observedAt;
    if (
      !changes.length ||
      changes.length > 100 ||
      typeof epoch !== "string" ||
      !epoch ||
      epoch.length > 100 ||
      !Number.isSafeInteger(sequence) ||
      sequence < 0 ||
      !Number.isSafeInteger(observedAt) ||
      observedAt < 0
    )
      throw invalid();
    const broadcaster = Schema.decodeUnknownSync(KickEmoteBroadcasterSchema)(
      structuredClone(options.broadcaster ?? { broadcastUserId: accountId }),
    );
    if (broadcaster.broadcastUserId !== accountId) throw invalid();
    const suppliedName = broadcaster.broadcastUser !== undefined,
      suppliedImage = !!broadcaster.broadcastUserProfileImage,
      broadcasterStatus =
        suppliedName && suppliedImage
          ? "available"
          : suppliedName || suppliedImage
            ? "partial"
            : "unavailable";
    inputs = Object.freeze(
      Array.from(changes, (change, index) => {
        if (change.action !== "added" && change.action !== "removed")
          throw invalid();
        const fields = Schema.decodeUnknownSync(KickEmoteFieldsSchema)({
          ...broadcaster,
          account_id: accountId,
          broadcaster_user_id: accountId,
          observed_at: new Date(observedAt).toISOString(),
          broadcaster_status: broadcasterStatus,
          emote_provider: "7tv",
          emote_id: change.id,
          emote: change.name,
          imageUrl: change.imageUrl,
        });
        const input = Schema.decodeUnknownSync(AutomationInputSchema)({
          id: `emote:${createHash("sha256")
            .update(JSON.stringify(["kick", accountId, epoch, sequence, index]))
            .digest("hex")}`,
          type: "event",
          source: "kick",
          event: `stream3.kick.7tv.emote.${change.action}`,
          userId: "",
          fields,
        });
        return Object.freeze({ ...input, fields: Object.freeze(input.fields) });
      }),
    );
  } catch {
    return Effect.fail(invalid());
  }
  return workflow(
    Effect.gen(function* () {
      let attempts = 0,
        waiting = false;
      while (true) {
        if (!current()) return yield* Effect.fail(superseded());
        const result = yield* Effect.result(
          accept(inputs, observedAt, { isCurrent: current }),
        );
        if (result._tag === "Success") {
          if (waiting && current()) yield* Effect.sync(() => retrying?.(false));
          return;
        }
        if (!current()) return yield* Effect.fail(superseded());
        if (!(result.failure instanceof PersistenceError))
          return yield* Effect.fail(result.failure);
        waiting = true;
        yield* Effect.sync(() => retrying?.(true));
        const delay = Math.min(30000, 1000 * 2 ** Math.min(attempts++, 5));
        yield* Effect.sleep(delay);
      }
    }),
  );
}
