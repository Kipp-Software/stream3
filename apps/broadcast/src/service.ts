import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { randomUUID } from "node:crypto";
import {
  broadcastRetirementBlockedReason,
  type ApiInput,
  type BroadcastOutputReview,
  type MultistreamState,
  type Destination,
  type ManualDestination,
  type AccountConnection,
  type AccountDestination,
  destinationReadiness,
  destinationPresets,
  maxCustomDestinations,
  maxSavedDestinations,
  type DestinationStatus,
  StreamKeySchema,
  unreachable,
  type FeedProfile,
  type BroadcastFeed,
} from "@stream3/contracts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { BroadcastRepository } from "./repository.ts";
import type { ObsController } from "@stream3/live/obs/controller";
import type { BroadcastStop } from "@stream3/live/broadcast/control-protocol";
import { RequestError } from "@stream3/workflows/errors";
import { external, workflow, superviseConsumer } from "@stream3/workflows";
import { commandExecutor, serialWorkflow } from "@stream3/live/operations";
import { BridgeHealth } from "./health.ts";
import { LocalRelay } from "./relay.ts";
import { planBroadcast, destinationFeeds, routeId } from "./plan.ts";
import type { BroadcastCredentials } from "@stream3/live/accounts/broadcast";
import { obsBridge, type ObsBridge } from "./obs-bridge.ts";
import { systemBroadcastVault, type BroadcastVault } from "./vault.ts";

// Only the lease token and its scope survive worker loss. The Twitch key
// goes directly from the authorized account to the native arm request.
const Recovery = Schema.Struct({
  instanceId: Schema.String.check(Schema.isUUID()),
  bridgeOwner: Schema.String.check(Schema.isUUID()),
  mode: Schema.Literals(["twitch", "bridge"]),
});
export type Relay = Pick<
  LocalRelay,
  | "alive"
  | "start"
  | "input"
  | "add"
  | "remove"
  | "status"
  | "close"
  | "startVertical"
>;
export type MultistreamOptions = {
  vault?: BroadcastVault;
  bridge?: (engine: ObsBridge) => ObsBridge;
  createRelay?: () => Relay;
  accounts?: {
    snapshot: () => AccountConnection[];
    prepareBroadcast?: (
      destination: AccountDestination,
      signal: AbortSignal,
    ) => Promise<BroadcastCredentials>;
  };
};

type Command = ApiInput<"/api/multistream/command">;
type StopObservation = NonNullable<
  Awaited<ReturnType<ObsController["refreshOutput"]>>
>;
function matchesOutput(
  expected: BroadcastOutputReview,
  output: StopObservation,
) {
  switch (expected.state) {
    case "unavailable":
      // Live can lose its own connection while the worker still owns the engine lease.
      return true;
    case "idle":
      return !output.live;
    case "active":
      return output.live && expected.sessionId === (output.sessionId ?? null);
    default:
      return unreachable(expected);
  }
}
const changedBroadcast = () =>
  new RequestError("The broadcast changed. Review the stream again.", 409);
// One attempt owns all transient resources and delivery/stop projections. A new
// attempt replaces this object only after the previous resources are released.
type SessionStatus =
  | Exclude<MultistreamState["session"], { state: "active" }>
  | { state: "active"; monotonicStarted: number };
type BroadcastSession = {
  attemptId: string;
  status: SessionStatus;
  native: {
    id: string | null;
    instanceId: string;
    owner: string;
    dual: boolean;
    primary: "owned" | "detached" | "unknown";
    profiles: FeedProfile[];
    health: BridgeHealth;
    healthRequest: number;
  } | null;
  relay: Relay | null;
  statuses: Record<string, DestinationStatus>;
  activationIds: Map<string, string>;
  destinationStops: Map<
    string,
    { target: Destination; reason?: string; state: "pending" | "stopped" }
  >;
  youtube: BroadcastCredentials["youtube"] | null;
};
const broadcastSession = (
  state: Exclude<SessionStatus, { state: "active" }>,
  attemptId: string = randomUUID(),
): BroadcastSession => ({
  attemptId,
  status: state,
  native: null,
  relay: null,
  statuses: {},
  activationIds: new Map(),
  destinationStops: new Map(),
  youtube: null,
});

export type BroadcastResources = {
  hostId: string;
  directory: string;
  orm: EffectSQLiteNodeDatabase;
  broadcast: BroadcastRepository;
};

