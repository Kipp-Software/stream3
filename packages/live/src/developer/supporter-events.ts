import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  isSupporterEvent,
  supporterEventCatalog,
  type DeveloperAutomationEventData,
  type NativeWebhookProvider,
  type PlatformEvent,
} from "@stream3/contracts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import { integrationConnections } from "../integrations/schema.ts";
import { pluginWebhooks } from "../plugins/schema.ts";
import { appendDeveloperEvent } from "./events.ts";

// Out-of-band evidence supplied by an authenticated owner. Never accept this
// as an event property or reconstruct it from activity display fields.
export type SupporterAdmission = {
  connectionId: string;
  revision: number;
} & (
  | { kind: "webhook"; provider: NativeWebhookProvider }
  | {
      kind: "socket";
      provider: "streamlabs" | "streamelements";
      isCurrent: () => boolean;
    }
);

const changed = () =>
  new AutomationInputAdmissionError(
    "superseded",
    "The supporter connection changed before event admission.",
  );

/** Called inside the owner's metric receipt transaction, after duplicate checks.
 * The same source ID or a matching event name alone never grants authority. */
export const appendDeveloperSupporterEvent = (
  db: EffectSQLiteNodeDatabase,
  input: PlatformEvent,
  owner: SupporterAdmission,
) =>
  Effect.gen(function* () {
    if (input.test) return;
    const { connectionId, provider, revision } = owner;
    if (input.sourceId !== connectionId) throw changed();
    if (owner.kind === "webhook") {
      const row = yield* db
        .select({ id: pluginWebhooks.id })
        .from(pluginWebhooks)
        .where(
          and(
            eq(pluginWebhooks.id, connectionId),
            eq(pluginWebhooks.provider, owner.provider),
            eq(pluginWebhooks.revision, revision),
            eq(pluginWebhooks.enabled, true),
          ),
        )
        .get();
      if (!row) throw changed();
    } else {
      if (!owner.isCurrent() || connectionId !== provider) throw changed();
      const row = yield* db
        .select({ id: integrationConnections.id })
        .from(integrationConnections)
        .where(
          and(
            eq(integrationConnections.id, connectionId),
            eq(integrationConnections.enabled, true),
            eq(integrationConnections.revision, revision),
          ),
        )
        .get();
      if (!row) throw changed();
    }
    const event = provider + ":" + input.type;
    if (!isSupporterEvent(event)) return;
    const payload = input.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      throw new AutomationInputAdmissionError(
        "invalid",
        "Expected normalized supporter data",
      );
    const decoded = yield* Schema.decodeUnknownEffect(
      supporterEventCatalog[event].payload,
    )({
      ...payload,
      connection_id: connectionId,
      ...(provider === "kofi" && Reflect.get(payload, "is_public") !== true
        ? { message: "" }
        : {}),
    }).pipe(
      Effect.mapError(
        () =>
          new AutomationInputAdmissionError(
            "invalid",
            "Invalid normalized supporter event.",
          ),
      ),
    );
    // The exact projection schema above validates the discriminated payload.
    const resource = { type: "connection", connectionId } as const;
    const data = {
      event,
      resource,
      fields: decoded,
    } as DeveloperAutomationEventData;
    yield* appendDeveloperEvent(db, {
      type: "automation.event",
      version: 1,
      id: createHash("sha256")
        .update(JSON.stringify([event, resource, input.id]))
        .digest("hex"),
      occurredAt: input.observedAt,
      data,
    });
  });
