import { randomUUID } from "node:crypto";
import {
  validLobbyCode,
  type AutomationCoreOperation,
  type AutomationPlatformOperation,
  type AutomationRun,
  type AutomationRuntimeFields,
  type AutomationStep,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import * as Effect from "effect/Effect";

type Whisper = Extract<
  AutomationPlatformOperation,
  { type: "twitch-whisper-send" }
>;
type Session = Extract<
  AutomationCoreOperation,
  { type: "app-whisper-session" }
>;
type Operation =
  | Session
  | Extract<AutomationCoreOperation, { type: "app-whisper-code" }>;
export type WhisperStep = {
  type: "core";
  operation: Operation;
  output?: string;
};
export function isWhisperStep(step: AutomationStep): step is WhisperStep {
  return (
    step.type === "core" &&
    (step.operation.type === "app-whisper-code" ||
      step.operation.type === "app-whisper-session")
  );
}
type Seat = { userId: string; reservation: string; pending: boolean };
export type WhisperRoom = {
  id: string;
  opened: number;
  closed: boolean;
  seats: Seat[];
  recent: { input: string; at: number }[];
};
type Current = {
  account: string;
  capacity: number;
  reference: string;
  room?: WhisperRoom;
};
type Caller = { run: AutomationRun; sourceId: string };
type Dispatch = (
  operation: Whisper,
  check: Workflow<void>,
) => Workflow<AutomationRuntimeFields | void>;
type Update = <A>(
  appId: string,
  caller: Caller,
  apply: (current: Current) => { room?: WhisperRoom; result: A },
) => Workflow<A>;
export type WhisperOwner = (
  operation: Operation,
  caller: Caller,
  dispatch: Dispatch,
) => Workflow<AutomationRuntimeFields>;
const denied = () =>
  new RequestError(
    "Use this installed app's confirmed lobby controls or a fresh command from the selected Twitch account.",
    403,
  );
const now = () => Date.now();
const isOpen = (room: WhisperRoom | undefined, capacity: number) =>
  !!room && !room.closed && room.seats.length < capacity;
const pending = (room: WhisperRoom | undefined) =>
  room?.seats.filter((s) => s.pending).map((s) => s.userId) ?? [];
const summary = (room: WhisperRoom | undefined, capacity: number) => ({
  open: isOpen(room, capacity),
  reserved: room?.seats.length ?? 0,
  capacity,
  pending: pending(room).join(", "),
});
function viewer(run: AutomationRun, account: string, command: string) {
  const { input } = run,
    proof = input.twitchChatOrigin;
  if (
    !proof ||
    input.type !== "chat" ||
    input.source !== "twitch" ||
    input.event !== "command" ||
    input.fields.command !== command ||
    proof.accountId !== account ||
    input.fields.channel_id !== account ||
    !/^\d{1,64}$/.test(input.userId) ||
    proof.observedAt < now() - 60000
  )
    throw denied();
  return proof;
}
/** One row per app in the settings store. Updates are serialized by its owner.
 * A pending reservation survives process death until an owner resolves it. */
export function whisperOwner(
  update: Update,
  read: (ref: string) => Promise<string | null>,
): WhisperOwner {
  const active = new Set<string>();
  const session = (op: Session, caller: Caller) =>
    update(op.appId, caller, ({ account, capacity, room }) => {
      const { run } = caller;
      const owner = run.ownerControl;
      if (owner) {
        if (
          owner.pluginId !== op.appId ||
          !owner.confirmed ||
          owner.controlId !== op.state
        )
          throw denied();
      } else if (
        op.state === "close" &&
        (run.input.fields.role === "moderator" ||
          run.input.fields.role === "broadcaster")
      ) {
        const proof = viewer(run, account, "!close");
        if (room && room.opened > proof.observedAt) throw denied();
      } else throw denied();
      if (op.state === "open") {
        if (pending(room).length)
          throw new RequestError(
            "Review and resolve pending seats before starting a new lobby.",
            409,
          );
        room = {
          id: randomUUID(),
          opened: now(),
          closed: false,
          seats: [],
          recent: [],
        };
      } else if (op.state === "close" && room) {
        room.closed = true;
      } else if (op.state === "keep" || op.state === "release") {
        const seat = room?.seats.find(
          (s) => s.userId === op.userId && s.pending,
        );
        if (
          !seat ||
          !room ||
          active.has(seat.reservation) ||
          run.input.fields.viewer !== op.userId
        )
          throw new RequestError(
            "Wait for dispatch to finish and choose a pending viewer ID from this lobby.",
            409,
          );
        if (op.state === "keep") seat.pending = false;
        else room.seats = room.seats.filter((s) => s !== seat);
      }
      return { room, result: summary(room, capacity) };
    });
  return (op, caller, dispatch) =>
    workflow(
      Effect.gen(function* () {
        const { run } = caller;
        if (
          run.dryRun ||
          run.parentRunId ||
          run.ancestry?.length ||
          run.developerOperation ||
          run.input.companion ||
          caller.sourceId !== run.automationId
        )
          throw denied();
        if (op.type === "app-whisper-session")
          return yield* session(op, caller);
        const { userId } = run.input;
        const reservation = randomUUID();
        const reserved = yield* update<{
          status: "closed" | "duplicate" | "pending" | "reserved";
          account: string;
          reference: string;
          open: boolean;
          reserved: number;
        }>(op.appId, caller, ({ account, reference, room, capacity }) => {
          const proof = viewer(run, account, "!join");
          if (userId === account || !Number(userId)) throw denied();
          const existing = room?.seats.find((s) => s.userId === userId);
          const result = (
            status: "closed" | "duplicate" | "pending" | "reserved",
          ) => ({
            room,
            result: {
              status,
              account,
              reference,
              open: isOpen(room, capacity),
              reserved: room?.seats.length ?? 0,
            },
          });
          if (!room || room.opened > proof.observedAt) return result("closed");
          if (existing)
            return result(existing.pending ? "pending" : "duplicate");
          if (!isOpen(room, capacity)) return result("closed");
          room.recent = room.recent.filter((e) => e.at > now() - 60000);
          if (
            room.recent.length >= 100 ||
            room.recent.some((e) => e.input === run.input.id)
          )
            throw new RequestError(
              "This join command was used already or the lobby is busy.",
              429,
            );
          room.recent.push({ input: run.input.id, at: now() });
          room.seats.push({ userId, reservation, pending: true });
          return result("reserved");
        });
        if (reserved.status !== "reserved")
          return {
            accepted: false,
            delivery: reserved.status,
            open: reserved.open,
            reserved: reserved.reserved,
          };
        const verify = update<void>(
          op.appId,
          caller,
          ({ account, reference, room }) => {
            viewer(run, account, "!join");
            if (
              !room ||
              room.closed ||
              reference !== reserved.reference ||
              !room.seats.some(
                (s) => s.reservation === reservation && s.pending,
              )
            )
              throw denied();
            return { result: undefined };
          },
        );
        function settle(accepted: boolean) {
          return update(op.appId, caller, ({ room, capacity }) => {
            const seat = room?.seats.find((s) => s.reservation === reservation);
            if (!room || !seat) throw denied();
            if (accepted) seat.pending = false;
            else room.seats = room.seats.filter((s) => s !== seat);
            return {
              room,
              result: {
                open: isOpen(room, capacity),
                reserved: room.seats.length,
                accepted,
                delivery: accepted ? "unconfirmed" : "rejected",
              },
            };
          });
        }
        active.add(reservation);
        return yield* Effect.gen(function* () {
          let permitted = false;
          const attempt = workflow(
            Effect.gen(function* () {
              const text = yield* Effect.tryPromise({
                try: () => read(reserved.reference),
                catch: () => denied(),
              });
              if (!text || !validLobbyCode(text)) throw denied();
              const response = yield* dispatch(
                {
                  type: "twitch-whisper-send",
                  provider: "twitch",
                  accountId: reserved.account,
                  userId,
                  text,
                },
                verify.pipe(
                  Effect.tap(() =>
                    Effect.sync(() => {
                      permitted = true;
                    }),
                  ),
                ),
              );
              if (
                permitted &&
                response?.accepted === true &&
                response.delivery === "unconfirmed"
              )
                return true;
              if (
                response?.accepted === false &&
                response.delivery === "rejected"
              )
                return false;
              throw new OperationError("unknown", "Missing acknowledgement.");
            }),
          );
          const unknown = () =>
            new OperationError(
              "unknown",
              "Whisper outcome unknown. Inspect Twitch and resolve the reserved seat in Apps before retrying.",
            );
          const accepted = yield* attempt.pipe(
            Effect.catch((error) =>
              permitted &&
              (!(error instanceof OperationError) ||
                error.outcome === "unknown")
                ? Effect.fail(unknown())
                : Effect.succeed(false),
            ),
          );
          return yield* settle(accepted).pipe(Effect.mapError(() => unknown()));
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              active.delete(reservation);
            }),
          ),
        );
      }),
    );
}
