import * as Schema from "effect/Schema";
import {
  normalizeTwitchUserLogin,
  twitchGuestStarRequiredScopes,
  twitchGuestStarActionError,
  twitchGuestStarSettingsPatch,
  twitchGuestStarSlotSettingsPatch,
  twitchGuestStarMutationResult,
  resolveTwitchGuestStarMutationSlot,
  resolveTwitchGuestStarSlot,
  TwitchGuestStarMutationPlanSchema,
  TwitchGuestStarSlotAssignPlanSchema,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchGuestStarOperation,
  type TwitchGuestStarMutationPlan,
  type TwitchGuestStarSessionDetails,
} from "@stream3/contracts";
import {
  projectTwitchGuestStarSettings,
  projectTwitchGuestStarSession,
  projectTwitchGuestStarInvites,
  projectTwitchGuestStarSessionDetails,
} from "@stream3/providers/twitch-guest-star";
import { OperationError } from "@stream3/workflows/errors";
import { decodeTwitchLoginTarget } from "./twitch-moderation-target.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";

export class TwitchGuestStarError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
const root = "https://api.twitch.tv/helix/guest_star";
const endpoint = (
  path: string,
  accountId: string,
  extra: Record<string, string> = {},
) =>
  `${root}/${path}?${new URLSearchParams({ broadcaster_id: accountId, moderator_id: accountId, ...extra })}`;
type Protocol = {
  operation: TwitchGuestStarOperation["type"];
  method: string;
  path: string;
  status: 200 | 204;
  refused: readonly number[];
};
const protocols: Record<TwitchGuestStarMutationPlan["kind"], Protocol> = {
  "twitch-guest-star-slot-assign": {
    operation: "guest-star-slot-assign",
    method: "POST",
    path: "slot",
    status: 204,
    refused: [400, 401, 403],
  },
  "twitch-guest-star-session-create": {
    operation: "guest-star-session-create",
    method: "POST",
    path: "session",
    status: 200,
    refused: [400, 401, 403, 409],
  },
  "twitch-guest-star-session-end": {
    operation: "guest-star-session-end",
    method: "DELETE",
    path: "session",
    status: 200,
    refused: [400, 403],
  },
  "twitch-guest-star-invite-send": {
    operation: "guest-star-invite-send",
    method: "POST",
    path: "invites",
    status: 204,
    refused: [400, 403],
  },
  "twitch-guest-star-invite-delete": {
    operation: "guest-star-invite-delete",
    method: "DELETE",
    path: "invites",
    status: 204,
    refused: [400, 403, 404],
  },
  "twitch-guest-star-slot-delete": {
    operation: "guest-star-slot-delete",
    method: "DELETE",
    path: "slot",
    status: 204,
    refused: [400, 403, 404],
  },
  "twitch-guest-star-slot-update": {
    operation: "guest-star-slot-update",
    method: "PATCH",
    path: "slot",
    status: 204,
    refused: [400],
  },
  "twitch-guest-star-slot-settings-update": {
    operation: "guest-star-slot-settings-update",
    method: "PATCH",
    path: "slot_settings",
    status: 204,
    refused: [400, 403],
  },
  "twitch-guest-star-settings-update": {
    operation: "guest-star-settings-update",
    method: "PATCH",
    path: "channel_settings",
    status: 204,
    refused: [400],
  },
};

export function matchesTwitchGuestStarMutation(
  operation: TwitchGuestStarOperation,
  url: string,
  init: RequestInit,
): boolean {
  const policy = Object.values(protocols).find(
    (entry) => entry.operation === operation.type,
  );
  const parsed = new URL(url);
  return (
    policy !== undefined &&
    parsed.origin === "https://api.twitch.tv" &&
    parsed.pathname === `/helix/guest_star/${policy.path}` &&
    init.method === policy.method
  );
}

/** Headers acknowledge create/end; unusable body details cannot erase that fact. */
export function projectTwitchGuestStarMutationDetails(
  plan: TwitchGuestStarMutationPlan | undefined,
  value: unknown,
): TwitchGuestStarSessionDetails | undefined {
  if (
    plan?.kind !== "twitch-guest-star-session-create" &&
    plan?.kind !== "twitch-guest-star-session-end"
  )
    return;
  try {
    return projectTwitchGuestStarSessionDetails(
      value,
      plan.kind === "twitch-guest-star-session-end"
        ? plan.session_id
        : undefined,
    );
  } catch {
    return;
  }
}

