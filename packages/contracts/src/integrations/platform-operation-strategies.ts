import type { AutomationPlatformOperation } from "../automation/automation-platform";
import type { AccountProvider } from "../editor/overlay";
import { audienceInteractions } from "../automation/audience";
import { platformOperationProviders } from "../automation/automation-platform";

type Kind = AutomationPlatformOperation["type"];
type Operation<K extends Kind> = {
  [P in K]: Extract<AutomationPlatformOperation, { type: P }>;
}[K];
type Provider<K extends Kind> = (typeof platformOperationProviders)[K][number];
type Strategy<K extends Kind> = {
  providers: readonly Provider<K>[];
  transition: (operation: Operation<K>, provider: Provider<K>) => Operation<K>;
};
type IsUnion<Value, Whole = Value> = Value extends Whole
  ? [Whole] extends [Value]
    ? false
    : true
  : never;
type MultiProviderKind = {
  [K in Kind]: IsUnion<Provider<K>> extends true ? K : never;
}[Kind];
/** Only a change of provider needs a transition; schemas own provider membership. */
const transitions = {
  "broadcaster-info-get": (op, provider) => ({ ...op, provider }),
  "user-info-get": (op, provider) =>
    op.userId !== undefined
      ? { type: op.type, provider, userId: "" }
      : { type: op.type, provider, userLogin: "" },
  "actor-get": (op, provider) => ({ ...op, provider }),
  "actor-control": (op, provider) => {
    const reset = {
      type: op.type,
      role: op.role,
      accountId: "",
      actorId: "",
      action: "timeout" as const,
      duration: 600,
      userId: "",
    };
    return provider === "youtube"
      ? { ...reset, provider, channelId: "" }
      : { ...reset, provider };
  },
  "viewer-resolve": (op, provider) =>
    provider === "youtube"
      ? { type: op.type, provider, accountId: "", lookup: "id", value: "" }
      : {
          type: op.type,
          provider,
          accountId: "",
          lookup: op.lookup === "login" ? "login" : "id",
          value: "",
        },
  "reward-list": (op, provider) => ({ type: op.type, provider, accountId: "" }),
  title: (op, provider) => ({ ...op, provider }),
  category: (op, provider) =>
    provider === op.provider
      ? op
      : { type: "category", provider, categoryId: op.categoryId ?? "" },
  moderate: (op, provider) =>
    provider === op.provider
      ? op
      : provider === "youtube"
        ? {
            type: "moderate",
            provider,
            userId: "",
            action: op.action === "timeout" ? "timeout" : "ban",
            ...(op.action === "timeout"
              ? { duration: Math.max(1, op.duration ?? 600) }
              : {}),
          }
        : {
            type: "moderate",
            provider,
            userId: "",
            action: op.action,
            ...(op.duration === undefined
              ? {}
              : {
                  duration: Math.min(1209600, op.duration),
                }),
            ...(!("reason" in op) || op.reason === undefined
              ? {}
              : { reason: op.reason }),
          },
  "reward-counter-reset": (op, provider) => ({ ...op, provider, rewardId: "" }),
  "reward-user-counters-reset": (op, provider) => ({
    ...op,
    provider,
    rewardId: "",
  }),
  "reward-group-enabled": (op, provider) => ({
    ...op,
    provider,
    group: { type: "id", id: "" },
  }),
  "reward-group-paused": (op, provider) => ({
    ...op,
    provider,
    group: { type: "id", id: "" },
  }),
  "user-group-add": (op, provider) =>
    provider === "youtube"
      ? {
          type: op.type,
          provider,
          userId: "{{userId}}",
          groupName: op.groupName,
        }
      : { type: op.type, provider, userLogin: "", groupName: op.groupName },
  "user-group-remove": (op, provider) =>
    provider === "youtube"
      ? {
          type: op.type,
          provider,
          userId: "{{userId}}",
          groupName: op.groupName,
        }
      : { type: op.type, provider, userLogin: "", groupName: op.groupName },
  "user-group-contains": (op, provider) =>
    provider === "youtube"
      ? {
          type: op.type,
          provider,
          userId: "{{userId}}",
          groupName: op.groupName,
        }
      : { type: op.type, provider, userLogin: "", groupName: op.groupName },
  "random-users-get": (op, provider) =>
    provider === "twitch"
      ? {
          type: "random-users-get",
          provider,
          count: op.count,
          presentOnly: op.presentOnly,
          groups: op.groups,
          mode: "recent",
          withinMinutes: op.withinMinutes,
        }
      : {
          type: "random-users-get",
          provider,
          count: op.count,
          presentOnly: op.presentOnly,
          groups: op.groups,
          withinMinutes:
            typeof op.withinMinutes === "number" ? op.withinMinutes : 5,
        },
  "reward-create": (op, provider) => {
    const { twitchSettings, ...rest } = op;
    return {
      ...rest,
      provider,
      ...(provider === "twitch" && twitchSettings ? { twitchSettings } : {}),
    };
  },
  "reward-get-info": (op, provider) => ({ ...op, provider, rewardId: "" }),
  "reward-configure": (_op, provider) =>
    provider === "kick"
      ? {
          type: "reward-configure",
          provider,
          rewardId: "",
          settings: { enabled: true },
        }
      : {
          type: "reward-configure",
          provider,
          configured: [{ rewardId: "", enabled: true }],
          disableUnconfigured: false,
        },
  "reward-update": (op, provider) => ({ ...op, provider, rewardId: "" }),
  "reward-redemption": (op, provider) => ({
    ...op,
    provider,
    rewardId: "",
    redemptionId: "",
  }),
  "poll-create": (op, provider) =>
    provider === "youtube"
      ? {
          type: "poll-create",
          provider,
          title: op.title,
          choices: op.choices,
        }
      : {
          ...op,
          provider,
          duration: audienceInteractions.polls.defaultDuration,
        },
  "poll-end": (_op, provider) =>
    provider === "youtube"
      ? { type: "poll-end", provider, pollId: "" }
      : { type: "poll-end", provider, pollId: "", status: "terminated" },
} satisfies { [K in MultiProviderKind]: Strategy<K>["transition"] };
export const platformOperationStrategies = Object.fromEntries(
  Object.entries(platformOperationProviders).map(([kind, providers]) => [
    kind,
    {
      providers,
      transition:
        kind in transitions
          ? transitions[kind as keyof typeof transitions]
          : (operation: AutomationPlatformOperation) => operation,
    },
  ]),
) as unknown as { [K in Kind]: Strategy<K> };
export type ProviderTransition<K extends Kind = Kind> =
  | { status: "supported"; operation: Operation<K> }
  | { status: "unsupported"; provider: AccountProvider; type: K };
/** UI/provider input is checked once, before invoking the typed strategy. */
export function changePlatformOperationProvider<K extends Kind>(
  operation: Operation<K>,
  provider: AccountProvider,
): ProviderTransition<K> {
  const strategy: Strategy<K> = platformOperationStrategies[operation.type];
  const current: AutomationPlatformOperation = operation;
  if (
    current.type === "moderate" &&
    provider === "youtube" &&
    current.action !== "ban" &&
    current.action !== "timeout"
  )
    return { status: "unsupported", provider, type: operation.type };
  const supported = strategy.providers.find((value) => value === provider);
  if (!supported)
    return { status: "unsupported", provider, type: operation.type };
  return {
    status: "supported",
    operation:
      provider === operation.provider
        ? operation
        : strategy.transition(operation, supported),
  };
}
