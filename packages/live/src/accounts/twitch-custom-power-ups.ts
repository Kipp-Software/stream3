import * as Schema from "effect/Schema";
import { OperationError } from "@stream3/workflows/errors";
import {
  twitchCustomPowerUpReadScopes,
  twitchCustomPowerUpManageScope,
  powerUpPageSize,
  TwitchPowerUpProfileSchema,
  TwitchPowerUpPlanSchema,
  type TwitchPowerUpPlan,
  type TwitchPowerUpRead,
  type TwitchPowerUpWrite,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import type { Prepare } from "./automation.ts";
import type { AccountOperationOptions } from "./controls/authority.ts";
import type { AccountRequest } from "./provider-live.ts";

export const powerUpPath = "/helix/bits/custom_power_ups";
const base = "https://api.twitch.tv" + powerUpPath;
const endpoint = (accountId: string, query: Record<string, string> = {}) =>
  base + "?" + new URLSearchParams({ broadcaster_id: accountId, ...query });
const fields = TwitchPowerUpProfileSchema.fields;
const id = fields.powerUpId;
const identity = Schema.Struct({ id, broadcaster_id: id });
const profile = Schema.Struct({
  ...identity.fields,
  title: fields.title,
  bits: fields.bits,
  background_color: fields.backgroundColor,
  prompt: fields.prompt,
  is_enabled: Schema.Boolean,
  is_paused: Schema.Boolean,
  is_user_input_required: Schema.Boolean,
  is_in_stock: Schema.Boolean,
  redemptions_redeemed_current_stream: fields.redemptionsRedeemedCurrentStream,
  cooldown_expires_at: fields.cooldownExpiresAt,
  max_per_stream_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    max_per_stream: fields.maxPerStream,
  }),
  max_per_user_per_stream_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    max_per_user_per_stream: fields.maxPerUserPerStream,
  }),
  global_cooldown_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    global_cooldown_seconds: fields.globalCooldown,
  }),
});
const decodeProfiles = Schema.decodeUnknownSync(
  Schema.Struct({ data: Schema.Array(profile).check(Schema.isMaxLength(50)) }),
);
const created = Schema.Struct({
  data: Schema.Array(identity).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(1),
  ),
});

type Read = Extract<
  AccountOperationOptions<AutomationPlatformResult>,
  { effect: "read" }
>;
type Write = Extract<
  AccountOperationOptions<AutomationPlatformResult>,
  { effect: "write" }
>;
const reject = (message: string) => new OperationError("failure", message);
function effective(enabled: boolean, value: number) {
  if (enabled && value < 1)
    throw reject("Twitch returned an invalid enabled power-up limit.");
  return enabled ? value : 0;
}
export async function loadPowerUps(
  accountId: string,
  request: AccountRequest,
  check: () => void,
  manageableOnly: boolean,
  powerUpId?: string,
) {
  check();
  const { data } = decodeProfiles(
    await request(
      endpoint(accountId, {
        ...(manageableOnly ? { only_manageable_rewards: "true" } : {}),
        ...(powerUpId ? { id: powerUpId } : {}),
      }),
    ),
  );
  check();
  if (
    data.some((row) => row.broadcaster_id !== accountId) ||
    new Set(data.map((row) => row.id)).size !== data.length ||
    (powerUpId !== undefined && (data.length !== 1 || data[0].id !== powerUpId))
  )
    throw reject(
      "Twitch returned missing, duplicate or unrelated power-ups. Check the channel and app ownership.",
    );
  return data;
}
export function powerUpRead(
  operation: TwitchPowerUpRead,
  signal?: AbortSignal,
): Omit<Read, "provider" | "effect"> {
  return {
    signal,
    expectedReadStatus: 200,
    requiredScopes: twitchCustomPowerUpReadScopes,
    execute: async (account, request, check) => {
      if (!account.accountId || account.accountId !== operation.accountId)
        throw reject(
          "Connect the selected Twitch broadcaster to read custom power-ups.",
        );
      const owned = await loadPowerUps(account.accountId, request, check, true);
      const manageable = new Set(owned.map((r) => r.id));
      const rows = operation.manageableOnly
        ? owned.filter(
            (row) => !operation.powerUpId || row.id === operation.powerUpId,
          )
        : await loadPowerUps(
            account.accountId,
            request,
            check,
            false,
            operation.powerUpId,
          );
      if (operation.powerUpId && rows.length !== 1)
        throw reject("Power-up unavailable for this application.");
      const offset = operation.offset ?? 0;
      const page = rows.slice(offset, offset + powerUpPageSize);
      return {
        powerUps: page.map((row) => ({
          powerUpId: row.id,
          title: row.title,
          prompt: row.prompt,
          bits: row.bits,
          backgroundColor: row.background_color,
          enabled: row.is_enabled,
          paused: row.is_paused,
          userInputRequired: row.is_user_input_required,
          inStock: row.is_in_stock,
          redemptionsRedeemedCurrentStream:
            row.redemptions_redeemed_current_stream,
          cooldownExpiresAt: row.cooldown_expires_at,
          manageable: manageable.has(row.id),
          maxPerStream: effective(
            row.max_per_stream_setting.is_enabled,
            row.max_per_stream_setting.max_per_stream,
          ),
          maxPerUserPerStream: effective(
            row.max_per_user_per_stream_setting.is_enabled,
            row.max_per_user_per_stream_setting.max_per_user_per_stream,
          ),
          globalCooldown: effective(
            row.global_cooldown_setting.is_enabled,
            row.global_cooldown_setting.global_cooldown_seconds,
          ),
        })),
        nextOffset:
          offset + page.length < rows.length ? offset + page.length : null,
      };
    },
    failure: (_, error) => {
      if (error instanceof OperationError) throw error;
      throw reject(
        "Could not read custom power-ups. Check Twitch access and the requested ID.",
      );
    },
  };
}

