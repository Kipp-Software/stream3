import {
  decodePlatformResult,
  TwitchChatSendResultSchema,
  YoutubeChatSendResultSchema,
  isPreparedPlatformOperation,
  AutomationFieldsSchema,
  ObsItemPropertiesResultSchema,
  KickChatResultSchema,
  matchesAlert,
  type Overlay,
  type FirstWordsIdentity,
} from "@stream3/contracts";
import { OperationError, RequestError } from "@stream3/workflows/errors";

import { TwitchChatError } from "../accounts/twitch-chat.ts";

import { TwitchRewardConfigureError } from "../accounts/twitch-reward-configure.ts";
import { RewardGroupError } from "../accounts/reward-group-operation.ts";
import { YoutubeModerationError } from "../accounts/youtube-moderation.ts";
import { YoutubeChatWriteError } from "../accounts/youtube-chat-write.ts";

import { observeObsPreparation } from "./obs-prepared.ts";
import { KickChatError } from "../accounts/kick-chat.ts";

import { StreamlabsWheelError } from "../integrations/streamlabs-wheel.ts";
import type { makeStreamlabsWheel } from "../integrations/streamlabs-wheel-oauth.ts";
import { ObsAutomationError } from "../obs/automation-command.ts";
import { DiscordDeliveryError } from "../integrations/providers.ts";
import { CategorizedAutomationFailure } from "./failure.ts";
import type { makeMidiOutput } from "./midi-output.ts";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Schema from "effect/Schema";
import type { AutomationActions, ExternalStep } from "./actions.ts";
import type { ActivityJournal } from "../activity-journal.ts";
import type { ObsController } from "../obs/controller.ts";
import type { accountService } from "../accounts/api.ts";
import type { Metrics } from "../metrics/service.ts";
import type { makeIntegrations } from "../integrations/service.ts";
import type { makeAutomationAudio } from "./audio.ts";
import { automationAlertActivity } from "./alert.ts";
import { executeAutomationHttp } from "./http.ts";
import type { commandExecutor } from "../operations.ts";
import { workflow, external, type Workflow } from "@stream3/workflows";

export type AutomationAccounts = Pick<
  ReturnType<typeof accountService>,
  "request"
> &
  Partial<
    Pick<
      ReturnType<typeof accountService>,
      "automationControl" | "automationChat"
    >
  >;