function refusalMessage(plan: TwitchGuestStarMutationPlan): string {
  switch (plan.kind) {
    case "twitch-guest-star-session-create":
      return "Twitch refused to create the Guest Star session. Check whether a session already exists, Guest Star call prerequisites and channel manage permission.";
    case "twitch-guest-star-session-end":
      return "Twitch refused to end the Guest Star session. Check the captured session and channel manage permission.";
    case "twitch-guest-star-settings-update":
      return "Twitch refused the Guest Star channel settings. Check the authored configuration and channel manage permission.";
    case "twitch-guest-star-invite-send":
    case "twitch-guest-star-invite-delete":
      return "Twitch refused the Guest Star invitation change. Check the captured session, selected guest and manage permission.";
    case "twitch-guest-star-slot-assign":
    case "twitch-guest-star-slot-delete":
      return "Twitch refused the Guest Star slot change. Check the captured session, selected guest, slot and manage permission.";
    case "twitch-guest-star-slot-update":
      return "Twitch refused the Guest Star slot move. Check the captured session, source and destination slots and manage permission.";
    case "twitch-guest-star-slot-settings-update":
      return "Twitch refused the Guest Star slot settings. Check the captured session, selected slot, authored media settings and manage permission.";
  }
}

/** Only the exact mutation request advances dispatch; preflight errors have no mutation outcome. */
export function twitchGuestStarFailure(
  state: TwitchModerationDispatch,
  plan: TwitchGuestStarMutationPlan | undefined,
  error: unknown,
  details?: TwitchGuestStarSessionDetails,
): AutomationPlatformResult {
  if (state.phase === "response") {
    const policy = plan ? protocols[plan.kind] : undefined;
    if (state.status === policy?.status && plan)
      return twitchGuestStarMutationResult(plan, details);
    if (policy && plan && policy.refused.includes(state.status))
      throw new TwitchGuestStarError("failure", refusalMessage(plan));
  }
  if (state.phase !== "idle")
    throw new TwitchGuestStarError(
      "unknown",
      "Twitch did not confirm the Guest Star change. Check Guest Star before trying again.",
    );
  if (error instanceof TwitchGuestStarError) throw error;
  throw new TwitchGuestStarError(
    "failure",
    "Could not prepare or read Guest Star information. Check the connection, permissions and supported response bounds.",
  );
}