function setting(key: string, value: number | undefined) {
  return value === undefined
    ? {}
    : {
        [`is_${key}_enabled`]: value > 0,
        ...(value > 0
          ? {
              [key === "global_cooldown" ? "global_cooldown_seconds" : key]:
                value,
            }
          : {}),
      };
}
function body(plan: TwitchPowerUpPlan) {
  switch (plan.action) {
    case "create":
      return { title: plan.title, bits: plan.bits, is_enabled: plan.enabled };
    case "enabled":
      return { is_enabled: plan.desired };
    case "paused":
      return { is_paused: plan.desired };
    case "update": {
      const changes = plan.changes;
      return {
        title: changes.title,
        bits: changes.bits,
        prompt: changes.prompt,
        background_color: changes.backgroundColor,
        is_user_input_required: changes.userInputRequired,
        ...setting("max_per_stream", changes.maxPerStream),
        ...setting("max_per_user_per_stream", changes.maxPerUserPerStream),
        ...setting("global_cooldown", changes.globalCooldown),
      };
    }
  }
}
async function resolve(
  accountId: string,
  op: TwitchPowerUpWrite,
  request: AccountRequest,
  check: () => void,
): Promise<TwitchPowerUpPlan> {
  const common = { kind: "twitch-power-up", account_id: accountId } as const;
  if (op.type === "power-up-create")
    return {
      ...common,
      action: "create",
      title: op.title,
      bits: op.bits,
      enabled: op.enabled,
    };
  const { powerUpId } = op;
  const [current] = await loadPowerUps(
    accountId,
    request,
    check,
    true,
    powerUpId,
  );
  if (op.type === "power-up-update") {
    if (
      (op.changes.userInputRequired ?? current.is_user_input_required) &&
      !(op.changes.prompt ?? current.prompt).trim()
    )
      throw reject("A power-up requiring viewer input needs a prompt.");
    return { ...common, action: "update", powerUpId, changes: op.changes };
  }
  const action = op.type === "power-up-enabled" ? "enabled" : "paused";
  const initial = action === "enabled" ? current.is_enabled : current.is_paused;
  return {
    ...common,
    action,
    powerUpId,
    ...(op.state === "toggle"
      ? { initial, desired: !initial }
      : { desired: op.state === "enabled" || op.state === "paused" }),
  };
}
export function powerUpWrite(
  operation: TwitchPowerUpWrite,
  signal?: AbortSignal,
  prepare?: Prepare,
): Omit<Write, "provider" | "effect"> {
  const creating = operation.type === "power-up-create",
    method = creating ? "POST" : "PATCH";
  let createdId: string | undefined;
  return {
    signal,
    expectedReadStatus: 200,
    requiredScopes: [twitchCustomPowerUpManageScope],
    matches: (url, init) =>
      url.split("?")[0] === base && init.method === method,
    execute: async (account, request, check) => {
      if (
        !prepare ||
        !account.accountId ||
        account.accountId !== operation.accountId
      )
        throw reject(
          "Deploy the action and connect the selected Twitch broadcaster before managing power-ups.",
        );
      const plan = Schema.decodeUnknownSync(TwitchPowerUpPlanSchema)(
        await resolve(account.accountId, operation, request, check),
      );
      await prepare(structuredClone(plan));
      check();
      const response = await request(
        endpoint(
          plan.account_id,
          plan.action === "create" ? {} : { id: plan.powerUpId },
        ),
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body(plan)),
        },
      );
      if (
        creating &&
        Schema.is(created)(response) &&
        response.data[0].broadcaster_id === plan.account_id
      )
        createdId = response.data[0].id;
      return { acknowledged: true };
    },
    failure: (state, error) => {
      if (state.phase === "response") {
        if (state.status === 200)
          return {
            acknowledged: true,
            ...(createdId ? { powerUpId: createdId } : {}),
          };
        if ([400, 401, 403, 404, 429].includes(state.status))
          throw reject(
            `Twitch rejected the power-up change (HTTP ${state.status}). Check ownership, permission and limits.`,
          );
      }
      if (state.phase !== "idle")
        throw new OperationError(
          "unknown",
          "Twitch did not confirm the power-up change. Check the catalog before retrying.",
        );
      if (error instanceof OperationError) throw error;
      throw reject(
        "Cannot manage this power-up. Check the creating application and Twitch power-up permission.",
      );
    },
  };
}
