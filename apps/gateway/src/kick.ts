import * as Schema from "effect/Schema";
import { admitKickEvent } from "./kick-inbox.ts";
import {
  KickRecovery,
  type KickRecoveryIdentity,
  type KickRecoveryReason,
} from "./kick-recovery.ts";
import { RequestError } from "@stream3/workflows/errors";
import {
  randomBytes,
  verify,
  createPublicKey,
  type KeyObject,
} from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  kickIdentity,
  formRequest,
  providerJson,
  decodeProvider,
  kickScopes,
  kickBotScopes,
  pkce,
  ProviderError,
} from "@stream3/providers/accounts";
import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import { workflow, superviseConsumer, type Workflow } from "@stream3/workflows";
import { kickAccounts } from "./persistence.ts";
import type { WebSocket } from "ws";
import {
  AccountRoleSchema,
  type AccountRole,
  type PlatformEvent,
} from "@stream3/contracts";
const external = <A>(run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) => error,
  });
const ttl = 600000;
type Pending = {
  hostId: string;
  role: AccountRole;
  ticket: string;
  verifier: string;
  expiresAt: number;
  result?: unknown;
  error?: boolean;
  busy?: boolean;
};
export function validKickSignature(
  key: KeyObject,
  raw: string,
  headers: IncomingMessage["headers"],
  now = Date.now(),
) {
  const id = headers["kick-event-message-id"],
    timestamp = headers["kick-event-message-timestamp"],
    signature = headers["kick-event-signature"];
  if (
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(id) ||
    typeof timestamp !== "string" ||
    typeof signature !== "string" ||
    signature.length > 1024 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(signature)
  )
    return false;
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time) || Math.abs(now - time) > 300000) return false;
  return verify(
    "RSA-SHA256",
    Buffer.from(`${id}.${timestamp}.${raw}`),
    key,
    Buffer.from(signature, "base64"),
  );
}
/** These documented v1 notifications are ordered barriers around the chat send window. */
const orderedKickEventTypes = new Set([
  "moderation.banned",
  "channel.subscription.gifts",
  "channel.subscription.new",
  "channel.subscription.renewal",
  "kicks.gifted",
  "channel.reward.redemption.updated",
  "channel.followed",
  "livestream.metadata.updated",
  "livestream.status.updated",
]);
export class KickGateway {
  private bindingChanges = new Map<string, number>();
  private pending = new Map<string, Pending>();
  private key?: {
    key: KeyObject;
    expires: number;
  };
  private deliveries = new Map<
    string,
    {
      peer: WebSocket;
      sent: Map<string, number>;
    }
  >();
  constructor(
    readonly orm: EffectSQLiteNodeDatabase,
    readonly peers: Map<string, WebSocket>,
    readonly env: NodeJS.ProcessEnv = process.env,
    readonly now = Date.now,
    private readonly request = providerJson,
  ) {
    this.recovery = new KickRecovery(orm);
  }
  readonly recovery: KickRecovery;
  static make(
    orm: EffectSQLiteNodeDatabase,
    peers: Map<string, WebSocket>,
    env: NodeJS.ProcessEnv = process.env,
    now = Date.now,
    request = providerJson,
  ) {
    return Effect.gen(function* () {
      const gateway = new KickGateway(orm, peers, env, now, request);
      yield* Effect.addFinalizer(() => Effect.sync(() => gateway.close()));
      yield* Effect.forkScoped(
        Effect.forever(
          Effect.sleep("10 seconds").pipe(Effect.andThen(gateway.tick())),
        ).pipe(superviseConsumer("Kick delivery")),
      );
      return gateway;
    });
  }
  tick = Effect.fn(
    {
      self: this,
    },
    function* (this: KickGateway) {
      for (const [state, item] of this.pending)
        if (item.expiresAt < this.now()) this.pending.delete(state);
      for (const host of this.peers.keys()) yield* this.deliver(host);
    },
    workflow,
  );
  close() {
    this.pending.clear();
    this.deliveries.clear();
    this.bindingChanges.clear();
  }
  private config() {
    const clientId = this.env.STREAM3_KICK_CLIENT_ID,
      clientSecret = this.env.STREAM3_KICK_CLIENT_SECRET,
      origin = this.env.STREAM3_PUBLIC_GATEWAY_URL;
    if (!clientId || !clientSecret || !origin)
      throw new Error("Kick account sign-in is not configured on the relay");
    const url = new URL(origin);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw new Error("Kick requires a public HTTPS relay URL");
    return {
      clientId,
      clientSecret,
      redirectUri: `${url.origin}/oauth/kick/callback`,
    };
  }
  register = Effect.fn(
    {
      self: this,
    },
    function* (this: KickGateway, host: string, account: unknown) {
      const bound = yield* this.orm
        .select()
        .from(kickAccounts)
        .where(eq(kickAccounts.host, host))
        .get();
      if (
        typeof account === "string" &&
        bound?.verified &&
        bound.account === account &&
        !this.bindingChanges.has(host)
      ) {
        yield* this.deliver(host);
        return;
      }
      if (
        account !== null &&
        (typeof account !== "string" || !/^\d{1,20}$/.test(account))
      )
        return;
      yield* Effect.acquireUseRelease(
        Effect.sync(() => {
          this.bindingChanges.set(
            host,
            (this.bindingChanges.get(host) ?? 0) + 1,
          );
          this.deliveries.delete(host);
        }),
        () => this.replaceBinding(host, account),
        () =>
          Effect.sync(() => {
            this.deliveries.delete(host);
            const remaining = (this.bindingChanges.get(host) ?? 1) - 1;
            if (remaining) this.bindingChanges.set(host, remaining);
            else this.bindingChanges.delete(host);
          }),
      );
      if (account !== null) yield* this.deliver(host);
    },
    workflow,
  );
  private replaceBinding = Effect.fn(
    { self: this },
    function* (this: KickGateway, host: string, account: string | null) {
      if (account === null) {
        yield* this.orm
          .delete(kickAccounts)
          .where(eq(kickAccounts.host, host))
          .run();
        yield* this.recovery.read(host);
        return;
      }
      const previous = yield* this.orm
        .select()
        .from(kickAccounts)
        .where(eq(kickAccounts.host, host))
        .get();
      if (previous && previous.account !== account)
        yield* this.recovery.read(host);
      yield* this.orm
        .insert(kickAccounts)
        .values({ host, account, verified: true })
        .onConflictDoUpdate({
          target: kickAccounts.host,
          set: { account, verified: true },
        })
        .run();
    },
  );
  /** Reconnect announcements may resume only a provider-verified binding. */
  resume = (host: string, account: unknown) =>
    workflow(
      Effect.gen({ self: this }, function* () {
        if (account === null) return;
        const saved = yield* this.orm
          .select()
          .from(kickAccounts)
          .where(eq(kickAccounts.host, host))
          .get();
        if (!saved?.verified || saved.account !== account)
          return yield* Effect.fail(
            new RequestError(
              "Verify the Kick account before receiving its events",
              403,
            ),
          );
        yield* this.deliver(host);
      }),
    );
  acknowledge = Effect.fn(
    { self: this },
    function* (
      this: KickGateway,
      host: string,
      identity: KickRecoveryIdentity,
    ) {
      const result = yield* this.recovery.change(host, identity, "ack");
      this.deliveries.get(host)?.sent.delete(identity.id);
      yield* this.deliver(host);
      return result;
    },
    workflow,
  );
  inboxControl = Effect.fn(
    { self: this },
    function* (
      this: KickGateway,
      host: string,
      action: "inspect" | "hold" | "discard",
      identity?: KickRecoveryIdentity,
      reason?: KickRecoveryReason,
    ) {
      if (action === "inspect") return yield* this.recovery.inspect(host);
      if (!identity)
        return yield* Effect.fail(
          new RequestError("Kick event identity is required", 400),
        );
      const result = yield* this.recovery.change(
        host,
        identity,
        action,
        reason,
      );
      this.deliveries.get(host)?.sent.delete(identity.id);
      if (action === "discard") yield* this.deliver(host);
      return { ...result, status: yield* this.recovery.inspect(host) };
    },
    workflow,
  );
  private deliver = Effect.fn(
    { self: this },
    function* (this: KickGateway, host: string) {
      const peer = this.peers.get(host);
      if (this.bindingChanges.has(host)) return;
      if (peer?.readyState !== 1) {
        this.deliveries.delete(host);
        return;
      }
      let delivery = this.deliveries.get(host);
      if (delivery?.peer !== peer) {
        delivery = { peer, sent: new Map() };
        this.deliveries.set(host, delivery);
      }
      const rows = yield* this.recovery.window(host);
      if (
        this.bindingChanges.has(host) ||
        this.peers.get(host) !== peer ||
        this.deliveries.get(host) !== delivery
      )
        return;
      const ids = new Set(rows.map((row) => row.id));
      for (const id of delivery.sent.keys())
        if (!ids.has(id)) delivery.sent.delete(id);
      for (let i = 0; i < rows.length; i++) {
        const candidate = rows[i]!;
        // Durable native notifications are selective barriers; ordinary chat retains its 32-frame window.
        if (orderedKickEventTypes.has(candidate.event.type) && i > 0) break;
        const row = candidate;
        if (!row.matches) break;
        if (row.delivery.reason !== null && i > 0) break;
        const sentAt = delivery.sent.get(row.id);
        if (peer.bufferedAmount > 256 * 1024) break;
        if (sentAt === undefined || this.now() - sentAt >= 10000) {
          if (
            this.bindingChanges.has(host) ||
            this.peers.get(host) !== peer ||
            this.deliveries.get(host) !== delivery ||
            peer.readyState !== 1
          )
            return;
          yield* Effect.try({
            try: () =>
              peer.send(
                JSON.stringify({
                  type: "kick-event",
                  event: row.event,
                  identity: { id: row.id, ...row.delivery },
                  reconcileOnly: row.delivery.reason !== null,
                }),
              ),
            catch: () =>
              new RequestError("Kick delivery socket is unavailable", 503),
          });
          delivery.sent.set(row.id, this.now());
        }
        if (
          orderedKickEventTypes.has(row.event.type) ||
          row.delivery.reason !== null
        )
          break;
      }
    },
    workflow,
  );
  handle = Effect.fn(
    {
      self: this,
    },
    function* (
      this: KickGateway,
      path: string,
      req: IncomingMessage,
      res: ServerResponse,
      raw: string,
      authenticated: boolean,
      hostId: string,
      authorize: Workflow<unknown>,
    ) {
      if (!path.startsWith("/oauth/kick/") && path !== "/webhooks/kick")
        return false;
      const send = (status: number, body: unknown) => {
        res.writeHead(status);
        res.end(JSON.stringify(body));
      };
      if (path === "/webhooks/kick") {
        if (req.method !== "POST") {
          send(405, {
            error: "POST required",
          });
          return true;
        }
        return yield* Effect.gen(
          {
            self: this,
          },
          function* () {
            if (!this.key || this.key.expires < Date.now()) {
              const response = yield* external((signal) =>
                this.request(
                  "https://api.kick.com/public/v1/public-key",
                  {},
                  signal,
                ),
              );
              this.key = {
                key: createPublicKey(
                  decodeProvider(
                    Schema.Struct({
                      data: Schema.Struct({ public_key: Schema.String }),
                    }),
                    response,
                  ).data.public_key,
                ),
                expires: Date.now() + 3600000,
              };
            }
            if (!validKickSignature(this.key.key, raw, req.headers)) {
              send(401, {
                error: "Invalid webhook signature",
              });
              return true;
            }
            const payload = JSON.parse(raw);
            const account = String(payload?.broadcaster?.user_id ?? "");
            const type = req.headers["kick-event-type"];
            if (
              !account ||
              typeof type !== "string" ||
              !/^[a-z][a-z._]{0,100}$/.test(type) ||
              ((orderedKickEventTypes.has(type) ||
                type === "chat.message.sent") &&
                req.headers["kick-event-version"] !== "1")
            ) {
              send(400, {
                error: "Invalid event",
              });
              return true;
            }
            const event: PlatformEvent = {
              id: String(req.headers["kick-event-message-id"]),
              sourceId: "kick",
              type,
              observedAt: Date.parse(
                String(req.headers["kick-event-message-timestamp"]),
              ),
              payload,
            };
            const hosts = yield* admitKickEvent(
              this.orm,
              account,
              event,
              this.now(),
            );
            for (const row of hosts)
              yield* this.deliver(row.host).pipe(
                Effect.catch((error) =>
                  Effect.logWarning(
                    "Kick event stored; delivery will retry",
                    error,
                  ),
                ),
              );

            send(200, {
              ok: true,
            });
            return true;
          },
        ).pipe(
          Effect.catchCause((cause) =>
            Cause.hasInterrupts(cause)
              ? Effect.failCause(cause)
              : Effect.sync(() => {
                  send(503, {
                    error: "Webhook could not be stored. Retry delivery.",
                  });
                  return true;
                }),
          ),
        );
      }
      if (path === "/oauth/kick/callback") {
        if (req.method !== "GET") {
          send(405, {
            error: "GET required",
          });
          return true;
        }
        const url = new URL(req.url!, "https://localhost");
        const state = url.searchParams.get("state") ?? "";
        const item = this.pending.get(state);
        if (
          !item ||
          item.expiresAt < Date.now() ||
          item.busy ||
          item.result ||
          item.error
        ) {
          send(400, {
            error: "Sign-in expired or already completed",
          });
          return true;
        }
        item.busy = true;
        return yield* Effect.gen(
          {
            self: this,
          },
          function* () {
            const code = url.searchParams.get("code");
            if (url.searchParams.has("error") || !code || code.length > 8192)
              throw new Error("Sign-in declined");
            const config = this.config();
            item.result = yield* external((signal) =>
              this.request(
                "https://id.kick.com/oauth/token",
                formRequest({
                  client_id: config.clientId,
                  client_secret: config.clientSecret,
                  redirect_uri: config.redirectUri,
                  grant_type: "authorization_code",
                  code,
                  code_verifier: item.verifier,
                }),
                signal,
              ),
            );
            item.expiresAt = Date.now() + 60000;
            send(200, {
              message: "Account authorized. Return to stream3.",
            });
            return true;
          },
        ).pipe(
          // A consumed authorization code cannot safely be exchanged again.
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              if (!item.result) item.error = true;
            }),
          ),
          Effect.catchCause((cause) =>
            Cause.hasInterrupts(cause)
              ? Effect.failCause(cause)
              : Effect.sync(() => {
                  item.error = true;
                  send(400, {
                    error:
                      "Sign-in could not finish. Return to stream3 and try again.",
                  });
                  return true;
                }),
          ),
        );
      }
      if (!authenticated || !/^[a-zA-Z0-9-]{8,80}$/.test(hostId)) {
        send(401, {
          error: "Host authentication required",
        });
        return true;
      }
      if (req.method !== "POST") {
        send(405, {
          error: "POST required",
        });
        return true;
      }
      return yield* Effect.gen(
        {
          self: this,
        },
        function* () {
          const body = raw ? JSON.parse(raw) : {};
          // An older relay rejects these paths before any identity/binding side effect.
          const botPath =
            /^\/oauth\/kick\/bot\/(start|complete|identity|revoke)$/.exec(path);
          const route = botPath ? `/oauth/kick/${botPath[1]}` : path;
          if (path === "/oauth/kick/status") {
            try {
              this.config();
              send(200, {
                configured: true,
              });
            } catch {
              send(200, {
                configured: false,
              });
            }
            return true;
          }
          const requestedRole =
            body.role === undefined
              ? botPath
                ? "bot"
                : "broadcaster"
              : decodeProvider(AccountRoleSchema, body.role);
          const role: AccountRole = botPath ? "bot" : "broadcaster";
          if (requestedRole !== role)
            throw new Error("Kick account role does not match this endpoint");
          if (route === "/oauth/kick/identity") {
            if (
              typeof body.token !== "string" ||
              !body.token ||
              body.token.length > 8192
            )
              throw new Error("Invalid identity request");
            const identity = yield* external((signal) =>
              kickIdentity(body.token, signal, this.request),
            );
            if (role === "broadcaster")
              yield* this.orm.transaction(() =>
                authorize.pipe(
                  Effect.andThen(this.register(hostId, identity.accountId)),
                ),
              );
            else yield* authorize;
            send(200, identity);
            return true;
          }
          const config = this.config();
          if (route === "/oauth/kick/start") {
            if (this.pending.size >= 100) {
              send(429, {
                error: "Too many sign-ins. Try again shortly.",
              });
              return true;
            }
            for (const [state, item] of this.pending)
              if (item.hostId === hostId && item.role === role)
                this.pending.delete(state);
            const state = randomBytes(32).toString("base64url"),
              ticket = randomBytes(32).toString("base64url"),
              proof = pkce();
            this.pending.set(state, {
              hostId,
              role,
              ticket,
              verifier: proof.verifier,
              expiresAt: Date.now() + ttl,
            });
            const url = new URL("https://id.kick.com/oauth/authorize");
            url.search = new URLSearchParams({
              client_id: config.clientId,
              redirect_uri: config.redirectUri,
              response_type: "code",
              scope: (role === "bot" ? kickBotScopes : kickScopes).join(" "),
              state,
              code_challenge: proof.challenge,
              code_challenge_method: "S256",
            }).toString();
            send(200, {
              ticket,
              url: url.href,
            });
            return true;
          }
          if (route === "/oauth/kick/complete") {
            const item = [...this.pending.values()].find(
              (item) =>
                item.ticket === body.ticket &&
                item.hostId === hostId &&
                item.role === role &&
                item.expiresAt > Date.now(),
            );
            if (!item || item.error) {
              send(400, {
                error: "Sign-in expired or declined",
              });
              return true;
            }
            send(
              200,
              item.result ?? {
                pending: true,
              },
            );
            return true;
          }
          if (path === "/oauth/kick/refresh") {
            if (
              typeof body.refreshToken !== "string" ||
              body.refreshToken.length > 8192
            )
              throw new Error("Invalid refresh request");
            send(
              200,
              yield* external((signal) =>
                this.request(
                  "https://id.kick.com/oauth/token",
                  formRequest({
                    client_id: config.clientId,
                    client_secret: config.clientSecret,
                    grant_type: "refresh_token",
                    refresh_token: body.refreshToken,
                  }),
                  signal,
                ),
              ),
            );
            return true;
          }
          if (route === "/oauth/kick/revoke") {
            if (typeof body.token !== "string" || body.token.length > 8192)
              throw new Error("Invalid revocation request");
            for (const [token, hint] of [
              [body.token, "access_token"],
              [body.refreshToken, "refresh_token"],
            ]) {
              if (typeof token !== "string" || !token || token.length > 8192)
                throw new Error("Invalid revocation token");
              const url = new URL("https://id.kick.com/oauth/revoke");
              url.search = new URLSearchParams({
                token,
                token_type_hint: hint,
              }).toString();
              yield* external((signal) =>
                this.request(
                  url.href,
                  {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/x-www-form-urlencoded",
                    },
                  },
                  signal,
                ),
              );
            }
            if (role === "broadcaster") yield* this.register(hostId, null);
            send(200, {
              ok: true,
            });
            return true;
          }
          send(404, {
            error: "Not found",
          });
          return true;
        },
      ).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterrupts(cause)
            ? Effect.failCause(cause)
            : Effect.sync(() => {
                const error = Cause.squash(cause);
                send(error instanceof ProviderError ? error.status : 400, {
                  error:
                    "Kick account request failed. Check relay configuration or reconnect your account.",
                });
                return true;
              }),
        ),
      );
    },
    workflow,
  );
}