/** One existing account owner captures the current session; no EventSub cache or retargeting. */
export async function executeTwitchGuestStar(
  account: AccountConnection,
  input: TwitchGuestStarOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture?: (plan: TwitchGuestStarMutationPlan) => void,
  prepare?: (plan: TwitchGuestStarMutationPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  try {
    const operation = structuredClone(input);
    const accountId = account.accountId;
    if (
      account.provider !== "twitch" ||
      account.status !== "connected" ||
      !accountId ||
      !/^[1-9][0-9]{0,99}$/.test(accountId)
    )
      throw new TwitchGuestStarError(
        "failure",
        "Connect a Twitch broadcaster before using Guest Star.",
      );
    if (
      !twitchGuestStarRequiredScopes(operation).some((scope) =>
        account.scopes.includes(scope),
      )
    )
      throw new TwitchGuestStarError(
        "failure",
        "Reconnect Twitch with the Guest Star permission required by this action.",
      );
    check();
    if (operation.type === "guest-star-settings-get") {
      const result = projectTwitchGuestStarSettings(
        await request(endpoint("channel_settings", accountId)),
      );
      check();
      return result;
    }
    if (
      operation.type === "guest-star-session-get" ||
      operation.type === "guest-star-invites-get"
    ) {
      const session = projectTwitchGuestStarSession(
        await request(endpoint("session", accountId)),
      );
      check();
      if (operation.type === "guest-star-session-get") return session;
      if (!session.found) return { found: false, invites: [] };
      const invites = projectTwitchGuestStarInvites(
        await request(
          endpoint("invites", accountId, { session_id: session.session_id }),
        ),
        session.session_id,
      );
      check();
      return invites;
    }
    if (!prepare)
      throw new TwitchGuestStarError(
        "failure",
        "Run Guest Star changes through the prepared automation boundary.",
      );
    const invalid = twitchGuestStarActionError(operation, true);
    if (invalid) throw new TwitchGuestStarError("failure", invalid);
    let decision: TwitchGuestStarMutationPlan;
    if (operation.type === "guest-star-session-create") {
      decision = {
        kind: "twitch-guest-star-session-create",
        account_id: accountId,
      };
    } else if (operation.type === "guest-star-settings-update") {
      decision = {
        kind: "twitch-guest-star-settings-update",
        account_id: accountId,
        patch: twitchGuestStarSettingsPatch(operation),
      };
    } else {
      const guest =
        "userLogin" in operation
          ? await resolveGuest(operation.userLogin, request)
          : undefined;
      check();
      if (
        operation.type === "guest-star-slot-assign" &&
        guest?.id === accountId
      )
        throw new TwitchGuestStarError(
          "failure",
          "The broadcaster cannot be assigned a guest slot.",
        );
      const settings =
        operation.type === "guest-star-slot-assign"
          ? projectTwitchGuestStarSettings(
              await request(endpoint("channel_settings", accountId)),
            )
          : undefined;
      check();
      const assignSlot =
        operation.type === "guest-star-slot-assign"
          ? resolveTwitchGuestStarSlot(operation.slot)
          : undefined;
      if (
        assignSlot !== undefined &&
        (!settings || assignSlot > settings.slot_count)
      )
        throw new TwitchGuestStarError(
          "failure",
          "The selected Guest Star slot exceeds the channel's current slot count.",
        );
      const session = projectTwitchGuestStarSession(
        await request(endpoint("session", accountId)),
      );
      check();
      if (!session.found)
        throw new TwitchGuestStarError(
          "failure",
          "Start a Guest Star session before changing its guests or slots.",
        );
      const selected = {
        account_id: accountId,
        moderator_id: accountId,
        session_id: session.session_id,
      };
      switch (operation.type) {
        case "guest-star-session-end":
          decision = {
            kind: "twitch-guest-star-session-end",
            account_id: accountId,
            session_id: session.session_id,
          };
          break;
        case "guest-star-slot-assign": {
          if (!guest || !settings || assignSlot === undefined)
            throw new TwitchGuestStarError(
              "failure",
              "The selected Guest Star guest or slot is unavailable.",
            );
          decision = Schema.decodeUnknownSync(
            TwitchGuestStarSlotAssignPlanSchema,
          )({
            kind: "twitch-guest-star-slot-assign",
            ...selected,
            guest_id: guest.id,
            guest_login: guest.login,
            slot_id: String(assignSlot),
            slot_count: settings.slot_count,
          });
          break;
        }
        case "guest-star-invite-send":
        case "guest-star-invite-delete":
        case "guest-star-slot-delete": {
          if (!guest)
            throw new TwitchGuestStarError(
              "failure",
              "The selected Guest Star guest is unavailable.",
            );
          const target = {
            ...selected,
            guest_id: guest.id,
            guest_login: guest.login,
          };
          decision =
            operation.type === "guest-star-slot-delete"
              ? {
                  kind: "twitch-guest-star-slot-delete",
                  ...target,
                  slot_id: resolveTwitchGuestStarMutationSlot(operation.slot),
                }
              : operation.type === "guest-star-invite-send"
                ? { kind: "twitch-guest-star-invite-send", ...target }
                : { kind: "twitch-guest-star-invite-delete", ...target };
          break;
        }
        case "guest-star-slot-update":
          decision = {
            kind: "twitch-guest-star-slot-update",
            ...selected,
            source_slot_id: resolveTwitchGuestStarMutationSlot(
              operation.sourceSlot,
            ),
            ...(operation.destinationSlot !== undefined
              ? {
                  destination_slot_id: resolveTwitchGuestStarMutationSlot(
                    operation.destinationSlot,
                  ),
                }
              : {}),
          };
          break;
        case "guest-star-slot-settings-update":
          decision = {
            kind: "twitch-guest-star-slot-settings-update",
            ...selected,
            slot_id: resolveTwitchGuestStarMutationSlot(operation.slot),
            patch: twitchGuestStarSlotSettingsPatch(operation),
          };
          break;
      }
    }
    const plan = Schema.decodeUnknownSync(TwitchGuestStarMutationPlanSchema)(
      decision,
    );
    if ("patch" in plan) Object.freeze(plan.patch);
    Object.freeze(plan);
    capture?.(structuredClone(plan));
    await prepare(structuredClone(plan));
    check();
    const { url, init } = mutationRequest(plan);
    const value = await request(url, init);
    return twitchGuestStarMutationResult(
      plan,
      projectTwitchGuestStarMutationDetails(plan, value),
    );
  } catch (error) {
    // Schema/projection failures can contain the full raw settings payload, including browser credentials.
    if (error instanceof TwitchGuestStarError) throw error;
    throw new TwitchGuestStarError(
      "failure",
      "Guest Star could not complete. Check the connection, permissions, selected guest and supported response bounds.",
    );
  }
}

async function resolveGuest(
  userLogin: string,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
) {
  const login = normalizeTwitchUserLogin(userLogin);
  if (!login)
    throw new TwitchGuestStarError(
      "failure",
      "Enter one complete Twitch guest login.",
    );
  return decodeTwitchLoginTarget(
    await request(
      `https://api.twitch.tv/helix/users?${new URLSearchParams({ login })}`,
    ),
    login,
  );
}
function mutationRequest(plan: TwitchGuestStarMutationPlan): {
  url: string;
  init: RequestInit;
} {
  const query: Record<string, string> = { broadcaster_id: plan.account_id };
  if ("moderator_id" in plan) query.moderator_id = plan.moderator_id;
  if ("session_id" in plan) query.session_id = plan.session_id;
  if ("guest_id" in plan) query.guest_id = plan.guest_id;
  if ("slot_id" in plan) query.slot_id = plan.slot_id;
  if (plan.kind === "twitch-guest-star-slot-update") {
    query.source_slot_id = plan.source_slot_id;
    if (plan.destination_slot_id !== undefined)
      query.destination_slot_id = plan.destination_slot_id;
  }
  if ("patch" in plan)
    for (const [key, value] of Object.entries(plan.patch))
      if (value !== undefined) query[key] = String(value);
  const policy = protocols[plan.kind];
  return {
    url: `${root}/${policy.path}?${new URLSearchParams(query)}`,
    init: { method: policy.method },
  };
}
