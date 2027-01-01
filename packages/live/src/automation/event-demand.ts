import { RequestError } from "@stream3/workflows/errors";
import {
  automationObsFields,
  obsProtocolDemandKey,
  obsTriggerEvents,
  type AutomationSaved,
} from "@stream3/contracts";
const nativeCondition = ({ field }: { field: string }) =>
  automationObsFields.some(({ name }) => name === field);
export const maximumEventInterests = 10000;
export type EventInterest =
  | { type: "source"; source: string; accountId?: string }
  | {
      type: "event";
      source: string;
      event: string;
      accountId?: string;
      connectionId?: string;
    };
export function automationEventInterests(
  items: readonly AutomationSaved[],
): EventInterest[] {
  const enabled = items.filter((item) => item.enabled);
  const interests: EventInterest[] = [];
  for (const { definition } of enabled) {
    for (const trigger of definition.triggers) {
      if (trigger.enabled === false) continue;
      if (trigger.type === "obs") {
        interests.push({
          type: "event",
          source: "obs",
          event: obsTriggerEvents[trigger.event],
          ...(trigger.connectionId
            ? { connectionId: trigger.connectionId }
            : {}),
        });
      } else if (trigger.type === "event") {
        interests.push({
          type: "event",
          source: trigger.source ?? "",
          event: trigger.obsEventName
            ? obsProtocolDemandKey(trigger.obsEventName)
            : trigger.event,
          ...(trigger.obsConnectionId
            ? { connectionId: trigger.obsConnectionId }
            : {}),
          ...(trigger.accountId ? { accountId: trigger.accountId } : {}),
        });
      }
    }
  }
  // Trusted native conditions require an observed connection even without
  // an OBS trigger. Pure actions wait until dispatch, including after restore.
  if (
    enabled.some(
      ({ definition }) =>
        definition.conditions.some(nativeCondition) ||
        definition.steps.some(
          (step) =>
            step.enabled !== false &&
            "condition" in step &&
            step.condition &&
            nativeCondition(step.condition),
        ),
    )
  )
    interests.push({ type: "event", source: "obs", event: "obs.connected" });
  if (
    enabled.some((item) =>
      item.definition.triggers.some(
        (trigger) => trigger.type === "chat" && trigger.provider === "twitch",
      ),
    )
  )
    interests.push({
      type: "event",
      source: "twitch",
      event: "channel.chat.message",
    });
  return interests;
}
/** Consumers replace their whole contribution, so disable/delete cannot leave stale demand.
 * Feed owners subscribe once; SDK/webhook consumers use the same contribution boundary. */
export function eventDemand() {
  const consumers = new Map<
    string,
    { interests: readonly EventInterest[]; generation?: number }
  >();
  const listeners = new Set<() => void>();
  return {
    replace(
      consumer: string,
      interests: readonly EventInterest[],
      generation?: number,
    ) {
      const previous = consumers.get(consumer);
      // Persist empty versioned contributions as tombstones: a late deployment
      // must never restore demand after a newer deployment disabled it.
      if (
        previous?.generation !== undefined &&
        (generation === undefined || generation <= previous.generation)
      )
        return;
      if (
        interests.length > maximumEventInterests ||
        (!consumers.has(consumer) && consumers.size >= 1024)
      )
        throw new RequestError("Event demand capacity exceeded", 503);
      const next = [
        ...new Map(
          interests.map((value) => [
            JSON.stringify([
              value.type,
              value.source,
              value.type === "event" ? value.event : "",
              value.accountId ?? "",
              value.type === "event" ? (value.connectionId ?? "") : "",
            ]),
            value.type === "event"
              ? {
                  type: value.type,
                  source: value.source,
                  event: value.event,
                  connectionId: value.connectionId,
                  accountId: value.accountId || undefined,
                }
              : {
                  type: value.type,
                  source: value.source,
                  accountId: value.accountId || undefined,
                },
          ]),
        ).entries(),
      ]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, value]) => value);
      const unchanged =
        JSON.stringify(previous?.interests ?? []) === JSON.stringify(next);
      if (next.length || generation !== undefined)
        consumers.set(consumer, { interests: next, generation });
      else consumers.delete(consumer);
      if (unchanged) return;
      for (const listener of listeners) listener();
    },
    events(
      source: string,
      accountId: string,
      connectionId?: string,
    ): { type: "all" } | { type: "events"; events: ReadonlySet<string> } {
      const events = new Set<string>();
      for (const { interests } of consumers.values())
        for (const interest of interests) {
          if (
            (interest.source && interest.source !== source) ||
            (connectionId !== undefined &&
              (interest.source !== source ||
                (interest.type === "event" &&
                  (interest.connectionId ?? "native") !== connectionId))) ||
            (interest.accountId && interest.accountId !== accountId)
          )
            continue;
          switch (interest.type) {
            case "source":
              return { type: "all" };
            case "event":
              events.add(interest.event);
              break;
          }
        }
      return { type: "events", events };
    },
    subscribe(this: void, listener: () => void) {
      if (listeners.size >= 1024)
        throw new RequestError("Event feed consumer capacity exceeded", 503);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type EventDemand = ReturnType<typeof eventDemand>;

/** Event aliases share one demand decision across provider intake and external consumers. */
export function hasEventDemand(
  demand: EventDemand,
  source: string,
  accountId: string,
  events: readonly string[],
): boolean {
  const selection = demand.events(source, accountId);
  return (
    selection.type === "all" ||
    selection.events.has("") ||
    events.some((event) => selection.events.has(event))
  );
}
