import { createHash, randomBytes } from "node:crypto";
import * as Effect from "effect/Effect";
import type { ApiInput } from "@stream3/contracts";
import type { EffectApiHandlersFor } from "../api-router.ts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
import { entitled, type AccessOwner } from "./access.ts";
export type RemoteOwner = AccessOwner & {
  readonly state: AccessOwner["state"] & { hostName: string };
  configure: (
    input: ApiInput<"/api/remote/config"> & { hostName?: string },
  ) => Workflow<unknown>;
  revoke: (id: string) => Workflow<unknown>;
  pair: (name: string) => Workflow<string>;
};

/** One host owns its expiring pairing capability and bounded admission attempts. */
export function makeRemote(options: {
  store: RemoteOwner;
  changed: () => void;
  remoteStatus: () => { url: string; connected: boolean };
  port: number;
}) {
  const { store } = options;
  let pair: { code: string; expires: number } | null = null;
  let pairAttempts: number[] = [];
  const handlers = {
    "/api/remote/config": (body) =>
      workflow(
        Effect.gen(function* () {
          const before = store.state;
          yield* store.configure(body);
          if (
            before.remoteEnabled !== store.state.remoteEnabled ||
            before.testEntitlement !== store.state.testEntitlement
          )
            options.changed();
          return {
            ok: true as const,
          };
        }),
      ),
    "/api/remote/pair": () =>
      workflow(
        Effect.gen(function* () {
          if (!entitled(store) || !store.state.remoteEnabled)
            return yield* Effect.fail(
              new RequestError("Enable the remote add-on first", 403),
            );
          pair = {
            code: randomBytes(9).toString("base64url"),
            expires: Date.now() + 120000,
          };
          return {
            ...pair,
            url:
              options.remoteStatus().url || `http://127.0.0.1:${options.port}`,
          };
        }),
      ),
    "/api/remote/revoke": (input) =>
      workflow(
        Effect.gen(function* () {
          yield* store.revoke(input.id);
          options.changed();
          return {
            ok: true as const,
          };
        }),
      ),
  } satisfies EffectApiHandlersFor<
    "/api/remote/config" | "/api/remote/pair" | "/api/remote/revoke"
  >;
  return {
    handlers,
    accept: (body: ApiInput<"/api/pair">) =>
      workflow(
        Effect.gen(function* () {
          pairAttempts = pairAttempts.filter((n) => Date.now() - n < 60000);
          if (pairAttempts.length >= 10)
            return yield* Effect.fail(
              new RequestError(
                "Too many pairing attempts. Wait a minute.",
                429,
              ),
            );
          pairAttempts.push(Date.now());
          if (!store.state.remoteEnabled || !entitled(store))
            return yield* Effect.fail(
              new RequestError("Remote add-on is inactive", 403),
            );
          if (
            !pair ||
            pair.expires < Date.now() ||
            hash(body.code) !== hash(pair.code)
          )
            return yield* Effect.fail(
              new RequestError("Pairing code is invalid or expired", 401),
            );
          // Consume before yielding: concurrent admissions must not reuse this capability.
          // A failed or interrupted enrollment requires a fresh code, never an automatic replay.
          pair = null;
          const token = yield* store.pair(body.name || "iPhone");
          options.changed();
          return {
            token,
            hostName: store.state.hostName,
          };
        }),
      ),
  };
}