/** Composition factory reuses existing owners; it creates no sessions, runtimes or workers. */
export function automationAdapters(dependencies: {
  captureFirstWords?: (provider: FirstWordsIdentity["provider"]) => {
    accountId: string;
    isCurrent: () => boolean;
  };
  publication: (id: string) => Workflow<Overlay | null>;
  events: ActivityJournal;
  obs: ObsController;
  obsConnection?: (id: string) => ObsController;
  ensureProduction?: () => Promise<void>;
  streaming?: (active: boolean) => Workflow<void>;
  accounts: AutomationAccounts;
  metrics: Pick<Effect.Success<typeof Metrics>, "snapshot">;
  integrations: Pick<
    Effect.Success<ReturnType<typeof makeIntegrations>>,
    "discord"
  >;
  streamlabsWheel?: Pick<
    Effect.Success<ReturnType<typeof makeStreamlabsWheel>>,
    "spin"
  >;
  midi?: Pick<Effect.Success<ReturnType<typeof makeMidiOutput>>, "send">;
  audio: Pick<Effect.Success<ReturnType<typeof makeAutomationAudio>>, "play"> &
    Partial<
      Pick<Effect.Success<ReturnType<typeof makeAutomationAudio>>, "listVoices">
    >;
  executeCommand: ReturnType<typeof commandExecutor>;
}): Effect.Success<typeof AutomationActions> {
  const {
    publication,
    events,
    obs,
    accounts,
    metrics,
    integrations,
    audio,
    executeCommand,
  } = dependencies;
  const target = (id: string | undefined) => {
    if (id === undefined) return obs;
    if (!dependencies.obsConnection)
      throw new RequestError(
        "The selected OBS Studio connection is unavailable.",
        409,
      );
    return dependencies.obsConnection(id);
  };
  const ready = (step: ExternalStep) => {
    const ensure = dependencies.ensureProduction;
    // The broadcast client owns startup. A stop must reach the worker even
    // when Live cannot reconnect its inventory controller.
    if (
      ensure &&
      ((step.type === "obs" && step.operation.type !== "stream-state") ||
        step.type === "obs-read" ||
        step.type === "obs-request") &&
      step.connectionId === undefined
    )
      return external(ensure);
    return Effect.void;
  };
  return {
    execute: (step, id, input, cancellation, observation) =>
      workflow(
        Effect.andThen(ready(step), () =>
          Match.value(step).pipe(
            Match.discriminatorsExhaustive("type")({
              "first-words-reset": (step) =>
                Effect.suspend(() => {
                  let phase:
                    | "preparing"
                    | "journal"
                    | "mutation"
                    | "committed" = "preparing";
                  return workflow(
                    Effect.gen(function* () {
                      if (!dependencies.captureFirstWords || !observation)
                        throw new RequestError(
                          "First Words reset preparation is unavailable",
                          503,
                        );
                      if (cancellation?.aborted)
                        throw new RequestError(
                          "First Words reset cancelled before preparation",
                          409,
                        );
                      const capture = dependencies.captureFirstWords;
                      const captured = yield* Effect.try({
                        try: () => capture(step.provider),
                        catch: () =>
                          new RequestError(
                            `Connect ${step.provider} before resetting First Words.`,
                            409,
                          ),
                      });
                      const plan = yield* events.prepareFirstWordsReset(
                        step.provider,
                        captured.accountId,
                        captured.isCurrent,
                      );
                      yield* observation.prepared(plan, { reset: true });
                      if (cancellation?.aborted)
                        throw new RequestError(
                          "First Words reset cancelled before mutation",
                          409,
                        );
                      phase = "journal";
                      const receipt = yield* executeCommand(
                        { ...plan, id, issuedAt: plan.issued_at },
                        () =>
                          Effect.suspend(() => {
                            phase = "mutation";
                            return events
                              .resetFirstWords(
                                plan,
                                () =>
                                  !cancellation?.aborted &&
                                  captured.isCurrent(),
                              )
                              .pipe(
                                Effect.tap(() =>
                                  Effect.sync(() => {
                                    phase = "committed";
                                  }),
                                ),
                              );
                          }),
                        (value) =>
                          Schema.decodeUnknownSync(
                            Schema.Struct({ reset: Schema.Literal(true) }),
                          )(value),
                      );
                      return receipt.result;
                    }),
                  ).pipe(
                    Effect.mapError(
                      (error) =>
                        new CategorizedAutomationFailure(
                          phase === "committed" || phase === "journal"
                            ? "unknown"
                            : "failure",
                          phase === "committed"
                            ? "First Words reset committed, but its command receipt could not be finalized. Refresh history before continuing."
                            : error instanceof RequestError
                              ? error.message
                              : "First Words reset could not complete",
                        ),
                    ),
                  );
                }),
              midi: (step) =>
                dependencies.midi
                  ? dependencies.midi.send(step.message, id)
                  : Effect.fail(new RequestError("MIDI output is unavailable")),
              elgato: () =>
                Effect.fail(
                  new RequestError(
                    "Elgato operations require their scoped owner",
                    503,
                  ),
                ),
              "core-desktop": () =>
                Effect.fail(
                  new RequestError("Desktop operations require the Core owner"),
                ),
              audio: (step) =>
                step.operation.type === "voices"
                  ? (audio.listVoices?.(step.operation.offset) ??
                    Effect.fail(
                      new RequestError("Speech discovery unavailable", 503),
                    ))
                  : audio.play(step.operation, id),
              http: (step) => executeAutomationHttp(step.request),
              "streamlabs-wheel": () =>
                (dependencies.streamlabsWheel
                  ? dependencies.streamlabsWheel.spin()
                  : Effect.fail(
                      new StreamlabsWheelError(
                        "failure",
                        "Authorize Streamlabs wheel in Connections.",
                      ),
                    )
                ).pipe(
                  Effect.mapError((error) =>
                    error instanceof StreamlabsWheelError
                      ? new CategorizedAutomationFailure(
                          error.outcome,
                          error.message,
                        )
                      : error,
                  ),
                ),
              discord: (step) =>
                integrations
                  .discord(step.connectionId, step.content, {
                    ...(step.forumAction
                      ? {
                          forumAction: step.forumAction,
                          threadId: step.threadId,
                          threadName: step.threadName,
                          messageId: step.messageId,
                        }
                      : {}),
                    username: step.username,
                    avatarUrl: step.avatarUrl,
                    tts: step.tts,
                    allowedMentions: step.allowedMentions,
                  })
                  .pipe(
                    Effect.mapError((error) =>
                      error instanceof DiscordDeliveryError
                        ? new CategorizedAutomationFailure(
                            error.outcome,
                            error.message,
                          )
                        : error,
                    ),
                  ),
              platform: (step) => {
                if (!accounts.automationControl)
                  return Effect.fail(
                    new RequestError("Account actions are unavailable", 503),
                  );
                const control = accounts.automationControl;
                const task = isPreparedPlatformOperation(step.operation)
                  ? executeCommand(
                      { ...step.operation, id, issuedAt: Date.now() },
                      () => control(step.operation, cancellation, observation),
                      (value) => decodePlatformResult(step.operation, value),
                    ).pipe(Effect.map((receipt) => receipt.result))
                  : control(step.operation, cancellation, observation);
                return task.pipe(
                  Effect.mapError((error) =>
                    error instanceof TwitchRewardConfigureError ||
                    error instanceof RewardGroupError ||
                    error instanceof YoutubeModerationError
                      ? new CategorizedAutomationFailure(
                          error.outcome,
                          error.message,
                          error.progress,
                        )
                      : error instanceof OperationError
                        ? new CategorizedAutomationFailure(
                            error.outcome,
                            error.message,
                          )
                        : error,
                  ),
                );
              },
              "obs-request": (step) =>
                external((signal) =>
                  target(step.connectionId).automationRequest(
                    step.request,
                    cancellation
                      ? AbortSignal.any([signal, cancellation])
                      : signal,
                  ),
                ).pipe(
                  Effect.mapError((error) =>
                    error instanceof ObsAutomationError
                      ? new CategorizedAutomationFailure(
                          error.outcome,
                          error.message,
                          error.progress,
                        )
                      : error,
                  ),
                ),
              "obs-read": (step) =>
                external((signal) =>
                  target(step.connectionId)
                    .automationRead(
                      step.operation,
                      cancellation
                        ? AbortSignal.any([signal, cancellation])
                        : signal,
                    )
                    .then((value) => {
                      if (step.operation.type !== "item-properties")
                        return value;
                      const result = Schema.decodeUnknownSync(
                        ObsItemPropertiesResultSchema,
                      )(value);
                      return {
                        ...result,
                        group_children: result.group_children.map((child) => ({
                          ...child,
                        })),
                      };
                    }),
                ),
              obs: (step) =>
                executeCommand(
                  {
                    ...step.operation,
                    connectionId: step.connectionId ?? "native",
                    id,
                    issuedAt: Date.now(),
                  },
                  (command) =>
                    command.type === "stream-state" &&
                    step.connectionId === undefined
                      ? (
                          dependencies.streaming?.(command.streaming) ??
                          Effect.fail(
                            new RequestError(
                              "The broadcast service is unavailable.",
                              503,
                            ),
                          )
                        ).pipe(Effect.as({ acknowledged: true }))
                      : command.type === "input-text" ||
                          command.type === "input-url" ||
                          command.type === "input-file" ||
                          command.type === "mute" ||
                          command.type === "source" ||
                          command.type === "hide-sources" ||
                          command.type === "random-source-visible" ||
                          command.type === "random-filter-state" ||
                          command.type === "filter-state" ||
                          command.type === "hide-filters"
                        ? observeObsPreparation(
                            command.type === "input-text" ||
                              command.type === "input-url" ||
                              command.type === "input-file" ||
                              command.type === "mute" ||
                              command.type === "source"
                              ? command
                              : command.type,
                            (prepare, signal) =>
                              target(step.connectionId).automationCommand(
                                command,
                                signal,
                                prepare,
                                observation?.selectionDraw,
                              ),
                            observation,
                            cancellation,
                          )
                        : external((signal) =>
                            target(step.connectionId).automationCommand(
                              command,
                              cancellation
                                ? AbortSignal.any([signal, cancellation])
                                : signal,
                            ),
                          ),
                  (value) =>
                    value == null
                      ? undefined
                      : Schema.decodeUnknownSync(AutomationFieldsSchema)(value),
                ).pipe(
                  Effect.map((receipt) => receipt.result),
                  Effect.mapError((error) =>
                    error instanceof ObsAutomationError
                      ? new CategorizedAutomationFailure(
                          error.outcome,
                          error.message,
                          error.progress,
                        )
                      : error,
                  ),
                ),
              chat: (step) =>
                Effect.gen(function* () {
                  if (!accounts.automationChat)
                    return yield* Effect.fail(
                      new RequestError("Chat execution is unavailable", 503),
                    );
                  const chat = accounts.automationChat;
                  return yield* executeCommand(
                    { ...step, id, issuedAt: Date.now() },
                    () =>
                      chat(
                        step.provider === "twitch"
                          ? { ...step, provider: "twitch" }
                          : step.provider === "youtube"
                            ? { ...step, provider: "youtube" }
                            : { ...step, provider: "kick" },
                        cancellation,
                        observation,
                      ),
                    (value) =>
                      step.provider === "twitch"
                        ? Schema.decodeUnknownSync(TwitchChatSendResultSchema)(
                            value,
                          )
                        : step.provider === "youtube"
                          ? Schema.decodeUnknownSync(
                              YoutubeChatSendResultSchema,
                            )(value)
                          : Schema.decodeUnknownSync(KickChatResultSchema)(
                              value,
                            ),
                  ).pipe(
                    Effect.map((receipt) => receipt.result),
                    Effect.mapError((error) =>
                      error instanceof TwitchChatError ||
                      error instanceof YoutubeChatWriteError ||
                      error instanceof KickChatError
                        ? new CategorizedAutomationFailure(
                            error.outcome,
                            error.message,
                          )
                        : error,
                    ),
                  );
                }),
              alert: (step) =>
                Effect.gen(function* () {
                  const layer = (yield* publication(
                    step.overlayId,
                  ))?.layers.find(
                    (layer) =>
                      layer.id === step.layerId && layer.kind === "alert",
                  );
                  if (!layer)
                    return yield* Effect.fail(
                      new RequestError(
                        "Choose an alert layer in a published overlay",
                      ),
                    );
                  const settings = layer.alert ?? {
                    event: "all" as const,
                    confetti: false,
                    holdMs: 5000,
                  };
                  const snapshot = yield* metrics.snapshot;
                  const sample = yield* Effect.try({
                    try: () =>
                      automationAlertActivity(settings, input, snapshot),
                    catch: (cause) =>
                      new RequestError(
                        cause instanceof Error
                          ? cause.message
                          : "Invalid alert input",
                      ),
                  });
                  if (!matchesAlert(sample, layer.alert ?? { event: "all" }))
                    return yield* Effect.fail(
                      new RequestError(
                        "The automation fields do not match this published alert's conditions",
                      ),
                    );
                  yield* events.append({
                    ...sample,
                    id,
                    createdAt: new Date().toISOString(),
                    test: true,
                    origin: "test",
                    targetOverlayId: step.overlayId,
                    targetLayerId: step.layerId,
                  });
                }),
            }),
          ),
        ),
      ),
  };
}
