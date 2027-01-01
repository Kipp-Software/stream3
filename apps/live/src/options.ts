import type { ReadProviderSnapshot } from "@stream3/live/automation/provider-snapshots";
import type * as Clock from "effect/Clock";
import type { makeCommunitySettings } from "@stream3/live/community/settings";
import type { UserGroupHooks } from "@stream3/live/user-groups";
import type {
  makeBroadcastClient,
  BroadcastLifetime,
} from "@stream3/live/broadcast/client";
import type { PluginWebhookVault } from "@stream3/live/plugins/vault";
import type { ObsPasswordVault } from "@stream3/live/obs/vault";
import type { EngineHost } from "@stream3/live/engine/host";
import type { ObsRequestSecrets } from "@stream3/live/obs/request-secrets";
import type { makeAutomations } from "@stream3/live/automation/service";
import type { AutomationActions } from "@stream3/live/automation/actions";
import type { MetricsSnapshot } from "@stream3/contracts";
import type { EventResources } from "@stream3/live/event-resources";
import type { LiveHttpServices } from "./http.ts";
import type { Accounts } from "@stream3/live/accounts/service";
import type { SessionVault } from "@stream3/live/accounts/vault";
import type { messageDeletion } from "@stream3/live/automation/delete-message";
import type { ChatFeed } from "@stream3/live/chat/service";
import type * as Effect from "effect/Effect";

export type MockAutomationServices = {
  runtime: LiveHttpServices["runtime"];
  orm: EventResources["orm"];
  events: Pick<EventResources["events"], "acceptUniqueInputs">;
  handlers: Pick<
    Effect.Success<ReturnType<typeof makeAutomations>>["handlers"],
    "/api/automations/preview" | "/api/automations/run"
  >;
  metrics: Effect.Effect<MetricsSnapshot>;
  maintenance: () => boolean;
};

export type RunBoundary = <A, E>(
  effect: Effect.Effect<A, E>,
  options?: { signal: AbortSignal },
) => Promise<A>;
export type LiveOptions = {
  directory: string;
  hostId: string;
  controlToken: string;
  port: number;
  webRoot?: string;
  /** Foreground development renderer; never persisted as a release. */
  devOrigin?: string;
  /** Optional loopback input simulator owned by the foreground dev process. */
  devAutomation?: (
    services: MockAutomationServices,
  ) => Promise<AsyncDisposable>;
  /** Local test composition only. No API, environment or publication can enable this. */
  isolated?: {
    onAir?: boolean;
    readSnapshot?: ReadProviderSnapshot;
    connector?: NonNullable<Parameters<typeof makeAutomations>[1]>["connector"];
    /** Only community setting validation sees these test identities. No sessions. */
    appFile?: NonNullable<Parameters<typeof makeAutomations>[1]>["appFile"];
    calculationDraw?: NonNullable<
      Parameters<typeof makeAutomations>[1]
    >["calculationDraw"];
    settingConnections?: NonNullable<
      Parameters<typeof makeCommunitySettings>[6]
    >;
    settingAccounts?: readonly {
      provider: "twitch" | "youtube" | "kick";
      accountId: string;
      status: "connected";
    }[];
    ready: (
      services: MockAutomationServices,
      origin: string,
      groups: Pick<UserGroupHooks, "save" | "mutate">,
      chat: ChatFeed,
    ) => void;
    ownerRewards?: NonNullable<
      Parameters<typeof makeAutomations>[1]
    >["ownerRewards"];
    deleteMessage?: Parameters<typeof messageDeletion>[1];
    actions: Effect.Success<typeof AutomationActions>;
    broadcast: Effect.Success<ReturnType<typeof makeBroadcastClient>>;
    hue?: NonNullable<Parameters<typeof makeCommunitySettings>[8]>;
    request: NonNullable<Parameters<typeof makeCommunitySettings>[5]>;
  };
  accountVault?: SessionVault;
  accountProviders?: Parameters<typeof Accounts.make>[0]["api"];
  accountEvents?: boolean;
  twitchIntakeClock?: Clock.Clock;
  emoteFetcher?: typeof fetch;
  pluginReadPoll?: (url: string, signal: AbortSignal) => Promise<string>;
  /** The desktop supplies the bundled engine host. Isolated fixtures can omit it. */
  engine?: EngineHost;
  obsConnectionVault?: (id: string) => ObsPasswordVault;
  obsRequestSecrets?: ObsRequestSecrets;
  pluginWebhookVault?: PluginWebhookVault;
  relay?: { url: string; key: string };
  broadcastWorker?: URL;
  /** Only supervised releases and continuity tests keep a worker across Live restarts. */
  broadcastLifetime?: BroadcastLifetime;
  nativeHelper?: { executable: string; entry: string };
  onShutdown?: () => void;
};
