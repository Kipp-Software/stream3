import {
  dispatchVariant,
  obsTriggerEvents,
  type automationTriggerCatalog,
  type AutomationDefinition,
  type AutomationInput,
  type AutomationSaved,
} from "@stream3/contracts";
type Trigger = AutomationDefinition["triggers"][number];
type Route = readonly [AutomationInput["type"], string, string];
export { obsTriggerEvents } from "@stream3/contracts";
const routes = {
  manual: () => ["manual", "", ""],
  timer: () => ["timer", "", ""],
  cron: () => ["timer", "", ""],
  chat: (t) => ["chat", t.provider, ""],
  event: (t) => ["event", t.source ?? "", t.event],
  obs: (t) => ["event", "obs", obsTriggerEvents[t.event]],
  value: () => ["event", "", "automation.value"],
} satisfies {
  [K in Trigger["type"]]: (
    trigger: Extract<Trigger, { type: K }>,
    context: void,
  ) => readonly [
    (typeof automationTriggerCatalog)[K]["inputKind"],
    string,
    string,
  ];
};
const route = (trigger: Trigger) =>
  dispatchVariant<Trigger, void, Route>(routes, trigger, undefined);

/** A called handler inherits the root input without running its own admission filters. */
export function acceptsTriggerInput(child: Trigger, input: Trigger) {
  const [type, source, event] = route(child);
  const [incoming, origin, name] = route(input);
  if (type !== incoming || (source && source !== origin) || event !== name)
    return false;
  if (type === "timer") return child.type === input.type;
  if (child.type === "chat" && input.type === "chat")
    return (child.arguments ?? []).every((field) => {
      const arg = input.arguments?.find((item) => item.name === field.name);
      return arg
        ? arg.type === field.type && (arg.required || !field.required)
        : !field.required;
    });
  if (child.type === "event" && child.customEvent) {
    const expected = child.customEvent;
    const supplied = input.type === "event" ? input.customEvent : undefined;
    return (
      expected.name === supplied?.name &&
      Object.entries(expected.fields).every(
        ([key, kind]) => supplied.fields[key] === kind,
      )
    );
  }
  return true;
}

/** Conservative routing only; full matching/permissions/conditions run once at admission. */
export function automationTriggerIndex<T>(
  items: readonly T[],
  saved: (item: T) => AutomationSaved,
) {
  const buckets = new Map<string, Set<T>>();
  const position = new Map<T, number>();
  let trackingFirstWords = false;
  const untilReset = new Set<string>();
  for (const [i, item] of items.entries()) {
    position.set(item, i);
    const definition = saved(item);
    for (const trigger of definition.definition.triggers) {
      if (trigger.enabled === false) continue;
      if (trigger.type === "chat" && trigger.mode === "first") {
        if (trigger.firstWordsPolicy !== "until-reset")
          trackingFirstWords = true;
        else if (definition.enabled) untilReset.add(trigger.provider);
      }
      // Disabled matches still produce admission diagnostics; execution rejects them.
      const key = JSON.stringify(route(trigger));
      let bucket = buckets.get(key);
      if (!bucket) buckets.set(key, (bucket = new Set()));
      bucket.add(item);
    }
  }
  return {
    trackingFirstWords,
    untilReset,
    candidates(input: AutomationInput): T[] {
      const result = new Set<T>();
      const event = input.type === "event" ? input.event : "";
      for (const source of new Set(["", input.source]))
        for (const routeEvent of new Set([
          event,
          ...(input.type === "event" &&
          input.source === "obs" &&
          typeof input.fields.protocol_event === "string"
            ? ["obs.protocol"]
            : []),
        ]))
          for (const item of buckets.get(
            JSON.stringify([input.type, source, routeEvent]),
          ) ?? [])
            result.add(item);
      return [...result].sort((a, b) => position.get(a)! - position.get(b)!);
    },
  };
}
