import { forkLiveConsumer } from "../activation.ts";
import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Schema from "effect/Schema";
import type {
  AutomationInput,
  TwitchUpcomingAdsStatus,
} from "@stream3/contracts";
import { external, type Workflow } from "@stream3/workflows";
import {
  AutomationInputAdmissionError,
  type AutomationAdmissionFence,
} from "../activity-journal.ts";
import {
  UpcomingCheckpointSchema,
  type UpcomingCheckpoint,
} from "./upcoming-ads-schema.ts";

type Identity = {
  accountId: string | null;
  generation: number;
  connected: boolean;
  authorized: boolean;
};
type Observation = {
  streamId: string;
  nextAdAt: string | null;
  duration: number;
  snoozes: number;
  observedAt: number;
} | null;
const minuteValues = [5, 4, 3, 2, 1] as const;
const warningWindow = 10000;
/** One derived clock/outbox. It never creates provider subscriptions or executes actions. */
export const makeTwitchUpcomingAds = Effect.fn(function* (options: {
  identity: () => Identity;
  demand: (accountId: string) => Workflow<boolean>;
  observe: (freshAfter: number, signal: AbortSignal) => Promise<Observation>;
  read: Workflow<unknown>;
  save: (
    expectedRevision: number,
    checkpoint: UpcomingCheckpoint,
  ) => Workflow<unknown>;
  reconcile: (
    input: AutomationInput,
    observedAt: number,
    deadline: number,
  ) => Workflow<"accepted" | "unseen">;
  accept: (
    inputs: readonly AutomationInput[],
    observedAt: number,
    fence: AutomationAdmissionFence,
  ) => Workflow<unknown>;
  now?: () => number;
  monotonic?: () => number;
  manual?: boolean;
}) {
  const now = options.now ?? Date.now;
  const monotonic = options.monotonic ?? (() => performance.now());
  const saved = yield* options.read;
  let checkpoint: UpcomingCheckpoint = saved
    ? Schema.decodeUnknownSync(UpcomingCheckpointSchema)(saved)
    : { revision: 0, schedule: null, pending: null, lastMissed: null };
  let status: TwitchUpcomingAdsStatus = {
    status: "idle",
    reason: "no-demand",
    pending: !!checkpoint.pending,
    lastMissed: checkpoint.lastMissed,
  };
  let open = true,
    demanded = false,
    armed = false,
    nextPoll = 0,
    lastWall = now(),
    lastMono = monotonic();
  let observationEpoch = 0;
  let controller: AbortController | undefined;
  const lock = Semaphore.makeUnsafe(1);
  const persist = (next: Omit<UpcomingCheckpoint, "revision">) =>
    Effect.gen(function* () {
      const revision = checkpoint.revision;
      const value = { ...next, revision: revision + 1 };
      yield* options.save(revision, value);
      checkpoint = value;
    }).pipe(Effect.uninterruptible);
  const consume = (minute: 1 | 2 | 3 | 4 | 5, reason?: string) =>
    persist({
      ...checkpoint,
      pending: null,
      schedule: checkpoint.schedule
        ? {
            ...checkpoint.schedule,
            consumed: [
              ...new Set([
                ...checkpoint.schedule.consumed,
                minute,
                ...(reason
                  ? minuteValues.filter(
                      (value) =>
                        Date.parse(checkpoint.schedule!.nextAdAt) -
                          value * 60000 +
                          warningWindow <
                        now(),
                    )
                  : []),
              ]),
            ],
          }
        : null,
      lastMissed: reason
        ? { at: now(), minutes: minute, reason }
        : checkpoint.lastMissed,
    });
  const idle = (
    reason: "no-demand" | "disconnected" | "missing-scope" | "offline",
  ) => {
    armed = false;
    status = {
      status: "idle",
      reason,
      pending: !!checkpoint.pending,
      lastMissed: checkpoint.lastMissed,
    };
  };
  const monitoring = () => {
    const schedule = checkpoint.schedule;
    status = {
      status: "monitoring",
      nextAdAt: schedule?.nextAdAt ?? null,
      nextMinute: schedule
        ? (minuteValues.find((value) => !schedule.consumed.includes(value)) ??
          null)
        : null,
      pending: !!checkpoint.pending,
      lastMissed: checkpoint.lastMissed,
    };
  };
  const tick = lock.withPermits(1)(
    Effect.gen(function* () {
      if (!open) return;
      const epoch = observationEpoch;
      const wall = now(),
        mono = monotonic();
      const clockChanged = Math.abs(wall - lastWall - (mono - lastMono)) > 2000;
      if (clockChanged) {
        armed = false;
        nextPoll = 0;
      }
      lastWall = wall;
      lastMono = mono;
      // Receipt reconciliation precedes authorization/time checks. Accepted runs survive both.
      if (checkpoint.pending) {
        const pending = checkpoint.pending;
        if (
          (yield* options.reconcile(
            pending.input,
            pending.observedAt,
            pending.deadline,
          )) === "accepted"
        ) {
          yield* consume(pending.minutes);
          monitoring();
          return;
        }
      }
      if (clockChanged && checkpoint.pending) {
        yield* consume(
          checkpoint.pending.minutes,
          "The system clock changed before timely admission could be confirmed.",
        );
        monitoring();
        return;
      }
      if (checkpoint.pending && now() > checkpoint.pending.deadline) {
        yield* consume(
          checkpoint.pending.minutes,
          "The timely admission window elapsed without an available accepted receipt.",
        );
      }
      const identity = options.identity();
      if (!identity.connected || !identity.accountId) {
        demanded = false;
        idle("disconnected");
        return;
      }
      demanded = yield* options.demand(identity.accountId);
      if (!demanded) {
        idle("no-demand");
        return;
      }
      if (!identity.authorized) {
        idle("missing-scope");
        return;
      }
      const schedule = checkpoint.schedule;
      const next = schedule
        ? minuteValues.find((value) => !schedule.consumed.includes(value))
        : undefined;
      const due =
        next && schedule
          ? Date.parse(schedule.nextAdAt) - next * 60000
          : Infinity;
      if (
        now() < nextPoll &&
        (status.status === "unavailable" ||
          (status.status === "idle" && status.reason === "offline") ||
          (!checkpoint.pending && now() < due))
      ) {
        if (status.status === "monitoring") monitoring();
        return;
      }
      if (status.status === "unavailable" && now() < nextPoll) return;
      controller = new AbortController();
      const selected = controller;
      const freshAfter = checkpoint.pending
        ? checkpoint.pending.deadline - warningWindow
        : armed && now() >= due
          ? due
          : now();
      const observation = yield* external((signal) => {
        const abort = () => selected.abort();
        signal.addEventListener("abort", abort, { once: true });
        return options
          .observe(freshAfter, selected.signal)
          .finally(() => signal.removeEventListener("abort", abort));
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (controller === selected) controller = undefined;
          }),
        ),
      );
      if (!open) return;
      const current = options.identity();
      demanded = yield* options.demand(identity.accountId);
      if (
        epoch !== observationEpoch ||
        !demanded ||
        !current.connected ||
        !current.authorized ||
        current.generation !== identity.generation ||
        current.accountId !== identity.accountId
      ) {
        armed = false;
        nextPoll = 0;
        return;
      }
      nextPoll = now() + 30000;
      if (!observation) {
        idle("offline");
        return;
      }
      if (!observation.nextAdAt) {
        if (checkpoint.pending)
          yield* consume(
            checkpoint.pending.minutes,
            "The scheduled ad was removed.",
          );
        yield* persist({ ...checkpoint, schedule: null });
        armed = true;
        monitoring();
        return;
      }
      const same =
        checkpoint.schedule?.accountId === identity.accountId &&
        checkpoint.schedule.streamId === observation.streamId &&
        checkpoint.schedule.nextAdAt === observation.nextAdAt;
      if (!same) {
        if (checkpoint.pending)
          yield* consume(
            checkpoint.pending.minutes,
            "The channel or ad schedule changed.",
          );
        yield* persist({
          ...checkpoint,
          schedule: {
            accountId: identity.accountId,
            streamId: observation.streamId,
            nextAdAt: observation.nextAdAt,
            consumed: minuteValues.filter(
              (value) =>
                Date.parse(observation.nextAdAt!) - value * 60000 < now(),
            ),
          },
        });
        armed = true;
        monitoring();
        return;
      }
      if (!armed && !checkpoint.pending) {
        yield* persist({
          ...checkpoint,
          schedule: {
            ...checkpoint.schedule!,
            consumed: [
              ...new Set([
                ...checkpoint.schedule!.consumed,
                ...minuteValues.filter(
                  (value) =>
                    Date.parse(observation.nextAdAt!) - value * 60000 < now(),
                ),
              ]),
            ],
          },
        });
        armed = true;
        monitoring();
        return;
      }
      const minute =
        checkpoint.pending?.minutes ??
        minuteValues.find(
          (value) => !checkpoint.schedule!.consumed.includes(value),
        );
      if (!minute) {
        monitoring();
        return;
      }
      const deadline =
        Date.parse(observation.nextAdAt) - minute * 60000 + warningWindow;
      if (now() < deadline - warningWindow) {
        monitoring();
        return;
      }
      if (
        now() > deadline ||
        observation.observedAt < deadline - warningWindow
      ) {
        yield* consume(
          minute,
          "Fresh channel and schedule information was unavailable within ten seconds.",
        );
        monitoring();
        return;
      }
      if (!checkpoint.pending) {
        const observedAt = now();
        const id =
          "twitch-upcoming:" +
          createHash("sha256")
            .update(
              JSON.stringify([
                identity.accountId,
                observation.streamId,
                observation.nextAdAt,
                minute,
              ]),
            )
            .digest("hex");
        const input: AutomationInput = {
          id,
          type: "event",
          source: "twitch",
          event: "stream3.twitch.ad.upcoming",
          userId: "",
          fields: {
            account_id: identity.accountId,
            broadcaster_user_id: identity.accountId,
            minutes: minute,
            duration_seconds: observation.duration,
            next_ad_at: observation.nextAdAt,
            snooze_count: observation.snoozes,
            observed_at: new Date(observedAt).toISOString(),
            basis: "schedule",
          },
        };
        yield* persist({
          ...checkpoint,
          pending: {
            input,
            observedAt,
            deadline,
            accountId: identity.accountId,
            streamId: observation.streamId,
            nextAdAt: observation.nextAdAt,
            minutes: minute,
          },
        });
      }
      const pending = checkpoint.pending!;
      const accepted = yield* Effect.result(
        options.accept([pending.input], pending.observedAt, {
          deadline: pending.deadline,
          isCurrent: () => {
            const latest = options.identity();
            return (
              open &&
              epoch === observationEpoch &&
              demanded &&
              latest.connected &&
              latest.authorized &&
              latest.generation === identity.generation &&
              latest.accountId === identity.accountId
            );
          },
        }),
      );
      if (accepted._tag === "Success") yield* consume(minute);
      else if (
        accepted.failure instanceof AutomationInputAdmissionError &&
        (accepted.failure.reason === "expired" ||
          accepted.failure.reason === "superseded")
      )
        yield* consume(minute, accepted.failure.message);
      else return yield* Effect.fail(accepted.failure);
      monitoring();
    }).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          nextPoll = now() + 5000;
          status = {
            status: "unavailable",
            message: error.message.slice(0, 2000),
            pending: !!checkpoint.pending,
            lastMissed: checkpoint.lastMissed,
          };
        }),
      ),
    ),
  );
  if (!options.manual)
    yield* Effect.forever(
      tick.pipe(Effect.andThen(Effect.sleep("1 second"))),
    ).pipe(forkLiveConsumer("Twitch ad schedule"));
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      open = false;
      demanded = false;
      controller?.abort();
    }),
  );
  return {
    invalidateDemand: () => {
      observationEpoch++;
      demanded = false;
      armed = false;
      nextPoll = 0;
      controller?.abort();
    },
    snapshot: () => status,
    tick,
    scheduleChanged: () => {
      observationEpoch++;
      armed = false;
      nextPoll = 0;
      controller?.abort();
    },
  };
});
