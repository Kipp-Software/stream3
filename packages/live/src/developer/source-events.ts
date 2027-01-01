import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  AutomationRuntimeFieldsSchema,
  developerEventDefinitions,
  isSupporterEvent,
  developerAutomationEventCatalog,
  type DeveloperAutomationEventId,
  type DeveloperEvent,
  type DeveloperAutomationEventData,
  type DeveloperAutomationEventGrant,
  type DeveloperEventResource,
  type AutomationInput,
} from "@stream3/contracts";
import type { EventInterest } from "../automation/event-demand.ts";
import { appendDeveloperEvents } from "./events.ts";

const catalog: Readonly<
  Record<string, { payload: Schema.Top & { readonly DecodingServices: never } }>
> = developerEventDefinitions;

/** No fallback to a host-wide scope when an account/connection identity is absent. */
export function developerAutomationEventResource(
  event: DeveloperAutomationEventId,
  fields: AutomationInput["fields"],
): DeveloperEventResource | undefined {
  const entry = developerAutomationEventCatalog[event];
  switch (entry.resource) {
    case "host":
      return { type: "host" };
    case "webhook":
      // Generic webhook names and fields are never evidence of authentication.
      return undefined;
    case "custom": {
      const name = fields[entry.identityField];
      return typeof name === "string" && name.trim()
        ? { type: "custom", name }
        : undefined;
    }
    case "account": {
      const accountId = fields[entry.identityField];
      return typeof accountId === "string" && accountId.length > 0
        ? { type: "account", accountId }
        : undefined;
    }
    case "connection": {
      const connectionId = fields[entry.identityField];
      return typeof connectionId === "string" && connectionId.length > 0
        ? { type: "connection", connectionId }
        : undefined;
    }
  }
}
export function developerAutomationEventInterest(
  rule: DeveloperAutomationEventGrant,
): EventInterest {
  const separator = rule.event.indexOf(":");
  return {
    type: "event",
    source: rule.event.slice(0, separator),
    event: rule.event.slice(separator + 1),
    ...(rule.event.startsWith("obs:") && rule.resource.type === "connection"
      ? { connectionId: rule.resource.connectionId }
      : {}),
    ...(rule.resource.type === "account"
      ? { accountId: rule.resource.accountId }
      : {}),
  };
}
function isDeveloperAutomationEventId(
  id: string,
): id is DeveloperAutomationEventId {
  // Only verified metric intake may publish a supporter observation. A local
  // action or custom source can produce the same strings and is not authoritative.
  return (
    id !== "webhook:custom" &&
    !isSupporterEvent(id) &&
    Object.hasOwn(developerAutomationEventCatalog, id)
  );
}
/** Called inside source acceptance, before the no-matching-automation fast path. */
export const appendDeveloperSourceEvents = (
  orm: EffectSQLiteNodeDatabase,
  inputs: readonly AutomationInput[],
  shared?: AutomationInput["fields"],
) =>
  Effect.gen(function* () {
    const batch: {
      event: Extract<DeveloperEvent, { type: "automation.event" }>;
      test: boolean;
    }[] = [];
    const project = (
      input: AutomationInput,
      id: DeveloperAutomationEventId,
    ) => {
      const resource = developerAutomationEventResource(id, input.fields);
      if (!resource) return;
      // A local event may contain arbitrary private fields, including one called
      // "shared". Only fields explicitly selected by the emitter cross.
      const payload =
        id === "core:custom"
          ? {
              name: input.fields.name,
              ...(shared ? { shared } : {}),
            }
          : input.fields;
      const fields = Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
        Schema.decodeUnknownSync(catalog[id]!.payload)(payload),
      );
      const eventId = createHash("sha256")
        .update(JSON.stringify([id, resource, input.id]))
        .digest("hex");
      // The selected catalog schema validates the generated payload union
      const data = {
        event: id,
        resource,
        fields,
      } as DeveloperAutomationEventData;
      batch.push({
        event: {
          version: 1,
          id: eventId,
          type: "automation.event",
          occurredAt: Date.now(),
          data,
        },
        test: input.fields.isTest === true,
      });
    };
    for (const input of inputs) {
      if (input.type !== "event") continue;
      const id = `${input.source}:${input.event}`;
      if (isDeveloperAutomationEventId(id)) project(input, id);
      // One OBS observation can match both a specialized event and a
      // separately granted protocol event. Decode each through its own schema.
      if (
        input.source === "obs" &&
        input.event !== "obs.protocol" &&
        input.fields.protocol_event !== undefined &&
        input.fields.protocol_data !== undefined
      )
        project(input, "obs:obs.protocol");
    }
    if (batch.length) yield* appendDeveloperEvents(orm, batch);
  });
