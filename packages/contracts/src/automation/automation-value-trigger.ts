import * as Schema from "effect/Schema";
import type { AutomationRuntimeFields } from "./automation-value";
const broadcastScopeSchema = Schema.Tuple([
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(36)),
  Schema.Literals(["twitch", "youtube", "kick"]),
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
]);
export function broadcastViewerScope(scope: string) {
  if (!scope.startsWith("broadcast:")) return undefined;
  try {
    const [broadcastId, platform, channelId, userId] = Schema.decodeUnknownSync(
      broadcastScopeSchema,
    )(JSON.parse(scope.slice("broadcast:".length)));
    return { broadcastId, platform, channelId, userId };
  } catch {
    return undefined;
  }
}
const persistence = Schema.Literals(["saved", "temporary", "either"]);
const text = Schema.String.check(Schema.isMaxLength(200));
export const AutomationValueTargetSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("global"), persistence }),
  Schema.Struct({
    type: Schema.Literal("viewer"),
    persistence: Schema.Literals(["saved", "temporary", "either", "broadcast"]),
    platform: Schema.Literals([
      "any",
      "twitch",
      "youtube",
      "kick",
      "joysticktv",
    ]),
    userId: text,
    userLogin: text,
  }).check(
    Schema.makeFilter(
      (target) =>
        target.platform !== "joysticktv" ||
        target.persistence !== "broadcast" ||
        "JoystickTV variables support saved and temporary storage",
    ),
  ),
]);
export type AutomationValueTarget = Schema.Schema.Type<
  typeof AutomationValueTargetSchema
>;
// Existing saved definitions retain their exact scope semantics.
export const AutomationValueScopeFilterSchema = Schema.Union([
  Schema.String.check(
    Schema.isPattern(
      /^(temporary:)?(global|viewer:(twitch|youtube|kick|joysticktv):[^:]{1,200})$/,
    ),
  ),
  AutomationValueTargetSchema,
]);
export function automationValueTarget(
  scope: string | AutomationValueTarget,
): AutomationValueTarget {
  if (typeof scope !== "string") return scope;
  const persistence = scope.startsWith("temporary:") ? "temporary" : "saved";
  const parts = scope.replace(/^temporary:/, "").split(":");
  return parts[0] === "global"
    ? { type: "global", persistence }
    : {
        type: "viewer",
        persistence,
        platform: parts[1] as "twitch" | "youtube" | "kick" | "joysticktv",
        userId: parts.slice(2).join(":"),
        userLogin: "",
      };
}
export function matchesAutomationValueTarget(
  scope: string | AutomationValueTarget,
  fields: AutomationRuntimeFields,
): boolean {
  if (typeof scope === "string") return fields.scope === scope;
  if (typeof fields.scope !== "string") return false;
  const broadcast = broadcastViewerScope(fields.scope);
  if (broadcast)
    return (
      scope.type === "viewer" &&
      scope.persistence === "broadcast" &&
      (scope.platform === "any" || scope.platform === broadcast.platform) &&
      (!scope.userId || scope.userId === broadcast.userId) &&
      (!scope.userLogin ||
        (typeof fields.userLogin === "string" &&
          fields.userLogin.toLowerCase() ===
            scope.userLogin.trim().toLowerCase()))
    );
  const match =
    /^(temporary:)?(global|viewer:(twitch|youtube|kick|joysticktv):([^:]+))$/.exec(
      fields.scope,
    );
  if (!match) return false;
  if (
    scope.persistence !== "either" &&
    scope.persistence !== (match[1] ? "temporary" : "saved")
  )
    return false;
  if (scope.type === "global") return match[2] === "global";
  return (
    !!match[3] &&
    (scope.platform === "any" || scope.platform === match[3]) &&
    (!scope.userId || scope.userId === match[4]) &&
    (!scope.userLogin ||
      (typeof fields.userLogin === "string" &&
        fields.userLogin.toLowerCase() ===
          scope.userLogin.trim().toLowerCase()))
  );
}
