import * as Schema from "effect/Schema";
import {
  KickRewardProfileSchema,
  kickRewardOperationError,
  parseWholeDecimal,
  type KickRewardProfile,
  type KickRewardOperation,
  type KickRewardSettings,
  type AutomationPlatformResult,
  type AccountConnection,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
import type { KickChatDispatch } from "./kick-chat.ts";
export const kickRewardsRoot =
  "https://api.kick.com/public/v1/channels/rewards";
export class KickRewardError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
const fields = KickRewardProfileSchema.fields;
const wire = Schema.Struct({
  id: fields.reward_id,
  title: fields.title,
  cost: fields.cost,
  description: fields.prompt,
  background_color: fields.background_color,
  is_enabled: fields.enabled,
  is_paused: fields.paused,
  is_user_input_required: fields.user_input_required,
  should_redemptions_skip_request_queue: fields.skip_request_queue,
});
const project = (row: typeof wire.Type): KickRewardProfile => ({
  reward_id: row.id,
  title: row.title,
  cost: row.cost,
  prompt: row.description,
  background_color: row.background_color,
  enabled: row.is_enabled,
  paused: row.is_paused,
  user_input_required: row.is_user_input_required,
  skip_request_queue: row.should_redemptions_skip_request_queue,
});
export function decodeKickRewardProfiles(
  payload: unknown,
): readonly KickRewardProfile[] {
  const rows = Schema.decodeUnknownSync(
    Schema.Struct({ data: Schema.Array(wire).check(Schema.isMaxLength(50)) }),
  )(payload).data;
  if (new Set(rows.map((row) => row.id.toUpperCase())).size !== rows.length)
    throw new KickRewardError(
      "failure",
      "Kick returned duplicate reward identities.",
    );
  return rows.map(project);
}
export function kickRewardDetails(
  payload: unknown,
  operation: KickRewardOperation,
): AutomationPlatformResult | undefined {
  try {
    const row = project(
      Schema.decodeUnknownSync(Schema.Struct({ data: wire }))(payload).data,
    );
    if (
      operation.type !== "reward-create" &&
      row.reward_id.toUpperCase() !== operation.rewardId.toUpperCase()
    )
      return;
    return {
      ...row,
      confirmed: true,
      acknowledged: true,
      details_available: true,
    };
  } catch {
    return;
  }
}
export function kickRewardAcknowledged(
  operation: KickRewardOperation,
): AutomationPlatformResult {
  return {
    confirmed: true,
    acknowledged: true,
    details_available: false,
    ...(operation.type === "reward-create"
      ? {}
      : { reward_id: operation.rewardId }),
  };
}
export function kickRewardFailure(
  operation: KickRewardOperation,
  state: KickChatDispatch,
  details: AutomationPlatformResult | undefined,
  error?: unknown,
): AutomationPlatformResult {
  if (
    operation.type !== "reward-get-info" &&
    state.phase === "response" &&
    state.status === 200
  )
    return details ?? kickRewardAcknowledged(operation);
  if (state.phase === "response" && [400, 401, 403, 404].includes(state.status))
    throw new KickRewardError(
      "failure",
      `Kick rejected the reward change (HTTP ${state.status}). Check the reward ID and channel:rewards:write permission. Only the creating application can update a reward.`,
    );
  if (operation.type !== "reward-get-info" && state.phase !== "idle")
    throw new KickRewardError(
      "unknown",
      "Kick did not confirm the reward change. Check your rewards before trying again; the request will not be repeated automatically.",
    );
  if (error instanceof KickRewardError) throw error;
  throw new KickRewardError(
    "failure",
    "Could not read or prepare Kick rewards. Check the exact reward ID, connection and reward permissions. Enable Channel Points in Kick.",
  );
}
type Request = (url: string, init?: RequestInit) => Promise<unknown>;
export async function executeKickRewardProfile(
  account: AccountConnection,
  op: KickRewardOperation,
  request: Request,
  check: () => void,
): Promise<AutomationPlatformResult> {
  const error = kickRewardOperationError(op, true);
  if (error) throw new KickRewardError("failure", error);
  const write = op.type !== "reward-get-info";
  if (
    account.provider !== "kick" ||
    !account.accountId ||
    !account.scopes.some(
      (scope) =>
        scope === "channel:rewards:write" ||
        (!write && scope === "channel:rewards:read"),
    )
  )
    throw new KickRewardError(
      "failure",
      `Reconnect Kick in Connections to grant channel:rewards:${write ? "write" : "read or channel:rewards:write"}.`,
    );
  check();
  if (op.type === "reward-get-info") {
    const profiles = decodeKickRewardProfiles(await request(kickRewardsRoot));
    check();
    const row = profiles.find(
      (item) => item.reward_id.toUpperCase() === op.rewardId.toUpperCase(),
    );
    if (!row)
      throw new KickRewardError(
        "failure",
        "Kick did not return the exact selected reward. Refresh rewards and check its ID.",
      );
    return { ...row };
  }
  const settings: KickRewardSettings =
    op.type === "reward-configure"
      ? op.settings
      : {
          title: op.title,
          cost: op.cost,
          prompt: op.prompt ?? "",
          enabled: op.enabled,
          ...(op.type === "reward-update" ? { paused: op.paused } : {}),
        };
  // No read/merge: omitted PATCH fields remain untouched at Kick.
  const body = {
    ...(settings.title === undefined ? {} : { title: settings.title }),
    ...(settings.prompt === undefined ? {} : { description: settings.prompt }),
    ...(settings.cost === undefined
      ? {}
      : { cost: parseWholeDecimal(settings.cost, "Kick reward cost") }),
    ...(settings.backgroundColor === undefined
      ? {}
      : { background_color: settings.backgroundColor }),
    ...(settings.enabled === undefined ? {} : { is_enabled: settings.enabled }),
    ...(settings.paused === undefined ? {} : { is_paused: settings.paused }),
    ...(settings.userInputRequired === undefined
      ? {}
      : { is_user_input_required: settings.userInputRequired }),
    ...(settings.skipRequestQueue === undefined
      ? {}
      : { should_redemptions_skip_request_queue: settings.skipRequestQueue }),
  };
  check();
  await request(
    op.type === "reward-create"
      ? kickRewardsRoot
      : `${kickRewardsRoot}/${encodeURIComponent(op.rewardId)}`,
    {
      method: op.type === "reward-create" ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return kickRewardAcknowledged(op);
}
