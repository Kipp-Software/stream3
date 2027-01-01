import {
  equalAutomationValues,
  isAutomationValue,
  type AutomationInput,
  type AutomationStep,
  type AutomationValue,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

export type ValueStep = Extract<AutomationStep, { type: "value" }>;
/** Absence and persisted null intentionally have different increment semantics. */
export function nextAutomationValue(
  operation: ValueStep["operation"],
  value: AutomationValue,
  previous: AutomationValue | undefined,
): AutomationValue {
  if (!isAutomationValue(value))
    throw new RequestError(
      "Value exceeds JSON limits (64 KiB, 4 levels, 100 items, 64 object keys)",
      422,
    );
  if (operation === "set") return structuredClone(value);
  if (operation === "compare-set")
    throw new RequestError("Compare-set requires an explicit expectation", 422);
  if (typeof value !== "number")
    throw new RequestError("Only numeric values can be incremented", 409);
  if (previous !== undefined && typeof previous !== "number")
    throw new RequestError("Only numeric values can be incremented", 409);
  const next =
    operation === "max"
      ? Math.max(previous === undefined ? value : Number(previous), value)
      : Number(previous ?? 0) + value;
  if (!Number.isFinite(next))
    throw new RequestError("Value is not finite", 409);
  return next;
}
export function compareAutomationValue(
  previous: AutomationValue | undefined,
  expectation: ValueStep["expectation"],
  value: AutomationValue,
) {
  if (!expectation)
    throw new RequestError("Compare-set requires an explicit expectation", 422);
  const beforeExists = previous !== undefined;
  const applied =
    expectation.type === "missing"
      ? !beforeExists
      : beforeExists && equalAutomationValues(previous, expectation.value);
  return {
    applied,
    beforeExists,
    afterExists: applied || beforeExists,
    before: previous ?? null,
    after: applied
      ? nextAutomationValue("set", value, previous)
      : (previous ?? null),
  };
}
export function automationValueScope(
  input: AutomationInput,
  scope: Exclude<ValueStep["scope"], "local">,
) {
  switch (scope) {
    case "global":
      return "global";
    case "temporary_global":
      return "temporary:global";
    case "stream_viewer":
      if (
        !input.userId ||
        input.type !== "chat" ||
        typeof input.fields.channel_id !== "string" ||
        !input.fields.channel_id
      )
        throw new RequestError(
          "This step requires a verified viewer and channel from a chat command",
          409,
        );
      if (!input.broadcastId)
        throw new RequestError(
          "No broadcast identity is available. Start a broadcast and try again.",
          409,
        );
      return (
        "broadcast:" +
        JSON.stringify([
          input.broadcastId,
          input.source,
          input.fields.channel_id,
          input.userId,
        ])
      );
    case "viewer":
    case "temporary_viewer":
      if (!input.userId)
        throw new RequestError(
          "This trigger has no verified viewer identity",
          409,
        );
      return `${scope === "temporary_viewer" ? "temporary:" : ""}viewer:${input.source}:${input.userId}`;
  }
}
