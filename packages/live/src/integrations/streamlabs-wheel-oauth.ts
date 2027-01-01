import { randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Semaphore from "effect/Semaphore";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { ApiInput, StreamlabsWheelStatus } from "@stream3/contracts";
import { external, workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { forkLiveConsumer } from "../activation.ts";
import { effectApiRouter, type RouteHandlers } from "../api-router.ts";
import {
  systemPluginWebhookVault,
  type PluginWebhookVault,
} from "../plugins/vault.ts";
import { streamlabsWheelConnection as table } from "./schema.ts";
import {
  exchangeStreamlabsWheel,
  streamlabsWheelAuthorize,
} from "./streamlabs-wheel-provider.ts";
import {
  spinStreamlabsWheel,
  StreamlabsWheelError,
} from "./streamlabs-wheel.ts";

type Row = typeof table.$inferSelect;
export function makeStreamlabsWheel(options: {
  orm: EffectSQLiteNodeDatabase;
  hostId: string;
  origin: () => string;
  vault?: PluginWebhookVault;
  app?: { clientId: string; clientSecret: string };
  exchange?: typeof exchangeStreamlabsWheel;
  spin?: typeof spinStreamlabsWheel;
  now?: () => number;
}) {
  return Effect.gen(function* () {
    const vault = options.vault ?? systemPluginWebhookVault(options.hostId);
    const now = options.now ?? Date.now;
    const lock = yield* Semaphore.make(1);
    const scope = yield* Effect.scope;
    let pendingMutations = 0;
    const ownedMutation = <A>(operation: Workflow<A>) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          if (pendingMutations >= 16)
            return yield* Effect.fail(
              new RequestError(
                "Wheel settings are busy. Try again shortly.",
                429,
              ),
            );
          pendingMutations++;
          const worker = yield* Effect.forkIn(
            Effect.interruptible(operation).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  pendingMutations--;
                }),
              ),
            ),
            scope,
          );
          return yield* restore(Fiber.join(worker));
        }),
      );
    const [row] = yield* options.orm
      .select()
      .from(table)
      .where(eq(table.id, "wheel"));
    let saved: Row | undefined = row;
    let error: string | null = null;
    let deniedSecretRef: string | null = null;
    const app =
      options.app ??
      (process.env.STREAM3_STREAMLABS_CLIENT_ID &&
      process.env.STREAM3_STREAMLABS_CLIENT_SECRET
        ? {
            clientId: process.env.STREAM3_STREAMLABS_CLIENT_ID,
            clientSecret: process.env.STREAM3_STREAMLABS_CLIENT_SECRET,
          }
        : undefined);
    type Pending = {
      revision: number;
      createdAt: number;
      controller: AbortController;
      app: { clientId: string; clientSecret: string };
      redirectUri: string;
    } & ({ phase: "waiting"; state: string } | { phase: "exchanging" });
    let pending: Pending | undefined;
    const sends = new Set<AbortController>();
    const cancel = () => {
      pending?.controller.abort();
      pending = undefined;
    };
    const abortSends = () => {
      for (const send of sends) send.abort();
    };
    const expire = () => {
      if (pending && now() - pending.createdAt >= 600000) {
        cancel();
        error = "Sign-in expired. Start again.";
      }
    };
    yield* Effect.forever(
      Effect.sleep("30 seconds").pipe(Effect.andThen(Effect.sync(expire))),
    ).pipe(forkLiveConsumer("Wheel sign-in expiry"));
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        cancel();
        abortSends();
      }),
    );
    const redirectUri = () =>
      `${options.origin()}/oauth/integrations/streamlabs-wheel/callback`;
    const credentialUnavailable =
      "Wheel credentials are unavailable. Unlock your system keychain and choose Retry keychain, or sign in again.";
    let credentialsReady = saved?.secretRef
      ? yield* external(() => vault.read(saved!.secretRef!)).pipe(
          Effect.map(Boolean),
          Effect.catch(() => Effect.succeed(false)),
        )
      : false;
    if (saved?.secretRef && !credentialsReady) error = credentialUnavailable;
    const status = Effect.sync((): StreamlabsWheelStatus => {
      expire();
      const expired = saved?.expiresAt != null && saved.expiresAt <= now();
      return {
        revision: saved?.revision ?? 0,
        accountId: saved?.accountId ?? "",
        name: saved?.name ?? "",
        connected:
          !!saved?.secretRef &&
          credentialsReady &&
          saved.authorized &&
          saved.secretRef !== deniedSecretRef &&
          !expired,
        canRetryCredentials: !!saved?.secretRef && !credentialsReady,
        available: !!app,
        authorizing: !!pending,
        redirectUri: redirectUri(),
        error:
          error ??
          (expired ? "Wheel authorization expired. Sign in again." : null),
      };
    });
    const begin = (
      input: ApiInput<"/api/integrations/streamlabs-wheel/begin">,
    ) =>
      workflow(
        lock.withPermit(
          Effect.gen(function* () {
            expire();
            if ((saved?.revision ?? 0) !== input.expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "Wheel connection changed. Refresh before signing in.",
                  409,
                ),
              );
            const selected = input.app ?? app;
            if (!selected)
              return yield* Effect.fail(
                new RequestError(
                  "Enter your Streamlabs OAuth client ID and secret.",
                ),
              );
            cancel();
            const request: Pending = {
              phase: "waiting",
              state: randomBytes(32).toString("base64url"),
              revision: input.expectedRevision,
              createdAt: now(),
              controller: new AbortController(),
              app: selected,
              redirectUri: redirectUri(),
            };
            pending = request;
            error = null;
            return {
              url: streamlabsWheelAuthorize(
                selected.clientId,
                request.redirectUri,
                request.state,
              ),
            };
          }),
        ),
      );
    const handleCallback = (url: URL) =>
      workflow(
        Effect.gen(function* () {
          expire();
          const waiting = pending;
          if (
            !waiting ||
            waiting.phase !== "waiting" ||
            waiting.state !== url.searchParams.get("state")
          )
            return yield* Effect.fail(
              new RequestError(
                "Sign-in expired or was already completed. Start again.",
                400,
              ),
            );
          // Consume the nonce before yielding; retain owner identity to fence cancellation/replacement.
          const request: Pending = {
            phase: "exchanging",
            revision: waiting.revision,
            createdAt: waiting.createdAt,
            controller: waiting.controller,
            app: waiting.app,
            redirectUri: waiting.redirectUri,
          };
          pending = request;
          if (url.searchParams.has("error")) {
            cancel();
            error = "Sign-in was declined.";
            return "Sign-in declined. Return to stream3.";
          }
          const code = url.searchParams.get("code");
          if (!code || code.length > 8192) {
            cancel();
            return yield* Effect.fail(
              new RequestError(
                "Streamlabs did not return a valid authorization code.",
              ),
            );
          }
          const current = () =>
            pending === request &&
            !request.controller.signal.aborted &&
            (saved?.revision ?? 0) === request.revision &&
            now() - request.createdAt < 600000;
          return yield* Effect.gen(function* () {
            if (!current())
              return yield* Effect.fail(
                new RequestError(
                  "Wheel connection changed during sign-in.",
                  409,
                ),
              );
            const exchangeStartedAt = now();
            const grant = yield* external((signal) =>
              (options.exchange ?? exchangeStreamlabsWheel)(
                { ...request.app, redirectUri: request.redirectUri, code },
                AbortSignal.any([signal, request.controller.signal]),
              ),
            );
            const expiresAt =
              grant.expiresIn == null
                ? null
                : exchangeStartedAt + grant.expiresIn * 1000;
            const expired = () => expiresAt != null && expiresAt <= now();
            return yield* lock.withPermit(
              Effect.gen(function* () {
                if (expired())
                  return yield* Effect.fail(
                    new RequestError(
                      "Wheel authorization expired during sign-in. Start again.",
                      409,
                    ),
                  );
                if (!current())
                  return yield* Effect.fail(
                    new RequestError(
                      "Wheel sign-in was cancelled or the connection changed.",
                      409,
                    ),
                  );
                const secretRef = `streamlabs-wheel:${randomUUID()}`;
                yield* external(() => vault.write(secretRef, grant.token));
                const previous = saved;
                const next: Row = {
                  id: "wheel",
                  accountId: grant.accountId,
                  name: grant.name,
                  revision: request.revision + 1,
                  secretRef,
                  authorized: true,
                  expiresAt,
                };
                yield* options.orm
                  .transaction(() =>
                    Effect.gen(function* () {
                      const [existing] = yield* options.orm
                        .select()
                        .from(table)
                        .where(eq(table.id, "wheel"));
                      if (expired())
                        return yield* Effect.fail(
                          new RequestError(
                            "Wheel authorization expired during sign-in. Start again.",
                            409,
                          ),
                        );
                      if (
                        !current() ||
                        (existing?.revision ?? 0) !== request.revision
                      )
                        return yield* Effect.fail(
                          new RequestError(
                            "Wheel connection changed during sign-in.",
                            409,
                          ),
                        );
                      yield* options.orm
                        .insert(table)
                        .values(next)
                        .onConflictDoUpdate({ target: table.id, set: next });
                    }),
                  )
                  .pipe(
                    Effect.tapError(() =>
                      external(() => vault.remove(secretRef)).pipe(
                        Effect.catch(() => Effect.void),
                      ),
                    ),
                  );
                saved = next;
                credentialsReady = true;
                abortSends();
                pending = undefined;
                error = null;
                if (previous?.secretRef)
                  yield* external(() => vault.remove(previous.secretRef!)).pipe(
                    Effect.catch(() =>
                      Effect.sync(() => {
                        error =
                          "Wheel connected, but an older local credential could not be removed. Check the system keychain.";
                      }),
                    ),
                  );
                return "Streamlabs wheel connected. Return to stream3.";
              }),
            );
          }).pipe(
            Effect.tapError(() =>
              Effect.sync(() => {
                if (pending === request) {
                  cancel();
                  error =
                    "Wheel sign-in failed. Your saved connection was kept; check app settings and sign in again.";
                }
              }),
            ),
          );
        }),
      );
    const remove = (expectedRevision: number) =>
      workflow(
        lock.withPermit(
          Effect.gen(function* () {
            if ((saved?.revision ?? 0) !== expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "Wheel connection changed. Refresh before disconnecting.",
                  409,
                ),
              );
            cancel();
            abortSends();
            if (!saved) return { ok: true as const };
            const previous = saved;
            const disabled = {
              ...previous,
              authorized: false,
              revision: previous.revision + 1,
            };
            yield* options.orm.transaction(() =>
              Effect.gen(function* () {
                const [existing] = yield* options.orm
                  .select()
                  .from(table)
                  .where(eq(table.id, "wheel"));
                if (existing?.revision !== expectedRevision)
                  return yield* Effect.fail(
                    new RequestError("Wheel connection changed.", 409),
                  );
                yield* options.orm
                  .update(table)
                  .set(disabled)
                  .where(eq(table.id, "wheel"));
              }),
            );
            saved = disabled;
            credentialsReady = false;
            if (previous.secretRef)
              yield* external(() => vault.remove(previous.secretRef!)).pipe(
                Effect.tapError(() =>
                  Effect.sync(() => {
                    error =
                      "Wheel disconnected, but local credential removal failed. Retry Disconnect.";
                  }),
                ),
              );
            const removed = { ...disabled, secretRef: null, expiresAt: null };
            yield* options.orm
              .update(table)
              .set(removed)
              .where(eq(table.id, "wheel"));
            saved = removed;
            error = null;
            return { ok: true as const };
          }),
        ),
      );
    const spin = () =>
      workflow(
        Effect.gen(function* () {
          const selected = saved;
          if (selected?.secretRef && !credentialsReady)
            return yield* Effect.fail(
              new StreamlabsWheelError("failure", credentialUnavailable),
            );
          if (
            !selected?.secretRef ||
            !selected.authorized ||
            selected.secretRef === deniedSecretRef ||
            (selected.expiresAt != null && selected.expiresAt <= now())
          )
            return yield* Effect.fail(
              new StreamlabsWheelError(
                "failure",
                "Authorize Streamlabs wheel access in Connections before spinning.",
              ),
            );
          if (sends.size >= 32)
            return yield* Effect.fail(
              new StreamlabsWheelError(
                "failure",
                "Too many wheel requests are pending. Wait before trying again.",
              ),
            );
          const controller = new AbortController();
          sends.add(controller);
          const current = () =>
            saved?.revision === selected.revision &&
            saved.secretRef === selected.secretRef &&
            saved.authorized &&
            saved.secretRef !== deniedSecretRef &&
            (saved.expiresAt == null || saved.expiresAt > now()) &&
            !controller.signal.aborted;
          return yield* Effect.gen(function* () {
            const token = yield* external(() =>
              vault.read(selected.secretRef!),
            ).pipe(
              Effect.mapError(
                () =>
                  new StreamlabsWheelError("failure", credentialUnavailable),
              ),
              Effect.tapError(() =>
                Effect.sync(() => {
                  if (current()) {
                    credentialsReady = false;
                    error = credentialUnavailable;
                  }
                }),
              ),
            );
            if (!token && current()) {
              credentialsReady = false;
              error = credentialUnavailable;
            }
            if (!token || !current())
              return yield* Effect.fail(
                new StreamlabsWheelError(
                  "failure",
                  "Wheel authorization changed. Reconnect before spinning.",
                ),
              );
            return yield* external((signal) =>
              (options.spin ?? spinStreamlabsWheel)(
                token,
                AbortSignal.any([signal, controller.signal]),
              ),
            ).pipe(
              Effect.tapError((cause) => {
                if (
                  !(cause instanceof StreamlabsWheelError) ||
                  !cause.authorizationRejected
                )
                  return Effect.void;
                if (
                  saved?.revision !== selected.revision ||
                  saved.secretRef !== selected.secretRef
                )
                  return Effect.void;
                // Denial must take effect even when bounded persistence admission is full.
                deniedSecretRef = selected.secretRef;
                abortSends();
                return ownedMutation(
                  workflow(
                    lock.withPermit(
                      Effect.gen(function* () {
                        if (
                          saved?.revision !== selected.revision ||
                          saved.secretRef !== selected.secretRef
                        )
                          return;
                        const next = {
                          ...selected,
                          revision: selected.revision + 1,
                          authorized: false,
                        };
                        const updated = yield* options.orm.transaction(() =>
                          Effect.gen(function* () {
                            const [existing] = yield* options.orm
                              .select()
                              .from(table)
                              .where(eq(table.id, "wheel"));
                            if (
                              existing?.revision !== selected.revision ||
                              existing.secretRef !== selected.secretRef
                            )
                              return false;
                            yield* options.orm
                              .update(table)
                              .set(next)
                              .where(eq(table.id, "wheel"));
                            return true;
                          }),
                        );
                        if (updated) {
                          saved = next;
                          error =
                            "Streamlabs rejected wheel access. Sign in again with wheel.write permission.";
                          abortSends();
                        }
                      }),
                    ),
                  ),
                ).pipe(
                  Effect.catch(() =>
                    Effect.sync(() => {
                      if (
                        saved?.revision === selected.revision &&
                        saved.secretRef === selected.secretRef
                      )
                        error =
                          "Streamlabs rejected wheel access, but saving that status failed. Reconnect before spinning again.";
                    }),
                  ),
                );
              }),
            );
          }).pipe(Effect.ensuring(Effect.sync(() => sends.delete(controller))));
        }),
      );
    const callback = (url: URL) => ownedMutation(handleCallback(url));
    const disconnect = (expectedRevision: number) =>
      ownedMutation(remove(expectedRevision));
    const retryCredentials = (expectedRevision: number) =>
      ownedMutation(
        workflow(
          lock.withPermit(
            Effect.gen(function* () {
              const selected = saved;
              if (
                !selected?.secretRef ||
                selected.revision !== expectedRevision
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Wheel connection changed. Refresh before retrying credentials.",
                    409,
                  ),
                );
              const ready = yield* external(() =>
                vault.read(selected.secretRef!),
              ).pipe(
                Effect.map(Boolean),
                Effect.catch(() => Effect.succeed(false)),
              );
              if (
                saved?.revision !== selected.revision ||
                saved.secretRef !== selected.secretRef
              )
                return yield* Effect.fail(
                  new RequestError("Wheel connection changed.", 409),
                );
              credentialsReady = ready;
              if (!ready) error = credentialUnavailable;
              else if (error === credentialUnavailable) error = null;
              return yield* status;
            }),
          ),
        ),
      );
    return {
      status,
      begin,
      callback,
      disconnect,
      spin,
      retryCredentials,
      ...effectApiRouter({
        "/api/integrations/streamlabs-wheel/status": () => status,
        "/api/integrations/streamlabs-wheel/begin": begin,
        "/api/integrations/streamlabs-wheel/retry-credentials": (input) =>
          retryCredentials(input.expectedRevision),
        "/api/integrations/streamlabs-wheel/cancel": () =>
          Effect.sync(() => {
            cancel();
            return { ok: true as const };
          }),
        "/api/integrations/streamlabs-wheel/disconnect": (input) =>
          disconnect(input.expectedRevision),
      } satisfies RouteHandlers<"streamlabs">),
    };
  });
}