export function createMultistream(
  resources: BroadcastResources,
  obs: ObsController,
  changed: () => void,
  options: MultistreamOptions = {},
) {
  return Effect.gen(function* () {
    const vault = options.vault ?? systemBroadcastVault(resources.hostId);
    const engine = obsBridge(obs);
    const bridge = options.bridge?.(engine) ?? engine;
    const serialize = serialWorkflow();
    const execute = commandExecutor(resources.orm, {
      owner: "broadcast",
      schedule: serialize,
    });
    let session = broadcastSession(
      resources.broadcast.state.recovery
        ? {
            state: "failed",
            message:
              "The previous broadcast was interrupted. End the session to release its outputs.",
          }
        : { state: "idle" },
    );
    let closed = false;
    const setSession = (next: SessionStatus) => {
      session.status = next;
      changed();
    };
    const heartbeat = (current: NonNullable<BroadcastSession["native"]>) =>
      Effect.gen(function* () {
        const request = ++current.healthRequest;
        const ownsObservation = () =>
          session.native === current && current.healthRequest === request;
        const setup = yield* external(() =>
          bridge.heartbeat(current.owner),
        ).pipe(
          Effect.tapError(() =>
            Effect.sync(() => {
              if (ownsObservation()) current.health.unavailable();
            }),
          ),
        );
        // Startup and lease renewal read concurrently. A pre-start observation
        // must never replace the feed acknowledgement that completed afterward.
        if (ownsObservation()) current.health.observe(setup);
        return setup;
      });
    // Keep the relay owned if shutdown fails: subsequent explicit cleanup retries
    // the same process before restoration or another attempt can proceed.
    const closeRelay = () =>
      external(async () => {
        const current = session;
        const relay = current.relay;
        if (!relay) return;
        await relay.close();
        current.relay = null;
      });
    const idle = () => {
      if (
        session.relay ||
        obs.state.streaming ||
        resources.broadcast.state.recovery ||
        ["starting", "active", "stopping"].includes(session.status.state)
      )
        throw new RequestError(
          "End the broadcast before changing destinations",
          409,
        );
    };
    const revision = (actual: number, expected: number) => {
      if (actual !== expected)
        throw new RequestError(
          "Broadcast settings changed. Refresh before saving.",
          409,
        );
    };
    const setRecovery = (value: boolean) =>
      resources.broadcast.transaction((draft) =>
        Effect.sync(() => {
          draft.recovery = value;
        }),
      );
    // A durable, bounded cleanup intent survives crashes between keychain and SQLite writes.
    // Drain before accepting another credential mutation so failed deletion cannot grow history.
    const cleanCredentials = () =>
      Effect.gen(function* () {
        const garbage = resources.broadcast.state.credentialGarbage;
        if (!garbage.length) return;
        for (const id of garbage) yield* external(() => vault.remove(id));
        yield* resources.broadcast.transaction((draft) =>
          Effect.sync(() => {
            draft.credentialGarbage = [];
          }),
        );
      });
    const readKey = (destination: ManualDestination) =>
      external(async () => {
        const key = destination.credentialId
          ? await vault.read(destination.credentialId)
          : null;
        if (!key)
          throw new RequestError(`Add a stream key for ${destination.name}`);
        try {
          return Schema.decodeUnknownSync(StreamKeySchema)(key);
        } catch {
          throw new RequestError(
            `Replace the invalid stream key for ${destination.name}`,
          );
        }
      });
    const accountSnapshot = () => options.accounts?.snapshot() ?? [];
    const checkDestination = (destination: Destination) => {
      const problem = destinationReadiness(destination, accountSnapshot());
      if (problem)
        throw new RequestError(
          `${destination.name}: ${problem} before going live.`,
        );
    };
    const prepare = (destination: Destination) =>
      Effect.gen(function* () {
        checkDestination(destination);
        if (destination.kind === "manual")
          return {
            server: destination.server,
            key: yield* readKey(destination),
          };
        const resolve = options.accounts?.prepareBroadcast;
        if (!resolve)
          return yield* Effect.fail(
            new RequestError(
              "Account broadcasting is unavailable. Restart the host.",
            ),
          );
        const result = yield* external((signal) =>
          resolve(destination, signal),
        );
        checkDestination(destination);
        if (destination.provider === "youtube") {
          if (
            !result.youtube ||
            result.youtube.accountId !== destination.accountId
          )
            return yield* Effect.fail(
              new RequestError(
                "YouTube did not return this account's broadcast identity.",
              ),
            );
          session.youtube = result.youtube;
        }
        return result;
      });
    // Account slots are available independently of custom routes. A new identity
    // always requires explicit selection; reconnecting the same identity preserves edits.
    const syncAccounts = () =>
      Effect.gen(function* () {
        if (session.status.state !== "idle" || obs.state.streaming) return;
        const additions = accountSnapshot().filter(
          (account) =>
            account.status === "connected" &&
            account.accountId &&
            !resources.broadcast.state.config.destinations.some(
              (item) =>
                item.kind === "account" &&
                item.provider === account.provider &&
                item.accountId === account.accountId,
            ),
        );
        if (!additions.length) return;
        yield* resources.broadcast.transaction((draft) =>
          Effect.sync(() => {
            for (const account of additions) {
              const previous = draft.config.destinations.find(
                (item) =>
                  item.kind === "account" && item.provider === account.provider,
              );
              const next: AccountDestination = {
                kind: "account",
                id: previous?.id ?? randomUUID(),
                provider: account.provider,
                name: destinationPresets[account.provider].name,
                accountId: account.accountId!,
                feed: "program",
                enabled: false,
                youtube: null,
              };
              if (previous) {
                draft.config = {
                  ...draft.config,
                  destinations: draft.config.destinations.map((item) =>
                    item.id === previous.id ? next : item,
                  ),
                };
              } else draft.config.destinations.push(next);
            }
            draft.config = {
              ...draft.config,
              revision: draft.config.revision + 1,
            };
          }),
        );
        for (const destination of resources.broadcast.state.config.destinations)
          if (
            additions.some(
              (account) => account.provider === destination.provider,
            )
          )
            delete session.statuses[destination.id];
        changed();
      });
    const readRecovery = external(async () => {
      const raw = await vault.read("obs-recovery");
      if (!raw)
        throw new RequestError(
          "Broadcast recovery data is missing. Check the system credential store before trying again.",
        );
      try {
        return Schema.decodeUnknownSync(Recovery)(JSON.parse(raw));
      } catch {
        throw new RequestError(
          "Broadcast recovery data is invalid. Check the system credential store before trying again.",
        );
      }
    });
    const readOutput = (owner: ObsController) =>
      external(() => owner.refreshOutput()).pipe(
        Effect.flatMap((output) =>
          output
            ? Effect.succeed(output)
            : Effect.fail(
                new RequestError(
                  "Could not verify the stream. Retry the production engine connection.",
                  503,
                ),
              ),
        ),
      );
    const stopOutput = (owner: ObsController, output: StopObservation) =>
      external((signal) =>
        owner.command(
          {
            type: "stream",
            value: false,
            expectedStream: {
              sessionId: output.sessionId ?? null,
              observationId: output.observationId,
            },
          },
          signal,
        ),
      );
    const stopObserved = (target: ObsController) =>
      Effect.gen(function* () {
        const output = yield* readOutput(target);
        if (output.live) yield* stopOutput(target, output);
      });
    const clearRecovery = Effect.gen(function* () {
      yield* setRecovery(false);
      yield* external(() => vault.remove("obs-recovery")).pipe(
        Effect.catch(() => Effect.void),
      );
    });
    const releaseLease = () =>
      workflow(
        Effect.gen(function* () {
          if (!resources.broadcast.state.recovery) return;
          if (!obs.state.connected)
            return yield* Effect.fail(
              new RequestError(
                "Retry the production engine connection, then end the session to release its outputs.",
              ),
            );
          const connection = obs.state.connectionToken;
          const currentConnection = () =>
            obs.state.connected && obs.state.connectionToken === connection;
          const recovery = yield* readRecovery;
          // A replacement engine cannot own a previous process's lease.
          // Never send it a stale stop, even after an endpoint is reused.
          const identity = yield* external(() => bridge.identity());
          if (!currentConnection())
            return yield* Effect.fail(changedBroadcast());
          if (recovery.instanceId !== identity.instanceId)
            return yield* clearRecovery;
          const released = yield* external(() =>
            bridge.release(recovery.bridgeOwner),
          ).pipe(
            Effect.map(() => true),
            Effect.catch(() => Effect.succeed(false)),
          );
          if (!released) {
            const after = yield* external(() => bridge.identity());
            if (
              after.instanceId !== identity.instanceId ||
              !currentConnection()
            )
              return yield* Effect.fail(changedBroadcast());
            if (after.leased)
              return yield* Effect.fail(
                new RequestError(
                  "The production engine still owns active outputs. Check their status and retry ending the session.",
                  409,
                ),
              );
          }
          // A matching release stops exactly its own primary. If a
          // different stream is now active, require an explicit reviewed stop.
          if (recovery.mode === "twitch" && (yield* readOutput(obs)).live)
            return yield* Effect.fail(
              new RequestError(
                "The production engine is streaming without this session’s primary ownership. Stop the active stream before finishing recovery.",
                409,
              ),
            );
          if (!currentConnection())
            return yield* Effect.fail(changedBroadcast());
          yield* clearRecovery;
        }),
      );
    const endSession = ({
      stopPrimary = false,
    }: { stopPrimary?: boolean } = {}) =>
      workflow(
        Effect.gen(function* () {
          setSession({ state: "stopping" });
          // Closing the relay ends every destination even if the engine is unreachable.
          yield* closeRelay();
          // Native restoration now belongs to the durable recovery record. Drop
          // the transient attempt atomically, retaining only UI acknowledgements.
          session = {
            ...broadcastSession({ state: "stopping" }, session.attemptId),
            statuses: session.statuses,
          };
          // Only explicit shutdown or stopping an observed output authorizes
          // stopping a stream that no longer has this session's lease.
          if (stopPrimary) yield* stopObserved(obs);
          yield* releaseLease();
          // Keep acknowledged local stops visible while provider telemetry catches up.
          // Only destinations owned by this session receive a stop acknowledgement.
          session.statuses = Object.fromEntries(
            Object.keys(session.statuses).map((id) => [id, { state: "idle" }]),
          );
          setSession({ state: "idle" });
        }).pipe(
          Effect.tapError((error) =>
            Effect.sync(() =>
              setSession({ state: "failed", message: error.message }),
            ),
          ),
        ),
      );
    const endCurrent = () =>
      Effect.suspend(() =>
        resources.broadcast.state.recovery ||
        session.native ||
        session.relay ||
        session.status.state === "failed"
          ? endSession()
          : endSession({ stopPrimary: true }),
      );
    const inspect = () => external(() => bridge.inspect());
    const ensureRelay = () =>
      Effect.gen(function* () {
        if (!session.relay) {
          session.relay = (options.createRelay ?? (() => new LocalRelay()))();
          yield* external((signal) =>
            session.relay!.start(resources.directory, signal),
          );
        }
      });
    const connectFeed = (profile: FeedProfile) =>
      Effect.gen(function* () {
        const current = session.native!;
        yield* ensureRelay();
        yield* external(() =>
          bridge.startFeed(
            current.owner,
            profile,
            session.relay!.input(profile.feed),
          ),
        );
        for (let attempt = 0; attempt < 50; attempt++) {
          const setup = yield* heartbeat(current);
          if (
            setup.outputs.some(
              (output) => output.feed === profile.feed && output.active,
            )
          )
            return;
          yield* Effect.sleep("200 millis");
        }
        return yield* Effect.fail(
          new RequestError(
            "The feed did not connect. Check encoder capacity, then try again.",
          ),
        );
      });
    const addRoutes = (target: Destination, access: BroadcastCredentials) =>
      Effect.gen(function* () {
        yield* ensureRelay();
        if (target.feed === "dual" && !access.portrait)
          return yield* Effect.fail(
            new RequestError(
              "YouTube did not return both paired stream keys. Check YouTube Studio setup.",
            ),
          );
        if (target.feed === "vertical")
          yield* external((signal) =>
            session.relay!.startVertical(
              resources.broadcast.state.config.vertical,
              signal,
            ),
          );
        const added: string[] = [];
        yield* Effect.gen(function* () {
          for (const feed of destinationFeeds(target)) {
            const credentials =
              feed === "portrait" && target.feed === "dual"
                ? access.portrait!
                : access;
            const id = routeId(target, feed);
            added.push(id);
            yield* external((signal) =>
              session.relay!.add(
                {
                  id,
                  feed,
                  server: credentials.server,
                  provider:
                    target.kind === "account" ? target.provider : "custom",
                },
                credentials.key,
                signal,
              ),
            );
          }
        }).pipe(
          Effect.onError(() =>
            Effect.gen(function* () {
              let cleanupFailed = false;
              for (const id of added)
                yield* external((signal) =>
                  session.relay!.remove(id, signal),
                ).pipe(
                  Effect.catch(() =>
                    Effect.sync(() => {
                      cleanupFailed = true;
                    }),
                  ),
                );
              if (cleanupFailed)
                session.destinationStops.set(target.id, {
                  target,
                  state: "pending",
                });
              session.statuses[target.id] = cleanupFailed
                ? {
                    state: "failed",
                    message:
                      "Retrying relay cleanup. Output may still be live.",
                  }
                : { state: "idle" };
              changed();
            }),
          ),
        );
        session.statuses[target.id] = { state: "connecting" };
      });
    const stopDestination = (target: Destination, reason?: string) =>
      Effect.gen(function* () {
        const intent = {
          target,
          reason,
          state: session.destinationStops.get(target.id)?.state ?? "pending",
        } as const;
        session.destinationStops.set(target.id, intent);
        yield* Effect.gen(function* () {
          if (intent.state === "stopped") return;
          if (session.native?.id === target.id) {
            if (session.native.primary !== "detached") {
              // Native detachment consumes this lease's primary authority.
              // Retries never acquire or stop a replacement stream.
              session.native.primary = "unknown";
              yield* external(() => bridge.stopPrimary(session.native!.owner));
              session.native.primary = "detached";
            }
          } else if (session.relay) {
            for (const feed of destinationFeeds(target))
              yield* external((signal) =>
                session.relay!.remove(routeId(target, feed), signal),
              );
          }
        }).pipe(
          Effect.tapError((error) =>
            Effect.sync(() => {
              session.statuses[target.id] = {
                state: "failed",
                message: `Retrying the stop request. Output may still be live. ${error.message}`,
              };
              changed();
            }),
          ),
        );
        session.destinationStops.set(target.id, {
          ...intent,
          state: "stopped",
        });
        session.statuses[target.id] = intent.reason
          ? {
              state: "failed",
              message: `${intent.reason}. Turn this destination off, resolve the setup issue, then enable it again.`,
            }
          : { state: "idle" };
        changed();
      });
    const neededFeeds = () => {
      const needed = new Set<BroadcastFeed>();
      for (const d of resources.broadcast.state.config.destinations) {
        if (
          d.id === session.native?.id ||
          !session.statuses[d.id] ||
          session.statuses[d.id].state === "idle" ||
          session.destinationStops.get(d.id)?.state === "stopped"
        )
          continue;
        for (const feed of destinationFeeds(d))
          needed.add(feed === "vertical" ? "program" : feed);
      }
      return needed;
    };
    const releaseUnusedFeeds = () =>
      Effect.gen(function* () {
        if (!session.native) return;
        const needed = neededFeeds();
        for (const profile of session.native.profiles)
          if (!needed.has(profile.feed))
            yield* external(() =>
              bridge.stopFeed(session.native!.owner, profile.feed),
            );
        session.native.profiles = session.native.profiles.filter((profile) =>
          needed.has(profile.feed),
        );
      });
    const start = (review?: Extract<Command, { action: "start" }>["review"]) =>
      workflow(
        Effect.gen(function* () {
          if (closed)
            return yield* Effect.fail(
              new RequestError("The broadcast controller is closed"),
            );
          if (session.status.state === "active" && !review) return;
          idle();
          if (!obs.state.connected)
            return yield* Effect.fail(
              new RequestError(
                "The production engine must be ready before going live.",
              ),
            );
          yield* syncAccounts();
          const { config } = resources.broadcast.state;
          const destinations = config.destinations.filter((d) => d.enabled);
          // Account synchronization may have replaced a destination. Resolve
          // routes under the same lock as configuration writes.
          const connection = obs.state.connectionToken;
          const stillConnected = () =>
            obs.state.connected && connection === obs.state.connectionToken;
          if (
            review &&
            (review.attemptId !== session.attemptId ||
              review.revision !== config.revision)
          )
            return yield* Effect.fail(changedBroadcast());
          if (!destinations.length)
            return yield* Effect.fail(
              new RequestError("Enable at least one broadcast destination"),
            );
          // A new attempt invalidates older reviews even if setup fails or
          // the output starts and stops without sending an event.
          session = broadcastSession({ state: "starting" });
          changed();
          yield* workflow(
            Effect.gen(function* () {
              const setup = yield* inspect();
              const plan = planBroadcast(destinations, setup, config);
              const { instanceId, leased } = yield* external(() =>
                bridge.identity(),
              );
              if (leased)
                return yield* Effect.fail(
                  new RequestError(
                    "The production engine is ending a previous broadcast. Check its status before starting another.",
                    409,
                  ),
                );
              for (const d of destinations) checkDestination(d);
              if (
                (yield* external(() => obs.client.call("GetStreamStatus")))
                  .outputActive
              )
                return yield* Effect.fail(
                  new RequestError(
                    "End the current stream before starting a new broadcast",
                    409,
                  ),
                );
              if (!stillConnected())
                return yield* Effect.fail(changedBroadcast());
              const credentials = new Map<string, BroadcastCredentials>();
              const ordered = [...destinations].sort(
                (a, b) =>
                  Number(
                    a.kind === "account" &&
                      a.provider === "youtube" &&
                      !a.youtube?.studio,
                  ) -
                  Number(
                    b.kind === "account" &&
                      b.provider === "youtube" &&
                      !b.youtube?.studio,
                  ),
              );
              for (const d of ordered) credentials.set(d.id, yield* prepare(d));
              if (plan.profiles.length) yield* ensureRelay();
              if (!stillConnected())
                return yield* Effect.fail(changedBroadcast());
              const bridgeOwner = randomUUID();
              const recovery: typeof Recovery.Type = {
                instanceId,
                bridgeOwner,
                mode: plan.mode,
              };
              yield* external(() =>
                vault.write("obs-recovery", JSON.stringify(recovery)),
              );
              yield* setRecovery(true);
              if (!stillConnected())
                return yield* Effect.fail(changedBroadcast());
              for (const d of destinations) checkDestination(d);
              const current: NonNullable<BroadcastSession["native"]> = {
                id: plan.primary?.id ?? null,
                instanceId,
                owner: bridgeOwner,
                dual: plan.primary?.feed === "dual",
                primary: plan.primary ? "owned" : "detached",
                profiles: plan.profiles,
                health: new BridgeHealth(),
                healthRequest: 0,
              };
              if (!stillConnected())
                return yield* Effect.fail(changedBroadcast());
              session.native = current;
              yield* external(() =>
                bridge.arm(
                  current.owner,
                  config.vertical,
                  plan.primary
                    ? {
                        key: credentials.get(plan.primary.id)!.key,
                        dual: current.dual,
                      }
                    : undefined,
                ),
              );
              if (!stillConnected())
                return yield* Effect.fail(changedBroadcast());
              if (plan.primary) {
                yield* external(() => bridge.startPrimary(current.owner));
                if (!stillConnected())
                  return yield* Effect.fail(changedBroadcast());
              }
              const state = yield* heartbeat(current);
              if (
                plan.primary &&
                (!state.tracks.some((t) => t.width > t.height) ||
                  (current.dual &&
                    !state.tracks.some((t) => t.height > t.width)))
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Twitch did not start all requested formats. Check eligibility for paired landscape and portrait output.",
                  ),
                );
              for (const profile of plan.profiles) yield* connectFeed(profile);
              for (const d of destinations) {
                checkDestination(d);
                session.activationIds.set(d.id, randomUUID());
                if (d.id === plan.primary?.id) {
                  const health = current.health.read();
                  session.statuses[d.id] =
                    health.state === "ready"
                      ? health.primary
                      : { state: "connecting" };
                } else yield* addRoutes(d, credentials.get(d.id)!);
              }
              setSession({
                state: "active",
                monotonicStarted: performance.now(),
              });
            }),
          ).pipe(
            Effect.onError(() =>
              endSession().pipe(Effect.catch(() => Effect.void)),
            ),
          );
        }),
      );
    const destination = ({
      destinationId: id,
      active,
      review,
    }: Extract<Command, { action: "destination" }>) =>
      workflow(
        Effect.gen(function* () {
          if (
            session.status.state !== "active" ||
            session.attemptId !== review.attemptId ||
            (session.activationIds.get(id) ?? null) !== review.activationId ||
            resources.broadcast.state.config.revision !== review.revision
          )
            return yield* Effect.fail(changedBroadcast());
          const target = resources.broadcast.state.config.destinations.find(
            (d) => d.id === id,
          );
          if (!target)
            return yield* Effect.fail(
              new RequestError("Destination not found", 404),
            );
          if (active && session.destinationStops.get(id)?.state === "pending")
            return yield* Effect.fail(
              new RequestError(
                "Wait for this destination's stop acknowledgement before restarting it.",
                409,
              ),
            );
          if (session.native?.id === id) {
            if (active) {
              if (session.native.primary === "owned") return;
              return yield* Effect.fail(
                new RequestError(
                  "End the session before starting Twitch again.",
                  409,
                ),
              );
            }
            yield* stopDestination(target);
            return;
          }
          if (active) {
            if (session.statuses[id] && session.statuses[id].state !== "idle")
              return;
            checkDestination(target);
            session.destinationStops.delete(id);
            const selected =
              resources.broadcast.state.config.destinations.filter(
                (d) =>
                  d.id === id ||
                  (session.statuses[d.id] &&
                    session.statuses[d.id].state !== "idle" &&
                    session.destinationStops.get(d.id)?.state !== "stopped"),
              );
            const setup = yield* inspect();
            const plan = planBroadcast(
              selected,
              setup,
              resources.broadcast.state.config,
              { primaryId: session.native?.id ?? null },
            );
            yield* Effect.gen(function* () {
              const access = yield* prepare(target);
              if (session.native) {
                for (const profile of plan.profiles) {
                  if (
                    !session.native.profiles.some(
                      (p) => p.feed === profile.feed,
                    )
                  )
                    session.native.profiles = [
                      ...session.native.profiles,
                      profile,
                    ];
                  yield* connectFeed(profile);
                }
                session.native.profiles = plan.profiles;
              }
              checkDestination(target);
              yield* addRoutes(target, access);
            }).pipe(
              Effect.onError(() =>
                releaseUnusedFeeds().pipe(Effect.catch(() => Effect.void)),
              ),
              // Retain the last activation through stop or startup failure.
              // A provider may already have created an event before failing.
              Effect.ensuring(
                Effect.sync(() => {
                  session.activationIds.set(id, randomUUID());
                  changed();
                }),
              ),
            );
          } else {
            yield* stopDestination(target);
            yield* releaseUnusedFeeds();
          }
        }),
      );
    const save = (input: ApiInput<"/api/multistream/save">) =>
      serialize(
        workflow(
          Effect.gen(function* () {
            idle();
            yield* cleanCredentials();
            const streamKey =
              input.destination.kind === "manual"
                ? input.destination.streamKey
                : undefined;
            const settings = input.destination;
            if (
              settings.feed === "dual" &&
              settings.provider !== "twitch" &&
              settings.provider !== "youtube"
            )
              return yield* Effect.fail(
                new RequestError(
                  "Paired landscape/portrait delivery is only supported for Twitch and YouTube.",
                ),
              );
            if (
              settings.feed === "dual" &&
              settings.provider === "youtube" &&
              (settings.kind !== "account" || !settings.youtube?.studio)
            )
              return yield* Effect.fail(
                new RequestError(
                  "Connect YouTube and select the broadcast and portrait stream paired in YouTube Studio.",
                ),
              );
            if (settings.kind === "account") {
              const account = accountSnapshot().find(
                (item) =>
                  item.provider === settings.provider &&
                  item.accountId === settings.accountId &&
                  item.status === "connected",
              );
              if (!account)
                return yield* Effect.fail(
                  new RequestError(
                    "Connect this account before saving its destination.",
                  ),
                );
            }
            const previous = resources.broadcast.state.config.destinations.find(
              (item) => item.id === settings.id,
            );
            const credentialId = streamKey
              ? randomUUID()
              : previous?.kind === "manual"
                ? previous.credentialId
                : null;
            if (streamKey)
              yield* resources.broadcast.transaction((draft) =>
                Effect.sync(() => {
                  revision(draft.config.revision, input.revision);
                  draft.credentialGarbage = [credentialId!];
                }),
              );
            yield* Effect.gen(function* () {
              if (streamKey)
                yield* external(() => vault.write(credentialId!, streamKey));
              yield* resources.broadcast.transaction((draft) =>
                Effect.gen(function* () {
                  revision(draft.config.revision, input.revision);
                  if (
                    settings.kind === "account" &&
                    draft.config.destinations.some(
                      (item) =>
                        item.id !== settings.id &&
                        item.kind === "account" &&
                        item.provider === settings.provider,
                    )
                  )
                    return yield* Effect.fail(
                      new RequestError(
                        "Edit the existing destination for this connected platform.",
                      ),
                    );
                  if (
                    !previous &&
                    draft.config.destinations.length >= maxSavedDestinations
                  )
                    return yield* Effect.fail(
                      new RequestError(
                        "Remove a custom destination before adding another.",
                      ),
                    );
                  if (
                    settings.kind === "manual" &&
                    previous?.kind !== "manual" &&
                    draft.config.destinations.filter(
                      (item) => item.kind === "manual",
                    ).length >= maxCustomDestinations
                  )
                    return yield* Effect.fail(
                      new RequestError(
                        "You can save up to eight custom destinations",
                      ),
                    );
                  const next: Destination =
                    settings.kind === "account"
                      ? { ...settings, name: settings.name.trim() }
                      : {
                          kind: "manual",
                          id: settings.id,
                          name: settings.name.trim(),
                          provider: settings.provider,
                          server: settings.server,
                          feed: settings.feed,
                          enabled: settings.enabled,
                          credentialId,
                        };
                  if (!next.name)
                    return yield* Effect.fail(
                      new RequestError("Enter a destination name"),
                    );
                  draft.config = {
                    ...draft.config,
                    revision: draft.config.revision + 1,
                    destinations: previous
                      ? draft.config.destinations.map((item) =>
                          item.id === next.id ? next : item,
                        )
                      : [...draft.config.destinations, next],
                  };
                  draft.credentialGarbage =
                    (streamKey || settings.kind === "account") &&
                    previous?.kind === "manual" &&
                    previous.credentialId
                      ? [previous.credentialId]
                      : [];
                }),
              );
            }).pipe(
              Effect.uninterruptible,
              Effect.onError(() =>
                cleanCredentials().pipe(Effect.catch(() => Effect.void)),
              ),
            );
            yield* cleanCredentials().pipe(Effect.catch(() => Effect.void));
            delete session.statuses[settings.id];
            changed();
            return { ok: true as const };
          }),
        ),
      );
    const remove = (input: ApiInput<"/api/multistream/remove">) =>
      serialize(
        workflow(
          Effect.gen(function* () {
            idle();
            yield* cleanCredentials();
            const previous = resources.broadcast.state.config.destinations.find(
              (item) => item.id === input.id,
            );
            yield* resources.broadcast.transaction((draft) =>
              Effect.sync(() => {
                revision(draft.config.revision, input.revision);
                draft.config = {
                  ...draft.config,
                  revision: draft.config.revision + 1,
                  destinations:
                    previous?.kind === "account"
                      ? draft.config.destinations.map((item) =>
                          item.id === input.id
                            ? { ...item, enabled: false }
                            : item,
                        )
                      : draft.config.destinations.filter(
                          (item) => item.id !== input.id,
                        ),
                };
                draft.credentialGarbage =
                  previous?.kind === "manual" && previous.credentialId
                    ? [previous.credentialId]
                    : [];
              }),
            );
            yield* cleanCredentials().pipe(Effect.catch(() => Effect.void));
            delete session.statuses[input.id];
            changed();
            return { ok: true as const };
          }),
        ),
      );
    const command = (input: Command) =>
      execute(
        input,
        (input) =>
          Effect.gen(function* () {
            switch (input.action) {
              case "start":
                yield* start(input.review);
                break;
              case "stop": {
                const { review } = input;
                if (!review) {
                  yield* endCurrent();
                  break;
                }
                if (
                  session.attemptId !== review.attemptId ||
                  session.status.state !== review.state
                )
                  return yield* Effect.fail(changedBroadcast());
                // Independent feeds never control the primary stream.
                if (session.native?.id === null) {
                  yield* endSession();
                  break;
                }
                // Release can stop a native primary. Check it before teardown,
                // without joining the ongoing scene and audio inventory loop.
                const output = yield* external(() => obs.refreshOutput());
                if (!output || !matchesOutput(review.output, output))
                  return yield* Effect.fail(changedBroadcast());
                yield* endSession();
                break;
              }
              case "destination":
                yield* destination(input);
                break;
              default:
                unreachable(input);
            }
            return { ok: true as const };
          }),
        Schema.decodeUnknownSync(Schema.Struct({ ok: Schema.Literal(true) })),
      ).pipe(Effect.map(({ result }) => result));
    // The lease must stay alive during serialized provider setup and credential prompts.
    // Send one heartbeat at a time. A disconnected engine still expires the native lease.
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          yield* Effect.sleep("1 second");
          const current = session.native;
          if (!current) return;
          yield* heartbeat(current).pipe(Effect.catch(() => Effect.void));
          if (session.native === current) {
            changed();
          }
        }),
      ).pipe(superviseConsumer("Native broadcast lease heartbeat")),
    );
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          yield* Effect.sleep("1 second");
          yield* serialize(
            Effect.gen(function* () {
              yield* syncAccounts();
              if (session.status.state !== "active") return;
              for (const intent of session.destinationStops.values())
                if (intent.state === "pending")
                  yield* stopDestination(intent.target, intent.reason).pipe(
                    Effect.catch(() => Effect.void),
                  );
              // Authorization governs each destination independently of engine telemetry.
              for (const target of resources.broadcast.state.config
                .destinations) {
                const status = session.statuses[target.id];
                if (
                  !status ||
                  status.state === "idle" ||
                  session.destinationStops.has(target.id)
                )
                  continue;
                const problem = destinationReadiness(target, accountSnapshot());
                if (problem)
                  yield* stopDestination(target, problem).pipe(
                    Effect.catch(() => Effect.void),
                  );
              }
              yield* releaseUnusedFeeds().pipe(Effect.catch(() => Effect.void));
              if (session.native) {
                const health = session.native.health.read();
                if (health.state === "unknown") {
                  for (const [id, status] of Object.entries(session.statuses))
                    if (status.state !== "idle" && status.state !== "failed")
                      session.statuses[id] = {
                        state: "reconnecting",
                        message: "Delivery status is temporarily unavailable.",
                      };
                  changed();
                  return;
                }
                const state = health.state === "ready" ? health.setup : null;
                const missingPrimary =
                  session.native.primary === "owned" &&
                  session.native.id &&
                  (state?.primary.state === "idle" ||
                    (state?.primary.state === "sending" &&
                      (!state.tracks.some((t) => t.width > t.height) ||
                        (session.native.dual &&
                          !state.tracks.some((t) => t.height > t.width)))));
                const needed = neededFeeds();
                const missingFeed = session.native.profiles.some(
                  (p) =>
                    needed.has(p.feed) &&
                    !state?.outputs.some(
                      (output) => output.feed === p.feed && output.active,
                    ),
                );
                if (!state || missingPrimary || missingFeed) {
                  yield* endSession();
                  setSession({
                    state: "failed",
                    message:
                      "A broadcast output stopped or the production engine disconnected. Check broadcast setup before restarting.",
                  });
                  return;
                }
                if (
                  session.native.primary === "owned" &&
                  session.native.id &&
                  !session.destinationStops.has(session.native.id) &&
                  health.state === "ready"
                )
                  session.statuses[session.native.id] = health.primary;
              }
              if (session.relay && !session.relay.alive) {
                yield* endSession();
                setSession({
                  state: "failed",
                  message:
                    "The local media relay stopped. Check broadcast setup before starting again.",
                });
                return;
              }
              changed();
            }),
          ).pipe(Effect.catch(() => Effect.void));
          if (session.status.state !== "active" || !session.relay) return;
          const currentRelay = session.relay;
          const currentSession = session;
          const reads = Object.entries(session.statuses).flatMap(
            ([id, status]) => {
              const target = resources.broadcast.state.config.destinations.find(
                (d) => d.id === id,
              );
              return status.state === "idle" ||
                id === session.native?.id ||
                session.destinationStops.has(id) ||
                !target
                ? []
                : [{ id, status, target }];
            },
          );
          // Observations never hold the lifecycle semaphore. A late read must not
          // overwrite a stop, a restarted route, or a replacement session.
          const results = yield* Effect.forEach(
            reads,
            (entry) =>
              Effect.gen(function* () {
                const states = yield* Effect.forEach(
                  destinationFeeds(entry.target),
                  (feed) =>
                    external((signal) =>
                      currentRelay.status(routeId(entry.target, feed), signal),
                    ).pipe(
                      Effect.catch(() =>
                        Effect.succeed<DestinationStatus>({
                          state: "connecting",
                        }),
                      ),
                    ),
                );
                const failure = states.find(
                  (s) => s.state === "failed" || s.state === "reconnecting",
                );
                const status: DestinationStatus =
                  failure ??
                  (states.every((s) => s.state === "sending")
                    ? {
                        state: "sending",
                        bytesSent: states.reduce(
                          (total, s) =>
                            total + (s.state === "sending" ? s.bytesSent : 0),
                          0,
                        ),
                      }
                    : { state: "connecting" });
                return { ...entry, next: status };
              }),
            { concurrency: 4 },
          );
          yield* serialize(
            Effect.sync(() => {
              if (
                session !== currentSession ||
                session.status.state !== "active" ||
                session.relay !== currentRelay
              )
                return;
              for (const result of results)
                if (
                  session.statuses[result.id] === result.status &&
                  !session.destinationStops.has(result.id)
                )
                  session.statuses[result.id] = result.next;
              changed();
            }),
          );
        }),
      ).pipe(superviseConsumer("Broadcast health observations")),
    );
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        closed = true;
        yield* closeRelay();
      }).pipe(Effect.orDie),
    );
    return {
      processLost: false,
      get youtube() {
        return session.youtube;
      },
      get recovery() {
        return resources.broadcast.state.recovery;
      },
      snapshot: (): MultistreamState => {
        const health = session.native?.health.read();
        return {
          config: resources.broadcast.state.config,
          attemptId: session.attemptId,
          activationIds: Object.fromEntries(session.activationIds),
          session:
            session.status.state === "idle" &&
            obs.state.connected &&
            obs.state.streaming
              ? { state: "observed" }
              : session.status.state === "active"
                ? {
                    state: "active",
                    durationMs: Math.max(
                      0,
                      performance.now() - session.status.monotonicStarted,
                    ),
                  }
                : session.status,
          destinations: { ...session.statuses },
          nativeDestinationId: session.native?.id ?? null,
          feeds: health?.state === "ready" ? health.setup.outputs : [],
        };
      },
      streaming: (active: boolean) =>
        serialize(active ? start() : endCurrent()),
      attach: (address: string, password: string) =>
        serialize(
          Effect.gen(function* () {
            const previous = obs.connectionSettings();
            // During adoption Live may still be starting the engine. A missing
            // endpoint can never discard an existing show or its credentials.
            if (!address) {
              if (previous.address)
                return yield* Effect.fail(
                  new RequestError(
                    "The production engine is still starting.",
                    409,
                  ),
                );
              return;
            }
            const sameEndpoint =
              previous.address === address && previous.password === password;
            if (obs.state.connected && previous.address !== address)
              return yield* Effect.fail(
                new RequestError(
                  "The production engine is still connected. Check its status before retrying.",
                  409,
                ),
              );
            if (!obs.state.connected || !sameEndpoint)
              yield* external(() => obs.connect(address, password));
            if (previous.address && !sameEndpoint) {
              session.attemptId = randomUUID();
              changed();
            }
            // A process can reuse the same port. Compare the UUID of the
            // lease owner even if an earlier connection attempt failed.
            if (session.native) {
              const identity = yield* external(() => bridge.identity());
              if (identity.instanceId !== session.native.instanceId) {
                yield* endSession();
                setSession({
                  state: "failed",
                  message:
                    "The production engine restarted. Check delivery before starting a new broadcast.",
                });
              }
            }
          }),
        ),
      stop: (request: BroadcastStop) =>
        serialize(
          Effect.gen(function* () {
            const address = obs.connectionSettings().address;
            const connection = obs.state.connectionToken;
            if (request.intent !== "release" && address) {
              yield* external(() => obs.refresh());
              if (!obs.state.connected || obs.state.error)
                return yield* Effect.fail(
                  new RequestError(
                    "Could not verify the production engine. Retry the connection before shutting down.",
                    409,
                  ),
                );
              const { busy, leased, activity } = yield* external(() =>
                bridge.identity(),
              );
              if (activity === "recording" || obs.state.recording)
                return yield* Effect.fail(
                  new RequestError(
                    "Stop the recording before shutting down.",
                    409,
                  ),
                );
              if (activity === "replay" || obs.state.replayActive)
                return yield* Effect.fail(
                  new RequestError(
                    "Stop the replay buffer before shutting down.",
                    409,
                  ),
                );
              if (busy || activity !== "idle")
                return yield* Effect.fail(
                  new RequestError(
                    "Stop other active outputs before shutting down.",
                    409,
                  ),
                );
              if (request.intent === "maintenance" && leased)
                return yield* Effect.fail(
                  new RequestError(
                    "End broadcasts before shutting down Live.",
                    409,
                  ),
                );
            }
            if (
              request.intent !== "release" &&
              (request.expectedAddress !== address ||
                address !== obs.connectionSettings().address ||
                connection !== obs.state.connectionToken)
            )
              return yield* Effect.fail(
                new RequestError(
                  "The production engine connection changed. Check the stream status and try again.",
                  409,
                ),
              );
            if (request.intent === "maintenance") {
              const reason = broadcastRetirementBlockedReason(
                obs.state,
                Boolean(
                  session.relay ||
                  session.native ||
                  resources.broadcast.state.recovery ||
                  session.status.state !== "idle",
                ),
                Boolean(address),
              );
              if (reason)
                return yield* Effect.fail(new RequestError(reason, 409));
            }
            // Fence starts under the same lock that made the idle decision.
            // A failed shutdown retains the owner for an explicit retry.
            closed = true;
            if (request.intent !== "maintenance")
              yield* endSession({
                stopPrimary: request.intent === "shutdown" && Boolean(address),
              });
          }),
        ),
      handlers: {
        "/api/multistream/setup": inspect,
        "/api/multistream/output": () => external(() => bridge.output()),
        "/api/multistream/configure-output": (
          input: ApiInput<"/api/multistream/configure-output">,
        ) =>
          serialize(
            workflow(
              Effect.gen(function* () {
                idle();
                if (closed || !obs.state.connected)
                  return yield* Effect.fail(
                    new RequestError(
                      "The production engine is unavailable. Retry the connection.",
                      503,
                    ),
                  );
                // The engine checks the output revision and every active output
                // immediately before applying changes. A lost acknowledgement
                // must invalidate any Go live review made under the old settings.
                session.attemptId = randomUUID();
                changed();
                return yield* external(() => bridge.output(input));
              }),
            ),
          ),
        "/api/multistream/layout": (
          input: ApiInput<"/api/multistream/layout">,
        ) =>
          serialize(
            workflow(
              Effect.gen(function* () {
                idle();
                yield* resources.broadcast.transaction((draft) =>
                  Effect.sync(() => {
                    revision(draft.config.revision, input.revision);
                    draft.config = {
                      ...draft.config,
                      revision: draft.config.revision + 1,
                      vertical: input.layout,
                    };
                  }),
                );
                changed();
                return { ok: true as const };
              }),
            ),
          ),
        "/api/multistream/save": save,
        "/api/multistream/remove": remove,
        "/api/multistream/command": command,
      },
    };
  });
}
