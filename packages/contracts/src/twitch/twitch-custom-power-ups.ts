import * as Schema from "effect/Schema";
import { isProviderTimestamp } from "../integrations/provider-time";
import { rewardGroupTargetSchema } from "./reward-groups";
import type { AutomationPlatformOperation } from "../automation/automation-platform";

const integer = (maximum: number, minimum = 0) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const title = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(45),
);
const prompt = Schema.String.check(Schema.isMaxLength(200));
const bits = integer(10000, 10);
const color = Schema.String.check(Schema.isPattern(/^#[\da-fA-F]{6}$/));
const limit = integer(Number.MAX_SAFE_INTEGER);
const cooldown = integer(604800);
const twitch = Schema.Literal("twitch");
const createFields = { title, bits, enabled: Schema.Boolean };
const changeFields = {
  title: Schema.optional(title),
  bits: Schema.optional(bits),
  prompt: Schema.optional(prompt),
  backgroundColor: Schema.optional(color),
  userInputRequired: Schema.optional(Schema.Boolean),
  maxPerStream: Schema.optional(limit),
  maxPerUserPerStream: Schema.optional(limit),
  globalCooldown: Schema.optional(cooldown),
};
const hasChanges = Schema.makeFilter(
  (fields: Readonly<Record<string, unknown>>) =>
    Object.values(fields).some((value) => value !== undefined) ||
    "Choose at least one power-up setting to change.",
);
const changes = Schema.Struct(changeFields).check(hasChanges);
const draftText = Schema.String.check(Schema.isMaxLength(2000));
export function powerUpOperations(draft: boolean) {
  const target = draft ? draftText : id;
  const owner = { provider: twitch, accountId: target };
  const template = draftText.check(Schema.isPattern(/\{\{[^{}]+\}\}/));
  const editableTitle = draft ? draftText : Schema.Union([title, template]);
  const enabled = Schema.Literals(["enabled", "disabled", "toggle"]);
  const paused = Schema.Literals(["paused", "unpaused", "toggle"]);
  const group = rewardGroupTargetSchema(draft);
  return {
    "power-up-list": Schema.Struct({
      type: Schema.Literal("power-up-list"),
      ...owner,
      powerUpId: Schema.optional(target),
      manageableOnly: Schema.optional(Schema.Boolean),
      offset: Schema.optional(integer(49)),
    }).check(
      Schema.makeFilter(
        (x) =>
          draft ||
          !x.powerUpId ||
          !x.offset ||
          "Choose an ID or a page offset.",
      ),
    ),
    "power-up-create": Schema.Struct({
      type: Schema.Literal("power-up-create"),
      ...owner,
      title: editableTitle,
      bits: draft ? Schema.Number : bits,
      enabled: Schema.Boolean,
    }),
    "power-up-update": Schema.Struct({
      type: Schema.Literal("power-up-update"),
      ...owner,
      powerUpId: target,
      changes: draft
        ? Schema.Struct({
            ...changeFields,
            title: Schema.optional(draftText),
            prompt: Schema.optional(draftText),
            bits: Schema.optional(Schema.Number),
            backgroundColor: Schema.optional(draftText),
            maxPerStream: Schema.optional(Schema.Number),
            maxPerUserPerStream: Schema.optional(Schema.Number),
            globalCooldown: Schema.optional(Schema.Number),
          })
        : Schema.Struct({
            ...changeFields,
            title: Schema.optional(editableTitle),
            prompt: Schema.optional(Schema.Union([prompt, template])),
            backgroundColor: Schema.optional(Schema.Union([color, template])),
          }).check(hasChanges),
    }),
    "power-up-enabled": Schema.Struct({
      type: Schema.Literal("power-up-enabled"),
      ...owner,
      powerUpId: target,
      state: enabled,
    }),
    "power-up-paused": Schema.Struct({
      type: Schema.Literal("power-up-paused"),
      ...owner,
      powerUpId: target,
      state: paused,
    }),
    "power-up-group-enabled": Schema.Struct({
      type: Schema.Literal("power-up-group-enabled"),
      ...owner,
      group,
      state: enabled,
    }),
    "power-up-group-paused": Schema.Struct({
      type: Schema.Literal("power-up-group-paused"),
      ...owner,
      group,
      state: paused,
    }),
    "power-up-counter-reset": Schema.Struct({
      type: Schema.Literal("power-up-counter-reset"),
      ...owner,
      powerUpId: target,
    }),
    "power-up-user-counters-reset": Schema.Struct({
      type: Schema.Literal("power-up-user-counters-reset"),
      ...owner,
      powerUpId: target,
    }),
  };
}
export const TwitchPowerUpProfileSchema = Schema.Struct({
  powerUpId: id,
  title,
  prompt,
  bits,
  backgroundColor: color,
  enabled: Schema.Boolean,
  paused: Schema.Boolean,
  manageable: Schema.Boolean,
  userInputRequired: Schema.Boolean,
  inStock: Schema.Boolean,
  redemptionsRedeemedCurrentStream: Schema.NullOr(limit),
  cooldownExpiresAt: Schema.NullOr(
    Schema.String.check(
      Schema.isMaxLength(35),
      Schema.makeFilter(isProviderTimestamp),
    ),
  ),
  maxPerStream: limit,
  maxPerUserPerStream: limit,
  globalCooldown: cooldown,
});
export const TwitchPowerUpChoicesSchema = Schema.Struct({
  powerUps: Schema.Array(Schema.Struct({ id, title })).check(
    Schema.isMaxLength(50),
  ),
});
export const powerUpPageSize = 10;
export const TwitchPowerUpPageSchema = Schema.Struct({
  powerUps: Schema.Array(TwitchPowerUpProfileSchema).check(
    Schema.isMaxLength(powerUpPageSize),
  ),
  nextOffset: Schema.NullOr(integer(49)),
});
export const powerUpExample = {
  powerUpId: "power-up-1",
  title: "Celebrate",
  bits: 100,
  backgroundColor: "#9146FF",
  prompt: "",
  enabled: true,
  paused: false,
  manageable: true,
  userInputRequired: false,
  inStock: true,
  redemptionsRedeemedCurrentStream: null,
  cooldownExpiresAt: null,
  maxPerStream: 0,
  maxPerUserPerStream: 0,
  globalCooldown: 0,
};
export const powerUpPageCapacity = {
  powerUps: Array.from({ length: powerUpPageSize }, () => ({
    ...powerUpExample,
    powerUpId: "\0".repeat(512),
    title: "\0".repeat(45),
    prompt: "\0".repeat(200),
    bits: 10000,
    enabled: false,
    manageable: false,
    inStock: false,
    redemptionsRedeemedCurrentStream: Number.MAX_SAFE_INTEGER,
    cooldownExpiresAt: "2026-11-11T12:00:00.123456789+00:00",
    maxPerStream: Number.MAX_SAFE_INTEGER,
    maxPerUserPerStream: Number.MAX_SAFE_INTEGER,
    globalCooldown: 604800,
  })),
  nextOffset: null,
};
export const TwitchPowerUpCreatedSchema = Schema.Struct({
  acknowledged: Schema.Literal(true),
  powerUpId: Schema.optional(id),
});
const base = {
  kind: Schema.Literal("twitch-power-up"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
};
export const TwitchPowerUpPlanSchema = Schema.Union([
  Schema.Struct({ ...base, action: Schema.Literal("create"), ...createFields }),
  Schema.Struct({
    ...base,
    action: Schema.Literal("update"),
    powerUpId: id,
    changes,
  }),
  Schema.Struct({
    ...base,
    action: Schema.Literals(["enabled", "paused"]),
    powerUpId: id,
    desired: Schema.Boolean,
    initial: Schema.optional(Schema.Boolean),
  }).check(
    Schema.makeFilter(
      (p) =>
        p.initial === undefined ||
        p.initial !== p.desired ||
        "Toggle must invert state.",
    ),
  ),
]);
export type TwitchPowerUpPlan = typeof TwitchPowerUpPlanSchema.Type;
export type TwitchPowerUpWrite = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "power-up-create"
      | "power-up-update"
      | "power-up-enabled"
      | "power-up-paused";
  }
>;
export type TwitchPowerUpRead = Extract<
  AutomationPlatformOperation,
  { type: "power-up-list" }
>;
const sameChanges = Schema.toEquivalence(changes);
export function powerUpPlanMatches(
  operation: TwitchPowerUpWrite,
  plan: TwitchPowerUpPlan,
) {
  if (operation.accountId !== plan.account_id) return false;
  switch (operation.type) {
    case "power-up-create":
      return (
        plan.action === "create" &&
        operation.title === plan.title &&
        operation.bits === plan.bits &&
        operation.enabled === plan.enabled
      );
    case "power-up-update":
      return (
        plan.action === "update" &&
        operation.powerUpId === plan.powerUpId &&
        sameChanges(operation.changes, plan.changes)
      );
    case "power-up-enabled":
    case "power-up-paused":
      return (
        (plan.action === "enabled" || plan.action === "paused") &&
        plan.action ===
          (operation.type === "power-up-enabled" ? "enabled" : "paused") &&
        operation.powerUpId === plan.powerUpId &&
        (operation.state === "toggle"
          ? plan.initial !== undefined && plan.desired !== plan.initial
          : plan.initial === undefined &&
            plan.desired ===
              (operation.state === "enabled" || operation.state === "paused"))
      );
  }
}
