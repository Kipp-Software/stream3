import * as Context from "effect/Context";
import type * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { WebSocket } from "ws";
import type { providerJson } from "@stream3/providers/accounts";
import { normalizePluginWebhook } from "@stream3/providers/webhooks";
import { DatabaseConnection, databaseLayer } from "@stream3/workflows/database";
import { gatewayIdentity, type GatewayConfiguration } from "./identity.ts";
import { KickGateway } from "./kick.ts";
import { acquireGatewayOwnership } from "./ownership.ts";
import { initializeGateway } from "./persistence.ts";
import { PluginGateway } from "./plugins.ts";

export type GatewayOptions = {
  port?: number;
  directory?: string;
  configuration?: GatewayConfiguration;
  fixture?: boolean;
  publicUrl?: string;
  kickRequest?: typeof providerJson;
  clock?: Clock.Clock;
};

const makeGatewayServices = Effect.fn(function* (options: GatewayOptions) {
  const db = yield* DatabaseConnection;
  // Only ownership acquisition and its release are masked. The workers run
  // interruptibly and stop before the lease and its database are released.
  yield* Effect.acquireRelease(acquireGatewayOwnership(db), Effect.orDie);
  yield* initializeGateway;
  const identity = gatewayIdentity(db);
  const configuration =
    options.configuration ??
    (process.env.STREAM3_GATEWAY_CONFIG
      ? (JSON.parse(
          readFileSync(process.env.STREAM3_GATEWAY_CONFIG, "utf8"),
        ) as GatewayConfiguration)
      : undefined);
  if (configuration) yield* identity.configure(configuration);

  const peers = new Map<string, WebSocket>();
  const kick = yield* KickGateway.make(
    db,
    peers,
    undefined,
    undefined,
    options.kickRequest,
  );
  const workers = yield* Effect.scope;
  // A fixture can request an ephemeral port. Attach this worker to the
  // gateway lifetime even though its public origin is known only after bind.
  const pluginsForPort = (port: number) => {
    const origin =
      options.publicUrl ??
      process.env.STREAM3_PUBLIC_GATEWAY_URL ??
      (options.fixture ? `http://127.0.0.1:${port}` : undefined);
    return origin
      ? PluginGateway.make(db, peers, {
          origin,
          allowLoopbackHttp: options.fixture === true,
          normalize: normalizePluginWebhook,
        }).pipe(Effect.provideService(Scope.Scope, workers))
      : Effect.succeed(null);
  };
  return { identity, peers, kick, pluginsForPort };
});

export type GatewayServices = Effect.Success<
  ReturnType<typeof makeGatewayServices>
>;
export const GatewayServices = Context.Service<GatewayServices>(
  "stream3/GatewayServices",
);
export const gatewayLayer = (directory: string, options: GatewayOptions) =>
  Layer.effect(GatewayServices, makeGatewayServices(options)).pipe(
    Layer.provide(databaseLayer(resolve(directory, "gateway.sqlite"))),
  );
