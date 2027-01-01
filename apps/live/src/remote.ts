import { LiveViews } from "./views.ts";
import { makeRemoteOwner } from "@stream3/live/remote/store";
import { makeRemote } from "@stream3/live/remote/service";
import { createRelay } from "@stream3/live/relay";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as Effect from "effect/Effect";
import { DatabaseConnection } from "@stream3/workflows/database";
import type { LiveOptions } from "./options.ts";

const makeLiveRemote = Effect.fn(function* (
  options: Pick<LiveOptions, "hostId" | "controlToken" | "relay">,
  getPort: () => number,
) {
  const orm = yield* DatabaseConnection;
  const views = yield* LiveViews;
  const remoteOwner = yield* makeRemoteOwner({
    orm,
    hostId: options.hostId,
    adminToken: options.controlToken,
  });
  const relayUrl = options.relay?.url ?? process.env.STREAM3_RELAY_URL;
  const relayKey = options.relay?.key ?? process.env.STREAM3_RELAY_KEY;
  const relay = createRelay({
    hostId: options.hostId,
    connection:
      relayUrl && relayKey ? { url: relayUrl, key: relayKey } : undefined,
    changed: views.host,
  });
  yield* Effect.addFinalizer(() => Effect.promise(() => relay.close()));
  const remote = makeRemote({
    store: remoteOwner,
    changed: views.host,
    remoteStatus: relay.status,
    get port() {
      return getPort();
    },
  });
  return { remoteOwner, relay, remote };
});
export const LiveRemote =
  Context.Service<Effect.Success<ReturnType<typeof makeLiveRemote>>>(
    "stream3/LiveRemote",
  );
export const remoteLayer = (...args: Parameters<typeof makeLiveRemote>) =>
  Layer.effect(LiveRemote, makeLiveRemote(...args));
