import { LiveAccounts } from "./accounts.ts";
import { LiveViews } from "./views.ts";
import { LiveDevices } from "./devices.ts";
import { managedShow, streamTransitions } from "./show.ts";
import { makeBroadcastClient } from "@stream3/live/broadcast/client";
import type { LiveOptions } from "./options.ts";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as Effect from "effect/Effect";

/** Manual commands and automation share one executor and one set of destinations. */
const makeLiveBroadcast = Effect.fn(function* (
  options: Pick<
    LiveOptions,
    | "isolated"
    | "directory"
    | "hostId"
    | "broadcastLifetime"
    | "broadcastWorker"
  >,
) {
  const { obs, ensureProduction, attachBroadcast } = yield* LiveDevices;
  const views = yield* LiveViews;
  const { accountApi, accountsReady } = yield* LiveAccounts;
  const broadcast = yield* options.isolated
    ? Effect.succeed(options.isolated.broadcast)
    : makeBroadcastClient({
        directory: options.directory,
        hostId: options.hostId,
        lifetime: options.broadcastLifetime,
        entry:
          options.broadcastWorker ??
          new URL(
            import.meta.url.endsWith(".ts")
              ? "../../broadcast/src/worker-main.ts"
              : "./broadcast-worker.mjs",
            import.meta.url,
          ),
        changed: views.host,
        observeDelivery: streamTransitions(obs.followBroadcast()),
        accounts: accountApi,
        accountsReady,
        connection: () => obs.connectionSettings(),
        ensureProduction,
      });
  attachBroadcast(() => managedShow(broadcast.snapshot(), broadcast.recovery));
  return { broadcast };
});

export const LiveBroadcast = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveBroadcast>>
>("stream3/LiveBroadcast");
export const broadcastLayer = (...args: Parameters<typeof makeLiveBroadcast>) =>
  Layer.effect(LiveBroadcast, makeLiveBroadcast(...args));
