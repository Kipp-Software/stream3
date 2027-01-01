import { randomUUID } from "node:crypto";
import {
  isTwitchPyramidEvent,
  type TwitchChatMessageOriginFields,
  type TwitchPyramidConfigure,
  type TwitchPyramidRow,
  type TwitchPyramidState,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
import type { EventDemand } from "../automation/event-demand.ts";

export class TwitchPyramidError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export interface TwitchPyramidHooks {
  read(
    accountId: string,
    current: () => boolean,
  ): Promise<TwitchPyramidState | undefined>;
  configure(
    input: TwitchPyramidConfigure,
    current: () => boolean,
  ): Promise<TwitchPyramidState>;
  emotes: {
    retain(channelId: string): (() => void) | undefined;
    resolve(origin: TwitchChatMessageOriginFields): TwitchPyramidRow;
  };
}
export type TwitchPyramidCapture = {
  readonly incarnation: string;
  readonly settingsRevision: number;
  readonly isCurrent: () => boolean;
  readonly resolve: (origin: TwitchChatMessageOriginFields) => TwitchPyramidRow;
  readonly blocked: (message: string) => void;
};

/** Owns published-demand activation and catalog leases; SQL remains the sole attempt/counter owner. */
export function makeTwitchPyramidIntake(options: {
  accountId: string;
  initial?: TwitchPyramidState;
  hooks: TwitchPyramidHooks;
  demand: EventDemand;
  isCurrent: () => boolean;
  signal: AbortSignal;
}) {
  let settings = options.initial;
  let connected = false;
  let settingsReady = true;
  let activation:
    | {
        key: string;
        id: string;
        startedAt: number;
        settings: TwitchPyramidState;
      }
    | undefined;
  let recognition:
    | "inactive"
    | "starting"
    | "observing"
    | "metadata-gap"
    | "capacity"
    | "storage-unavailable" = "inactive";
  let recognitionError: string | undefined;
  const channels = new Map<string, () => void>();
  let stopped = false;
  const current = () =>
    !stopped && !options.signal.aborted && options.isCurrent();
  const clear = () => {
    activation = undefined;
    for (const release of channels.values()) release();
    channels.clear();
    recognition = "inactive";
    recognitionError = undefined;
  };
  const retain = (channelId: string) => {
    if (channels.has(channelId)) return true;
    const release = options.hooks.emotes.retain(channelId);
    if (!release) {
      recognition = "capacity";
      recognitionError =
        "Emote catalog channel capacity reached. This line cannot complete or break a pyramid.";
      return false;
    }
    channels.set(channelId, release);
    return true;
  };
  const reconcile = () => {
    const selection = options.demand.events("twitch", options.accountId);
    const key =
      selection.type === "all"
        ? "all"
        : [...selection.events]
            .filter((event) => !event || isTwitchPyramidEvent(event))
            .map((event) => event || "*")
            .sort()
            .join("|");
    if (
      !current() ||
      !connected ||
      !settingsReady ||
      !settings?.enabled ||
      !key
    ) {
      clear();
      return;
    }
    if (activation?.key === key && activation.settings === settings) return;
    clear();
    activation = {
      key,
      id: randomUUID(),
      startedAt: performance.now(),
      settings,
    };
    recognition = "starting";
    retain(options.accountId);
  };
  const stopDemand = options.demand.subscribe(reconcile);
  const close = () => {
    if (stopped) return;
    stopped = true;
    stopDemand();
    clear();
    options.signal.removeEventListener("abort", close);
  };
  options.signal.addEventListener("abort", close, { once: true });
  if (options.signal.aborted) close();
  else reconcile();
  return {
    close,
    connection(ready: boolean) {
      if (connected === ready) return;
      connected = ready;
      reconcile();
    },
    invalidate() {
      clear();
      reconcile();
    },
    unavailable() {
      settingsReady = false;
      clear();
      recognition = "storage-unavailable";
      recognitionError =
        "Pyramid settings could not be read. Recognition is paused while storage recovers; refresh settings to retry now.";
    },
    replace(state: TwitchPyramidState | undefined) {
      if (
        state?.accountId !== undefined &&
        state.accountId !== options.accountId
      )
        throw new TwitchPyramidError(
          "failure",
          "Pyramid settings do not belong to this Twitch account.",
        );
      const unchanged =
        settingsReady && settings?.settingsRevision === state?.settingsRevision;
      settingsReady = true;
      if (unchanged) return;
      settings = state;
      reconcile();
    },
    status: () =>
      current()
        ? { recognition, ...(recognitionError ? { recognitionError } : {}) }
        : { recognition: "inactive" as const },
    capture(
      receivedAt: number,
      socketIncarnation: string,
    ): TwitchPyramidCapture | undefined {
      const captured = activation;
      if (!current() || !captured || receivedAt < captured.startedAt) return;
      let row: TwitchPyramidRow | undefined;
      const isCurrent = () => current() && activation === captured;
      return Object.freeze({
        incarnation: `${captured.id}:${socketIncarnation}`,
        settingsRevision: captured.settings.settingsRevision,
        isCurrent,
        blocked(message: string) {
          if (!isCurrent()) return;
          recognition = "capacity";
          recognitionError = message.slice(0, 500);
        },
        resolve(origin: TwitchChatMessageOriginFields) {
          if (row) return row;
          if (!isCurrent()) return (row = { kind: "unknown" });
          const source = origin.source_broadcaster_user_id;
          if (
            source &&
            source !== options.accountId &&
            !captured.settings.sharedChatParticipation
          )
            return (row = { kind: "unknown" });
          if (
            source &&
            source !== options.accountId &&
            !origin.source_message_id
          )
            return (row = { kind: "unknown" });
          const retained = retain(source || options.accountId);
          row = Object.freeze(options.hooks.emotes.resolve(origin));
          if (!retained && row.kind === "unknown") return row;
          recognition = row.kind === "unknown" ? "metadata-gap" : "observing";
          recognitionError =
            row.kind === "unknown"
              ? "Emote metadata was unavailable or ambiguous. The incomplete pyramid was discarded; later lines can start a new attempt when metadata is ready."
              : undefined;
          return row;
        },
      });
    },
  };
}
