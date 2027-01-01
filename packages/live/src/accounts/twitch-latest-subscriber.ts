import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  TwitchLatestSubscriberObservationSchema,
  TwitchLatestSubscriberResultSchema,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchLatestSubscriberObservation,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

export class TwitchLatestSubscriberError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export type LatestSubscriberObservation = {
  core?: AutomationPlatformResult;
  planStatus: "available" | "missing-permission" | "unavailable";
  planName?: string;
};
export const latestSubscriberObservation = (): LatestSubscriberObservation => ({
  planStatus: "unavailable",
});
function result(
  observation: LatestSubscriberObservation,
): AutomationPlatformResult {
  if (!observation.core)
    throw new TwitchLatestSubscriberError(
      "failure",
      "The latest observed Twitch subscriber is unavailable.",
    );
  return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
    Schema.decodeUnknownSync(TwitchLatestSubscriberResultSchema)({
      ...observation.core,
      ...(observation.core.found === true
        ? {
            plan_status: observation.planStatus,
            ...(observation.planName === undefined
              ? {}
              : { "latestSubscriber.planName": observation.planName }),
          }
        : {}),
    }),
  );
}
export function latestSubscriberFailure(
  observation: LatestSubscriberObservation,
  error: unknown,
): AutomationPlatformResult {
  if (observation.core) return structuredClone(result(observation));
  if (error instanceof TwitchLatestSubscriberError) throw error;
  throw new TwitchLatestSubscriberError(
    "failure",
    "Could not read the latest observed Twitch subscriber. Check the connection and local observation storage.",
  );
}
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const subscriptionResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      broadcaster_id: TwitchLatestSubscriberObservationSchema.fields.accountId,
      user_id: TwitchLatestSubscriberObservationSchema.fields.userId,
      tier: TwitchLatestSubscriberObservationSchema.fields.tier,
      is_gift: Schema.Boolean,
      plan_name: text(2000),
    }),
  ).check(Schema.isMaxLength(1)),
});
const planScopes = ["channel:read:subscriptions"] as const;
/** One captured local observation; optional plan_name is a current lookup fact, never historical reconstruction. */
export async function executeTwitchLatestSubscriber(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  observation: LatestSubscriberObservation,
  context: {
    current: () => boolean;
    scopes: () => readonly string[];
    select: (scopes: readonly string[] | undefined) => void;
    latest?: (
      accountId: string,
      current: () => boolean,
    ) => Promise<TwitchLatestSubscriberObservation | undefined>;
  },
): Promise<AutomationPlatformResult> {
  if (
    account.provider !== "twitch" ||
    account.status !== "connected" ||
    !account.accountId
  )
    throw new TwitchLatestSubscriberError(
      "failure",
      "Connect Twitch before reading the latest observed subscriber.",
    );
  if (!context.latest)
    throw new TwitchLatestSubscriberError(
      "failure",
      "Local Twitch subscriber observation storage is unavailable on this host.",
    );
  const accountId = account.accountId;
  const current = () => {
    check();
    return context.current();
  };
  if (!current())
    throw new TwitchLatestSubscriberError(
      "failure",
      "The captured Twitch account changed before reading subscriber observations.",
    );
  const value = await context.latest(accountId, current);
  if (!current())
    throw new TwitchLatestSubscriberError(
      "failure",
      "The captured Twitch subscriber read was retired.",
    );
  if (value === undefined) {
    observation.core = Object.freeze({ found: false });
    return structuredClone(result(observation));
  }
  let selected: TwitchLatestSubscriberObservation;
  try {
    selected = Object.freeze(
      Schema.decodeUnknownSync(TwitchLatestSubscriberObservationSchema)(value),
    );
    if (selected.accountId !== accountId) throw Error();
  } catch {
    throw new TwitchLatestSubscriberError(
      "failure",
      "Stored Twitch subscriber observation has invalid or inconsistent public identity.",
    );
  }
  const tier = { "1000": "Tier1", "2000": "Tier2", "3000": "Tier3" } as const;
  const core = Object.freeze({
    found: true,
    "latestSubscriber.userName": selected.userName,
    "latestSubscriber.userLogin": selected.userLogin,
    "latestSubscriber.userId": selected.userId,
    "latestSubscriber.tier": tier[selected.tier],
    "latestSubscriber.isGift": selected.isGift,
  });
  try {
    result({ core, planStatus: "unavailable" });
  } catch {
    throw new TwitchLatestSubscriberError(
      "failure",
      "Stored Twitch subscriber observation exceeds supported public output bounds.",
    );
  }
  observation.core = core;
  const allowed = () => context.scopes().includes(planScopes[0]);
  if (!allowed()) {
    observation.planStatus = "missing-permission";
    return structuredClone(result(observation));
  }
  context.select(planScopes);
  try {
    if (!current()) throw Error();
    const payload = await request(
      `https://api.twitch.tv/helix/subscriptions?${new URLSearchParams({ broadcaster_id: accountId, user_id: selected.userId, first: "1" })}`,
      { method: "GET" },
    );
    if (!current()) throw Error();
    if (!allowed()) {
      observation.planStatus = "missing-permission";
      return structuredClone(result(observation));
    }
    const row = Schema.decodeUnknownSync(subscriptionResponse)(payload).data[0];
    if (
      row &&
      row.broadcaster_id === accountId &&
      row.user_id === selected.userId &&
      row.tier === selected.tier &&
      row.is_gift === selected.isGift
    ) {
      // Validate the public namespace before installing the optional fact.
      const candidate: LatestSubscriberObservation = {
        core: observation.core,
        planStatus: "available",
        planName: row.plan_name,
      };
      result(candidate);
      observation.planName = row.plan_name;
      observation.planStatus = "available";
    }
  } catch {
    observation.planStatus = allowed() ? "unavailable" : "missing-permission";
  } finally {
    context.select(undefined);
  }
  return structuredClone(result(observation));
}
