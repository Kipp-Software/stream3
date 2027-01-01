import type { CommandAuthorization } from "../community/chat-commands.ts";
import type { SocketCaller } from "./core-websocket.ts";
import {
  isWhisperStep,
  type WhisperStep,
  type WhisperOwner,
} from "../community/whisper.ts";
import type { ScriptExecutor } from "./script-protocol.ts";
import { scriptBroker } from "./script-broker.ts";
import {
  type ElgatoOperation,
  type AutomationPreparedPlan,
  scriptLimits,
  ResolvedAutomationObsRequestSchema,
  isCustomObsRequest,
  obsCustomRequestCapacity,
  automationObsRequestExample,
  unreachable,
  calculateAutomationValue,
  automationWeightedChoice,
  automationCondition,
  automationStepSummary,
  automationRuntimeValue,
  automationText,
  AutomationValueError,
  AutomationStepSchema,
  type AutomationRun,
  type AutomationRuntimeFields,
  type AutomationPreviewOutcome,
  type AutomationStep,
  type AutomationContextSnapshot,
  type CoreControlOperation,
  type AutomationCoreDesktopOperation,
} from "@stream3/contracts";

import {
  executionPolicy,
  ownsExecution,
  validateExecutionPreparation,
  resolveExecutableStep,
  executionCapacity,
  executionPreview,
  hasOwnedOutcome,
} from "./execution-policy.ts";

import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import {
  categorizeAutomationFailure,
  CategorizedAutomationFailure,
  TerminalWriteError,
} from "./failure.ts";
import type { SignalOutcome } from "./signals.ts";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Schema from "effect/Schema";

import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError, OperationError } from "@stream3/workflows/errors";
import { automationContext } from "./context.ts";
import {
  automationValueScope,
  nextAutomationValue,
  compareAutomationValue,
} from "./value-model.ts";
import type { AutomationValues } from "./values.ts";
import type { AutomationRunStore } from "./run-store.ts";
import type { automationCore } from "./core.ts";
import type { automationPoints } from "./points.ts";

import type { automationQuotes } from "./quotes.ts";
import { mayHaveExternalEffect, type AutomationActions } from "./actions.ts";

/** Session identity and admission time belong to trusted first-message runs only. */
export function scriptInput(
  run: Pick<AutomationRun, "input" | "createdAt">,
): AutomationRuntimeFields {
  const { input } = run;
  if (
    input.type === "chat" &&
    input.fields.firstMessage === true &&
    input.broadcastId
  )
    return {
      ...input.fields,
      stream3FirstVisit: {
        sessionId: input.broadcastId,
        observedAt: run.createdAt,
      },
    };
  if (!Object.hasOwn(input.fields, "stream3FirstVisit")) return input.fields;
  const fields = { ...input.fields };
  delete fields.stream3FirstVisit;
  return fields;
}

const randomDraw = (runId: string, index: number) =>
  createHash("sha256").update(`${runId}:${index}`).digest().readUInt32BE(0) /
  0x100000000;
const err = (message: string, status = 409) =>
  new RequestError(message, status);
/** Interprets one pinned plan. Admission, scope lifetime and SQL stay with their owners. */
export function executeAutomation(
  run: AutomationRun,
  cancelSignal: Deferred.Deferred<void>,
  dependencies: {
    actions: Effect.Success<typeof AutomationActions>;
    calculationDraw?: (
      step: Extract<AutomationStep, { type: "calculate" }>,
    ) => number | undefined;
    authorizeCommand?: CommandAuthorization;
    whisper?: WhisperOwner;
    assertCommunityReady?: (actionIds: readonly string[]) => Workflow<void>;
    assertBoundAction?: (
      call: NonNullable<AutomationRun["communityCall"]>,
    ) => Workflow<void>;
    assertOwnerControlCurrent?: (run: AutomationRun) => Workflow<void>;
    executeScript?: ScriptExecutor;
    authorizeOperation?: (
      authority: NonNullable<AutomationRun["developerOperation"]>,
    ) => Workflow<void>;
    coreActions?: Pick<ReturnType<typeof automationCore>, "execute">;
    pointsActions?: Pick<ReturnType<typeof automationPoints>, "execute">;
    coreControls?: {
      execute: (
        op: CoreControlOperation,
        runId: string,
      ) => Workflow<AutomationRuntimeFields>;
    };
    /** Only isolated Live can route complete device steps to its injected action doubles. */
    elgato?:
      | "isolated"
      | {
          execute: (
            operation: ElgatoOperation,
            automationId: string,
            requestId: string,
          ) => Workflow<AutomationRuntimeFields>;
        };
    coreDesktop?:
      | "isolated"
      | {
          execute: (
            op: AutomationCoreDesktopOperation,
            caller?: SocketCaller,
          ) => Workflow<AutomationRuntimeFields>;
        };
    quoteActions: Pick<ReturnType<typeof automationQuotes>, "execute">;
    savedValues: Pick<
      AutomationValues,
      | "fields"
      | "update"
      | "list"
      | "withMutation"
      | "batch"
      | "versioned"
      | "compareAndSet"
      | "currentBroadcast"
    >;
    enqueue: (
      run: AutomationRun,
      index: number,
      step: Extract<AutomationStep, { type: "enqueue" }>,
      context: AutomationContextSnapshot,
    ) => Workflow<{ childRunId: string; suspended: boolean }>;
    cancelChildren?: (ids: string[]) => Workflow<void>;
    signal?: (
      run: AutomationRun,
      index: number,
      step: Extract<AutomationStep, { type: "signal" }>,
      context: AutomationContextSnapshot,
      options?: { inlineIdentity: string; cleanup?: boolean },
    ) => Workflow<SignalOutcome>;
    preview?: {
      beforeStep: (
        index: number,
        fields: AutomationRuntimeFields,
        context: AutomationContextSnapshot,
      ) => boolean;
      outcome: (index: number) => AutomationPreviewOutcome | undefined;
    };
    inlineOperation?: {
      parentRunId: string;
      prepared: (
        plan: AutomationPreparedPlan,
        capacity: AutomationRuntimeFields,
      ) => Workflow<void>;
    };
    runStore: Pick<
      AutomationRunStore,
      "getRun" | "logStep" | "cancelled" | "finish"
    >;
  },
): Workflow<void> {
  const { actions, quoteActions, savedValues } = dependencies;
  const checkOwner = run.ownerControl
    ? (dependencies.assertOwnerControlCurrent?.(run) ??
      Effect.fail(err("Owner control authorization unavailable", 403)))
    : Effect.void;
  const literalOperation =
    !!run.developerOperation || !!dependencies.inlineOperation;
  const { getRun, logStep, cancelled, finish } = dependencies.runStore;
  // These owners have bounded deadlines and preserve acknowledgement after cancellation.
  const executeOwned = (
    step: Parameters<typeof actions.execute>[0] | WhisperStep,
    index: number,
    observation?: Parameters<typeof actions.execute>[4],
  ) =>
    Effect.scoped(
      Effect.gen(function* () {
        const originChain = [
          ...new Set([
            ...(run.input.valueTriggerChain ?? []),
            ...(run.ancestry ?? []),
            run.automationId,
          ]),
        ];
        if (originChain.length > 64)
          throw err("Automation event chain limit reached (64)");
        const controller = new AbortController();
        yield* Effect.forkScoped(
          Deferred.await(cancelSignal).pipe(
            Effect.tap(() => Effect.sync(() => controller.abort())),
          ),
        );
        if (step.type === "core") {
          if (!dependencies.whisper)
            throw err("Lobby actions require a connected Live host.", 403);
          return yield* Effect.uninterruptible(
            dependencies.whisper(
              step.operation,
              {
                run,
                sourceId:
                  run.sources?.[index]?.automationId ?? run.automationId,
              },
              (operation, check) => {
                if (!observation)
                  return Effect.fail(
                    err("A durable whisper permit is required.", 403),
                  );
                return actions.execute(
                  { type: "platform", operation },
                  `${run.id}:${index}`,
                  run.input,
                  controller.signal,
                  {
                    originChain,
                    prepared: (plan, capacity) => {
                      if (
                        !("kind" in plan) ||
                        plan.kind !== "twitch-decision" ||
                        plan.action !== "twitch-whisper-send" ||
                        plan.target !== operation.userId ||
                        plan.account_id !== operation.accountId ||
                        plan.decision !== null
                      )
                        return Effect.fail(
                          err(
                            "Twitch whisper plan changed before dispatch.",
                            403,
                          ),
                        );
                      return observation
                        .prepared(plan, capacity)
                        .pipe(Effect.andThen(check));
                    },
                  },
                );
              },
            ),
          );
        }
        return yield* Effect.uninterruptible(
          actions.execute(
            step,
            `${run.id}:${index}`,
            run.input,
            controller.signal,
            observation ? { ...observation, originChain } : undefined,
          ),
        );
      }),
    );

  return workflow(
    Effect.gen(function* () {
      const context = automationContext(run.checkpoint?.context, run.arguments);
      if (run.broadcastDependency)
        context.dependOnBroadcast(run.broadcastDependency);
      for (
        let index = run.checkpoint?.index ?? 0;
        index < run.steps.length;
        index++
      ) {
        const step = run.steps[index];
        // Gate only steps that need a restoring account. Authorization,
        // cancellation and dispatch are checked against the post-wait state.
        const restore = !run.dryRun && actions.pendingRestore?.(step);
        const restoration = restore
          ? yield* Effect.result(
              Effect.interruptible(
                Effect.raceFirst(restore, Deferred.await(cancelSignal)),
              ),
            )
          : undefined;
        if (yield* cancelled(run.id)) {
          yield* finish(run.id, "cancelled");
          return;
        }
        context.pruneCollections(index);
        context.pruneHandlers(index);
        if (run.developerOperation) {
          if (!dependencies.authorizeOperation)
            throw err("Operation authorization unavailable", 403);
          yield* dependencies.authorizeOperation(run.developerOperation);
        }
        const stored =
          run.dryRun || literalOperation || step.type === "script"
            ? {}
            : yield* savedValues.fields(
                run.input,
                "condition" in step && step.condition
                  ? [step.condition.field]
                  : [],
              );
        const values = context.fields(
          run.input.fields,
          stored,
          run.previewValues,
        );
        const broadcastId = run.input.broadcastId;
        const observeField = (key: string | symbol) => {
          if (typeof key !== "string" || !key.startsWith("stream_viewer."))
            return;
          if (!broadcastId || savedValues.currentBroadcast() !== broadcastId)
            throw new RequestError(
              "Broadcast changed before reading the viewer value",
              409,
            );
          context.dependOnBroadcast(broadcastId);
        };
        const fields = run.dryRun
          ? values
          : new Proxy(values, {
              get(target, key) {
                observeField(key);
                return Reflect.get(target, key);
              },
              getOwnPropertyDescriptor(target, key) {
                const descriptor = Reflect.getOwnPropertyDescriptor(
                  target,
                  key,
                );
                // Optional references test ownership before reading a missing value.
                if (!descriptor) observeField(key);
                return descriptor;
              },
            });
        if (
          run.dryRun &&
          dependencies.preview &&
          !dependencies.preview.beforeStep(index, fields, context.snapshot())
        )
          return;
        if (step.type !== "obs-request")
          yield* logStep(
            run.id,
            index,
            step.type,
            run.dryRun ? "planned" : "running",
            "",
          );
        let message = "";
        let details: Partial<
          Pick<
            AutomationRun["log"][number],
            | "resolved"
            | "before"
            | "after"
            | "output"
            | "level"
            | "prepared"
            | "progress"
            | "scriptCalls"
          >
        > = {};
        const instructionIndex = index;
        let externalAttempted = false;
        const mocked = (): AutomationRuntimeFields | undefined => {
          const outcome = dependencies.preview?.outcome(instructionIndex);
          if (!outcome) return undefined;
          if (outcome.type === "success") return outcome.fields;
          throw new CategorizedAutomationFailure(outcome.type, outcome.message);
        };
        const executed = yield* Effect.exit(
          Effect.gen(function* () {
            yield* checkOwner;
            if (restoration?._tag === "Failure")
              return yield* Effect.fail(restoration.failure);
            if (!run.dryRun && run.communityCall) {
              if (!dependencies.assertBoundAction)
                throw err("Review the calling app in Apps", 409);
              yield* dependencies.assertBoundAction(run.communityCall);
            }
            if (!run.dryRun && dependencies.assertCommunityReady)
              yield* dependencies.assertCommunityReady([
                run.automationId,
                run.sources?.[index]?.automationId ?? run.automationId,
              ]);
            switch (step.type) {
              case "script": {
                const { executeScript } = dependencies;
                if (!executeScript)
                  throw err("Script execution unavailable", 503);
                if (!step.artifact)
                  throw err("Deploy this script before executing");
                const frame = context.snapshot().frames.at(-1)!;
                const controller = new AbortController();
                const outcome = yield* Effect.scoped(
                  Effect.gen(function* () {
                    const scriptCancel = yield* Deferred.make<void>();
                    const abort = (message: string) =>
                      Effect.gen(function* () {
                        controller.abort(new Error(message));
                        yield* Deferred.succeed(scriptCancel, undefined);
                      });
                    yield* Effect.forkScoped(
                      Deferred.await(cancelSignal).pipe(
                        Effect.andThen(abort("Script cancelled")),
                      ),
                    );
                    yield* Effect.forkScoped(
                      Effect.sleep(scriptLimits.wallMs).pipe(
                        Effect.andThen(
                          abort("Script exceeded 10 second deadline"),
                        ),
                      ),
                    );
                    return yield* executeScript(
                      step.artifact!,
                      {
                        deliveryId: createHash("sha256")
                          .update(
                            JSON.stringify([
                              run.input.type,
                              run.input.source,
                              run.input.event,
                              run.input.id,
                            ]),
                          )
                          .digest("hex"),
                        input: scriptInput(run),
                        ...(run.input.companion
                          ? { companion: run.input.companion }
                          : {}),
                        arguments: frame.args,
                        trigger: {
                          type: run.input.type,
                          source: run.input.source,
                          event: run.input.event,
                        },
                        locals: frame.locals,
                        results: frame.results,
                      },
                      controller.signal,
                      scriptBroker(step, run, index, {
                        values: savedValues,
                        current: cancelled(run.id).pipe(
                          Effect.tap(() => checkOwner),
                          Effect.map(
                            (value) => !value && !controller.signal.aborted,
                          ),
                        ),
                        reserve: (value) => context.reserveTrace(value),
                        preflight: (value) =>
                          context.preflightCapture(undefined, value),
                        persist: (calls) => {
                          details = { ...details, scriptCalls: [...calls] };
                          return logStep(
                            run.id,
                            index,
                            step.type,
                            run.dryRun ? "planned" : "running",
                            "",
                            details,
                          );
                        },
                        operation: (operation, identity, prepared) => {
                          externalAttempted ||=
                            mayHaveExternalEffect(operation);
                          return executeInlineOperation({
                            run,
                            operation,
                            identity,
                            index,
                            context: context.snapshot(),
                            cancelSignal: scriptCancel,
                            cancellation: controller.signal,
                            dependencies,
                            prepared,
                          });
                        },
                      }),
                    ).pipe(
                      Effect.ensuring(
                        Effect.sync(() => {
                          // Script errors after acknowledged calls are known failures;
                          // only outstanding/uncertain broker effects imply uncertainty.
                          externalAttempted =
                            details.scriptCalls?.some(
                              (call) =>
                                call.status === "pending" ||
                                call.status === "unknown",
                            ) ?? false;
                        }),
                      ),
                    );
                  }),
                );
                details = {
                  ...details,
                  output: context.capture(step.output, outcome.output ?? {}),
                };
                if (outcome.type === "stop") {
                  yield* logStep(
                    run.id,
                    index,
                    step.type,
                    "complete",
                    "Stopped by script",
                    details,
                  );
                  return "stop" as const;
                }
                break;
              }
              case "stop":
                yield* logStep(
                  run.id,
                  index,
                  step.type,
                  "complete",
                  "Stopped by action",
                );
                return "stop" as const;
              case "foreach":
              case "try":
              case "catch":
              case "while":
              case "break":
              case "continue":
              case "repeat":
              case "switch":
              case "case":
              case "default":
              case "random":
              case "choice":
              case "call":
              case "if":
              case "else":
              case "end":
                throw err("Uncompiled control flow in pinned plan");
              case "enqueue": {
                const checkpoint =
                  run.checkpoint?.index === index &&
                  "childRunId" in run.checkpoint
                    ? run.checkpoint
                    : null;
                if (checkpoint) {
                  const children = yield* Effect.forEach(
                    [checkpoint.childRunId, ...(checkpoint.siblings ?? [])],
                    (id) => getRun(id),
                  );
                  const active = children.filter(
                    (child) =>
                      child &&
                      (child.status === "queued" ||
                        child.status === "running" ||
                        child.status === "waiting"),
                  );
                  if (active.length) {
                    const cancel = dependencies.cancelChildren;
                    if (checkpoint.cancelChildren && cancel) {
                      yield* cancel(active.map((child) => child!.id));
                      throw err(
                        "Queued action completion timed out. Child cancellation requested.",
                      );
                    }
                    throw err(
                      "Queued action completion timed out; child remains independent",
                    );
                  }
                  const outcomes = [];
                  for (const child of children) {
                    if (!child)
                      throw err(
                        "Queued child outcome is unavailable; inspect before retrying",
                      );
                    // Completion is based on durable terminal outcomes, never queue emptiness.
                    if (child.status !== "completed")
                      throw err(
                        `Queued action ${child.status}; inspect child ${child.id}`,
                      );
                    if ((child.finishedAt ?? Infinity) > checkpoint.deadline)
                      throw err(
                        "Queued action completed after the wait deadline",
                      );
                    if (
                      child.broadcastDependency &&
                      (step.output ||
                        (step.completion.type === "wait" &&
                          step.completion.guard))
                    ) {
                      if (
                        savedValues.currentBroadcast() !==
                        child.broadcastDependency
                      )
                        throw new RequestError(
                          "Broadcast changed before consuming the queued action result",
                          409,
                        );
                      context.dependOnBroadcast(child.broadcastDependency);
                    }
                    if (
                      step.completion.type === "wait" &&
                      step.completion.guard
                    ) {
                      const outcome =
                        child.result?.[step.completion.guard.field];
                      if (child.completionReason !== "finished")
                        throw err(
                          `Queued guard stopped without completing: ${child.completionReason ?? "unknown"}`,
                        );
                      if (outcome !== "allow")
                        throw err(
                          outcome === "deny"
                            ? "Queued guard denied the protected continuation"
                            : `Queued guard must return allow or deny in local.${step.completion.guard.field}; missing or invalid outcome`,
                        );
                    }
                    outcomes.push({
                      ...child.result,
                      runId: child.id,
                      status: child.status,
                      completionReason: child.completionReason ?? "unknown",
                    });
                  }
                  details = {
                    output: context.capture(
                      step.output,
                      outcomes.length > 1
                        ? { branches: outcomes }
                        : outcomes[0],
                    ),
                  };
                  message =
                    outcomes.length > 1
                      ? `Completed ${outcomes.length} queued branches`
                      : `Queued action completed (${outcomes[0].completionReason})`;
                } else {
                  const wait =
                    step.completion.type === "wait"
                      ? step.completion
                      : undefined;
                  const resolved = {
                    ...step,
                    completion: wait?.parallel
                      ? {
                          ...wait,
                          parallel: {
                            ...wait.parallel,
                            values: wait.parallel.values.map((value) =>
                              automationRuntimeValue(value, fields),
                            ),
                          },
                        }
                      : step.completion,
                    arguments: Object.fromEntries(
                      Object.entries(step.arguments ?? {}).map(
                        ([key, value]) => [
                          key,
                          automationRuntimeValue(value, fields),
                        ],
                      ),
                    ),
                  };
                  Schema.decodeUnknownSync(AutomationStepSchema)(resolved);

                  context.reserveTrace(resolved);
                  details = { resolved };
                  if (run.dryRun) {
                    const previewOutput = mocked();
                    if (wait?.guard) {
                      const { field } = wait.guard;
                      const entries = previewOutput?.branches;
                      const allowed = wait.parallel
                        ? Array.isArray(entries) &&
                          entries.length === wait.parallel.values.length &&
                          entries.every(
                            (entry) =>
                              entry &&
                              typeof entry === "object" &&
                              !Array.isArray(entry) &&
                              entry[field] === "allow",
                          )
                        : previewOutput?.[field] === "allow";
                      if (!allowed)
                        throw err(
                          `Preview guard requires an explicit allow fixture for ${field}; no child was executed`,
                        );
                    }
                    details = {
                      ...details,
                      output: context.capture(
                        step.output,
                        previewOutput ?? {
                          runId: `preview:${run.id}:${index}`,
                          status: "simulated",
                        },
                      ),
                    };
                    message =
                      step.completion.type === "wait"
                        ? "Preview: queue and wait; child not executed"
                        : "Preview: queue independently; child not executed";
                  } else {
                    const admitted = yield* dependencies.enqueue(
                      run,
                      index,
                      resolved,
                      context.snapshot(),
                    );
                    if (admitted.suspended) return "waiting" as const;
                    details = {
                      ...details,
                      output: context.capture(
                        step.output,
                        mocked() ?? {
                          runId: admitted.childRunId,
                        },
                      ),
                    };
                    message = "Queued independently";
                  }
                }
                break;
              }
              case "try-enter":
                context.pushHandler({
                  start: index,
                  end: step.end,
                  failureTarget: step.failureTarget,
                  unknownTarget: step.unknownTarget,
                });
                message = "Enter guarded steps";
                break;
              case "try-exit":
                context.popHandler();
                message = "Guarded steps complete";
                break;
              case "signal": {
                const operation = literalOperation
                  ? step.operation
                  : step.operation.type === "emit"
                    ? {
                        ...step.operation,
                        name: automationText(step.operation.name, fields),
                        correlation: automationText(
                          step.operation.correlation,
                          fields,
                        ),
                        fields: {
                          ...(step.operation.includeArguments ? fields : {}),
                          ...Object.fromEntries(
                            Object.entries(step.operation.fields).map(
                              ([key, value]) => [
                                key,
                                automationRuntimeValue(value, fields),
                              ],
                            ),
                          ),
                        },
                      }
                    : {
                        ...step.operation,
                        name: automationText(step.operation.name, fields),
                        correlation: automationText(
                          step.operation.correlation,
                          fields,
                        ),
                      };
                const resolved = { ...step, operation };
                Schema.decodeUnknownSync(AutomationStepSchema)(resolved);

                context.reserveTrace(resolved);
                details = { resolved };
                if (run.dryRun) {
                  const mock = mocked();
                  if (mock)
                    details = {
                      ...details,
                      output: context.capture(step.output, mock),
                    };
                  message =
                    operation.type === "wait"
                      ? "Preview: wait for signal; no live subscription"
                      : "Preview: signal not sent";
                } else {
                  if (!dependencies.signal)
                    throw err("Signal service is unavailable", 503);
                  const outcome = yield* dependencies.signal(
                    run,
                    index,
                    resolved,
                    context.snapshot(),
                  );
                  if (outcome.type === "waiting") return "waiting" as const;
                  details = {
                    ...details,
                    output: context.capture(
                      step.output,
                      outcome.type === "received"
                        ? outcome.fields
                        : { delivered: outcome.delivered },
                    ),
                  };
                  message =
                    outcome.type === "received"
                      ? "Signal received"
                      : "Signal sent";
                }
                break;
              }
              case "scope-enter":
                context.enter(step.arguments, fields, step.argumentSchema);
                message = "Enter reusable action";
                break;
              case "scope-exit": {
                details = { output: context.exit(step.output) };
                message = "Return from reusable action";
                break;
              }
              case "jump": {
                const passes =
                  step.condition && automationCondition(step.condition, fields);
                message =
                  step.reason === "break"
                    ? "Break loop"
                    : step.reason === "continue"
                      ? "Continue loop"
                      : passes
                        ? "Condition matched"
                        : "Branch skipped";
                yield* logStep(
                  run.id,
                  index,
                  step.type,
                  run.dryRun ? "planned" : "complete",
                  message,
                );
                if (!passes) {
                  for (let n = index + 1; n < step.target; n++)
                    yield* logStep(
                      run.id,
                      n,
                      run.steps[n].type,
                      "skipped",
                      "Branch skipped",
                    );
                  index = step.target - 1;
                }
                return "next" as const;
              }
              case "switch-jump":
              case "random-jump": {
                // Pinned run ID + instruction gives stable randomness across completion-wait resumes.
                // Different expanded repeat iterations have different instruction indices.
                const choice =
                  step.type === "switch-jump"
                    ? step.cases.findIndex(
                        (branch) => fields[step.field] === branch.value,
                      )
                    : automationWeightedChoice(
                        step.choices.map((branch) => branch.weight),
                        randomDraw(run.id, index),
                      );
                const target =
                  step.type === "switch-jump"
                    ? choice < 0
                      ? step.fallback
                      : step.cases[choice].target
                    : step.choices[choice].target;
                yield* logStep(
                  run.id,
                  index,
                  step.type,
                  run.dryRun ? "planned" : "complete",
                  choice < 0
                    ? "Default branch"
                    : `Selected branch ${choice + 1}`,
                );
                for (let n = index + 1; n < target; n++)
                  yield* logStep(
                    run.id,
                    n,
                    run.steps[n].type,
                    "skipped",
                    "Branch skipped",
                  );
                index = target - 1;
                return "next" as const;
              }
              case "foreach-enter":
                context.beginCollection(
                  step.id,
                  automationRuntimeValue(step.collection, fields),
                  step.maxItems,
                  step.end,
                );
                message = "Collection captured";
                break;
              case "foreach-item": {
                const item = context.collectionItem(step.id, step.index);
                if (item.type === "end") {
                  yield* logStep(
                    run.id,
                    index,
                    step.type,
                    run.dryRun ? "planned" : "complete",
                    "Collection exhausted",
                  );
                  index = step.target - 1;
                  return "next" as const;
                }
                context.setLocal(step.item, item.value);
                if (step.iteration)
                  context.setLocal(step.iteration, step.index + 1);
                message = `Collection item ${step.index + 1}`;
                break;
              }
              case "foreach-exit":
                context.endCollection(step.id);
                message = "Collection complete";
                break;
              case "while-limit":
                if (automationCondition(step.condition, fields))
                  throw err(
                    `While condition is still true after ${step.maxIterations} iterations`,
                  );
                message = "While condition became false";
                break;
              case "log": {
                message = automationText(step.message, fields);
                const output = Object.fromEntries(
                  Object.entries(step.fields).map(([key, value]) => [
                    key,
                    automationRuntimeValue(value, fields),
                  ]),
                );
                context.reserveTrace({ message });
                details = {
                  output: context.capture(undefined, output),
                  level: step.level ?? "info",
                };
                break;
              }
              case "calculate": {
                const result = calculateAutomationValue(
                  step.operation,
                  (value) =>
                    step.literalOperands &&
                    Object.hasOwn(step.literalOperands, value)
                      ? step.literalOperands[value]
                      : literalOperation
                        ? value
                        : automationRuntimeValue(value, fields),
                  {
                    now: run.startedAt ?? run.createdAt,
                    random:
                      (step.operation.type === "random"
                        ? dependencies.calculationDraw?.(step)
                        : undefined) ?? randomDraw(run.id, index),
                  },
                );
                if (result.type === "error") throw err(result.message);
                details = {
                  before: context.local(step.key) ?? null,
                  after: result.value,
                };
                context.setLocal(step.key, result.value);
                if (literalOperation)
                  details = {
                    ...details,
                    output: context.capture("result", { value: result.value }),
                  };
                message = `Calculate local.${step.key}`;
                break;
              }
              case "condition": {
                const passes = automationCondition(step.condition, fields);
                yield* logStep(
                  run.id,
                  index,
                  step.type,
                  run.dryRun ? "planned" : "complete",
                  passes
                    ? "Condition matched"
                    : `Condition did not match; skip ${step.skip} steps`,
                );
                if (!passes) {
                  if (step.skip === 0) return "condition" as const;
                  for (
                    let n = 1;
                    n <= step.skip && index + n < run.steps.length;
                    n++
                  )
                    yield* logStep(
                      run.id,
                      index + n,
                      run.steps[index + n].type,
                      "skipped",
                      "Condition did not match",
                    );
                  index += step.skip;
                }
                return "next" as const;
              }
              case "delay":
                message = `Wait ${step.milliseconds} ms`;
                if (!run.dryRun) {
                  yield* Effect.raceFirst(
                    Effect.sleep(step.milliseconds),
                    Deferred.await(cancelSignal),
                  );
                  if (yield* cancelled(run.id)) return "cancelled" as const;
                }
                break;
              case "value": {
                const scope =
                  step.scope === "local" ||
                  (run.dryRun && step.scope === "stream_viewer")
                    ? step.scope
                    : automationValueScope(run.input, step.scope);
                const key = `${step.scope}.${step.key}`;
                const value = automationRuntimeValue(step.value, fields);
                const expectation =
                  step.expectation?.type === "value"
                    ? {
                        type: "value" as const,
                        value: automationRuntimeValue(
                          step.expectation.value,
                          fields,
                        ),
                      }
                    : step.expectation;
                if (step.scope === "local" || run.dryRun) {
                  const previous =
                    step.scope === "local"
                      ? context.local(step.key)
                      : fields[key];
                  const result =
                    step.operation === "compare-set"
                      ? compareAutomationValue(previous, expectation, value)
                      : {
                          before: previous ?? null,
                          after: nextAutomationValue(
                            step.operation,
                            value,
                            previous,
                          ),
                        };
                  context.preflightCapture(step.output, result, {
                    before: result.before,
                    after: result.after,
                  });
                  if (!("applied" in result) || result.applied) {
                    if (step.scope === "local")
                      context.setLocal(step.key, result.after);
                    else context.simulate(key, result.after);
                  }
                  details = {
                    before: result.before,
                    after: result.after,
                    output: context.capture(step.output, result, {
                      before: result.before,
                      after: result.after,
                    }),
                  };
                } else {
                  const origin = {
                    input: run.input,
                    automationId: run.automationId,
                    ancestry: run.ancestry,
                  };
                  if (step.operation === "compare-set" && !expectation)
                    throw new RequestError(
                      "Compare-set requires an explicit expectation",
                      422,
                    );
                  const result =
                    step.operation === "compare-set" && expectation
                      ? yield* savedValues.compareAndSet(
                          scope,
                          step.key,
                          expectation,
                          value,
                          origin,
                          (result) =>
                            context.preflightCapture(step.output, result, {
                              before: result.before,
                              after: result.after,
                            }),
                        )
                      : yield* savedValues.update(
                          scope,
                          step.key,
                          step.operation,
                          value,
                          origin,
                          (result) =>
                            context.preflightCapture(step.output, result, {
                              before: result.before,
                              after: result.after,
                            }),
                        );
                  if (step.scope === "stream_viewer" && run.input.broadcastId)
                    context.dependOnBroadcast(run.input.broadcastId);
                  details = {
                    before: result.before,
                    after: result.after,
                    output: context.capture(step.output, result, {
                      before: result.before,
                      after: result.after,
                    }),
                  };
                }
                message = `${step.operation} ${key}`;
                break;
              }
              case "obs-request": {
                const request = Schema.decodeUnknownSync(
                  ResolvedAutomationObsRequestSchema,
                )({
                  ...step.request,
                  data: literalOperation
                    ? step.request.data
                    : automationRuntimeValue(step.request.data, fields),
                });
                const resolved = { ...step, request };
                context.reserveTrace(resolved);
                const mutation = mayHaveExternalEffect(resolved);
                if (mutation)
                  context.preflightCapture(
                    step.output,
                    isCustomObsRequest(request)
                      ? obsCustomRequestCapacity
                      : { acknowledged: true },
                  );
                details = { resolved };
                message = automationStepSummary(resolved);
                yield* logStep(
                  run.id,
                  index,
                  step.type,
                  run.dryRun ? "planned" : "running",
                  message,
                  details,
                );
                if (run.dryRun)
                  details = {
                    ...details,
                    output: context.capture(
                      step.output,
                      mocked() ?? automationObsRequestExample(request),
                    ),
                  };
                else {
                  externalAttempted = mutation;
                  const result = yield* executeOwned(resolved, index);
                  details = {
                    ...details,
                    output: context.capture(step.output, result),
                  };
                }
                break;
              }
              case "core":
              case "core-control":
              case "elgato":
              case "core-desktop":
              case "points":
              case "quote":
              case "midi":
              case "audio":
              case "first-words-reset":
              case "streamlabs-wheel":
              case "discord":
              case "http":
              case "platform":
              case "obs-read":
              case "obs":
              case "chat":
              case "alert": {
                const resolved = resolveExecutableStep(
                  step,
                  fields,
                  randomDraw(run.id, index),
                  literalOperation,
                  !!dependencies.authorizeCommand,
                );
                message =
                  resolved.type === "chat"
                    ? resolved.text
                    : automationStepSummary(resolved);
                context.reserveTrace(resolved);
                context.preflightCapture(
                  step.output,
                  executionCapacity(resolved),
                );
                if (executionPolicy(resolved).progress)
                  context.reserveTrace({
                    selected_count: 256,
                    acknowledged_count: 256,
                    rejected_count: 256,
                    uncertain_count: 1,
                    unattempted_count: 256,
                  });
                const selectionDraw = executionPolicy(resolved).randomSelection
                  ? randomDraw(run.id, index)
                  : undefined;
                if (selectionDraw !== undefined)
                  context.reserveTrace({ selection_draw: selectionDraw });
                details = {
                  resolved,
                  ...(selectionDraw === undefined
                    ? {}
                    : { selection_draw: selectionDraw }),
                };
                // Persist the resolved request before dispatch, including uncertain outcomes.
                yield* logStep(
                  run.id,
                  index,
                  step.type,
                  run.dryRun ? "planned" : "running",
                  message,
                  details,
                );
                if (run.dryRun) {
                  const mock =
                    mocked() ?? executionPreview(resolved, selectionDraw);
                  if (mock)
                    details = {
                      ...details,
                      output: context.capture(step.output, mock),
                    };
                } else {
                  if (
                    resolved.type === "chat" &&
                    context.broadcastDependency &&
                    savedValues.currentBroadcast() !==
                      context.broadcastDependency
                  )
                    throw new RequestError(
                      "Broadcast changed before the chat reply",
                      409,
                    );
                  if (resolved.type === "chat" && resolved.twitchCommandApp) {
                    if (
                      !dependencies.authorizeCommand ||
                      literalOperation ||
                      run.ownerControl ||
                      (run.sources?.[index]?.automationId ??
                        run.automationId) !== run.automationId
                    )
                      throw new RequestError(
                        "Use the installed Twitch command action directly.",
                        403,
                      );
                    yield* dependencies.authorizeCommand(
                      resolved.twitchCommandApp,
                      run,
                      resolved.text,
                      "check",
                    );
                  }
                  externalAttempted = mayHaveExternalEffect(step);
                  if (ownsExecution(resolved) || isWhisperStep(resolved)) {
                    const result = yield* executeOwned(
                      resolved,
                      index,
                      executionPolicy(resolved).prepared ||
                        isWhisperStep(resolved)
                        ? {
                            selectionDraw,
                            prepared: (fields, capacity) =>
                              workflow(
                                Effect.gen(function* () {
                                  validateExecutionPreparation(
                                    resolved,
                                    fields,
                                  );
                                  if (
                                    resolved.type === "chat" &&
                                    resolved.twitchCommandApp &&
                                    (!("kind" in fields) ||
                                      fields.kind !== "twitch-chat-send" ||
                                      fields.account_id !==
                                        run.input.twitchChatOrigin?.accountId ||
                                      fields.sender_id !== fields.account_id ||
                                      fields.sender !== "user")
                                  )
                                    throw new RequestError(
                                      "Twitch command account changed before dispatch.",
                                      409,
                                    );
                                  context.reserveTrace(fields);
                                  context.preflightCapture(
                                    step.output,
                                    capacity,
                                  );
                                  details = { ...details, prepared: fields };
                                  yield* logStep(
                                    run.id,
                                    index,
                                    step.type,
                                    "running",
                                    message,
                                    details,
                                  );
                                  // Reserve only after preparation. The settings and deployment
                                  // may have changed while the provider selected its route.
                                  if (
                                    resolved.type === "chat" &&
                                    resolved.twitchCommandApp
                                  )
                                    yield* dependencies.authorizeCommand!(
                                      resolved.twitchCommandApp,
                                      run,
                                      resolved.text,
                                      "dispatch",
                                    );
                                  if (dependencies.inlineOperation)
                                    yield* dependencies.inlineOperation.prepared(
                                      fields,
                                      capacity,
                                    );
                                  if (run.developerOperation)
                                    yield* dependencies.authorizeOperation!(
                                      run.developerOperation,
                                    );
                                }),
                              ),
                          }
                        : undefined,
                    );
                    details = {
                      ...details,
                      output: context.capture(step.output, result),
                    };
                    break;
                  }
                  const outcome = yield* Effect.raceFirst(
                    (resolved.type === "elgato" &&
                    dependencies.elgato !== "isolated"
                      ? (dependencies.elgato?.execute(
                          resolved.operation,
                          run.automationId,
                          `${run.id}:${index}`,
                        ) ?? Effect.fail(err("Elgato unavailable")))
                      : resolved.type === "core"
                        ? (dependencies.coreActions?.execute(
                            resolved.operation,
                            run.input,
                            run.automationId,
                            run.ownerControl?.confirmed
                              ? run.ownerControl.message
                              : undefined,
                            dependencies.inlineOperation?.parentRunId ?? run.id,
                            run.id + ":" + index,
                          ) ?? Effect.fail(err("Core actions unavailable")))
                        : resolved.type === "points"
                          ? (dependencies.pointsActions?.execute(
                              resolved.operation,
                              run.automationId,
                              dependencies.inlineOperation?.parentRunId ??
                                run.id,
                            ) ?? Effect.fail(err("Points unavailable")))
                          : resolved.type === "core-control"
                            ? (dependencies.coreControls?.execute(
                                resolved.operation,
                                dependencies.inlineOperation?.parentRunId ??
                                  run.id,
                              ) ??
                              Effect.fail(err("Core controls unavailable")))
                            : resolved.type === "core-desktop" &&
                                dependencies.coreDesktop !== "isolated"
                              ? (dependencies.coreDesktop?.execute(
                                  resolved.operation,
                                  run.developerOperation
                                    ? undefined
                                    : {
                                        actionId: run.automationId,
                                        revision: run.revision,
                                        sourceId:
                                          run.sources?.[index]?.automationId ??
                                          run.automationId,
                                      },
                                ) ??
                                Effect.fail(
                                  err("Desktop operations unavailable"),
                                ))
                              : resolved.type === "quote"
                                ? quoteActions.execute(
                                    resolved.operation,
                                    run.input,
                                    run.automationId,
                                  )
                                : actions.execute(
                                    resolved,
                                    `${run.id}:${index}`,
                                    run.input,
                                  )
                    ).pipe(
                      Effect.timeout(
                        step.type === "audio"
                          ? 185000
                          : resolved.type === "core-desktop" &&
                              "timeoutMs" in resolved.operation
                            ? resolved.operation.timeoutMs + 5000
                            : 20000,
                      ),
                      Effect.map((result) => ({
                        completed: true as const,
                        result,
                      })),
                    ),
                    Deferred.await(cancelSignal).pipe(
                      Effect.map(() => ({ completed: false as const })),
                    ),
                  );
                  if (!outcome.completed) {
                    yield* logStep(
                      run.id,
                      index,
                      step.type,
                      step.type === "obs-read" ? "cancelled" : "unknown",
                      step.type === "obs-read"
                        ? "Production read cancelled. No state was changed."
                        : "Cancelled after dispatch; the external effect may have occurred",
                      details,
                    );
                    return "cancelled" as const;
                  }
                  details = {
                    ...details,
                    output: context.capture(step.output, outcome.result),
                  };
                }
                break;
              }
              default:
                return unreachable(step);
            }
            if (step.type === "calculate") context.reserveTrace(details);
            yield* logStep(
              run.id,
              index,
              step.type,
              run.dryRun ? "planned" : "complete",
              message,
              details,
            );
            if (hasOwnedOutcome(step) && (yield* cancelled(run.id)))
              return "cancelled" as const;
            return "next" as const;
          }).pipe(
            Effect.catchDefect((error) =>
              error instanceof AutomationValueError
                ? Effect.fail(err(error.message, 422))
                : error instanceof RequestError ||
                    error instanceof OperationError
                  ? Effect.fail(error)
                  : Schema.isSchemaError(error)
                    ? Effect.fail(err(error.message, 422))
                    : Effect.die(error),
            ),
          ),
        );
        if (Exit.isFailure(executed)) {
          if (
            Cause.hasInterrupts(executed.cause) ||
            Cause.hasDies(executed.cause)
          )
            return yield* Effect.failCause(executed.cause);
          const cancellationRequested = yield* cancelled(run.id);
          if (cancellationRequested && !hasOwnedOutcome(step)) {
            yield* finish(run.id, "cancelled");
            return;
          }
          const failure = categorizeAutomationFailure(
            Cause.squash(executed.cause),
            externalAttempted,
          );
          yield* logStep(
            run.id,
            instructionIndex,
            step.type,
            cancellationRequested && !mayHaveExternalEffect(step)
              ? "cancelled"
              : failure.outcome === "unknown"
                ? "unknown"
                : "failed",
            failure.message,
            {
              ...details,
              ...(failure.progress ? { progress: failure.progress } : {}),
            },
          );
          if (cancellationRequested) {
            yield* finish(run.id, "cancelled");
            return;
          }
          const target = context.catchFailure(failure);
          if (target === undefined) {
            yield* finish(run.id, "failed", failure.message);
            return;
          }
          for (let skipped = instructionIndex + 1; skipped < target; skipped++)
            yield* logStep(
              run.id,
              skipped,
              run.steps[skipped].type,
              "skipped",
              "Skipped after handled failure",
            );
          index = target - 1;
          continue;
        }
        // Settle outside the step's failure handler. A storage outage must
        // never turn a completed stop into another executable branch.
        switch (executed.value) {
          case "next":
            continue;
          case "waiting":
            return;
          case "cancelled":
            return yield* finish(run.id, "cancelled");
          case "stop":
          case "condition":
            return yield* finish(
              run.id,
              "completed",
              "",
              executed.value,
              context.result(),
              context.broadcastDependency,
            );
          default:
            return unreachable(executed.value);
        }
      }
      yield* finish(
        run.id,
        (yield* cancelled(run.id)) ? "cancelled" : "completed",
        "",
        "finished",
        literalOperation
          ? Object.fromEntries(
              Object.entries(context.snapshot().frames[0].results).map(
                ([key, value]) => [key.slice("result.".length), value],
              ),
            )
          : context.result(),
        context.broadcastDependency,
      );
    }),
  ).pipe(
    Effect.catchCause((cause) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          const interrupted = Cause.hasInterrupts(cause);
          // Exhausted terminal writes already report recovery guidance. Do
          // not overwrite a successful action with a second, failed outcome.
          const failure = Cause.squash(cause);
          if (!interrupted && failure instanceof TerminalWriteError)
            return yield* Effect.fail(failure);
          const latest = yield* workflow(getRun(run.id));
          const requested = latest?.cancelRequested ?? false;
          const pending = latest?.log.find((l) => l.status === "running");
          const error = interrupted
            ? pending?.type === "obs-read"
              ? "Production read interrupted. No state was changed."
              : "Execution interrupted; an external effect may have occurred. No automatic retry."
            : String(failure).slice(0, 1600);
          if (pending)
            yield* logStep(
              run.id,
              pending.index,
              pending.type,
              mayHaveExternalEffect(run.steps[pending.index])
                ? "unknown"
                : requested
                  ? "cancelled"
                  : "failed",
              error,
            );
          yield* finish(
            run.id,
            requested ? "cancelled" : interrupted ? "interrupted" : "failed",
            error,
          );
        }),
      ),
    ),
  );
}

/** Interpret a single catalog call in the parent fiber; only the parent's broker owns durable receipts. */
function executeInlineOperation({
  run,
  operation,
  identity,
  index,
  context,
  cancelSignal,
  cancellation,
  dependencies,
  prepared,
}: {
  run: AutomationRun;
  operation: AutomationStep;
  identity: string;
  index: number;
  context: AutomationContextSnapshot;
  cancelSignal: Deferred.Deferred<void>;
  cancellation: AbortSignal;
  dependencies: Parameters<typeof executeAutomation>[2];
  prepared: NonNullable<
    Parameters<typeof executeAutomation>[2]["inlineOperation"]
  >["prepared"];
}): Workflow<AutomationRuntimeFields> {
  return workflow(
    Effect.gen(function* () {
      let outcome:
        | {
            status: Parameters<AutomationRunStore["finish"]>[1];
            error: string;
            result: AutomationRuntimeFields;
          }
        | undefined;
      let nestedLogs: AutomationRun["log"][number][] = [];
      let unknown = false;
      let progress: AutomationRun["log"][number]["progress"];
      const nested: AutomationRun = {
        ...run,
        status: "running",
        startedAt: run.startedAt ?? run.createdAt,
        id: identity,
        steps: [operation],
        sources: run.sources?.slice(index, index + 1),
        log: [],
        checkpoint: undefined,
        arguments: {},
        developerOperation: undefined,
      };
      yield* executeAutomation(nested, cancelSignal, {
        ...dependencies,
        preview: undefined,
        inlineOperation: {
          parentRunId: run.id,
          prepared,
        },
        signal: dependencies.signal
          ? (_nested, _index, signalStep) =>
              workflow(
                Effect.gen(function* () {
                  const identityOptions = {
                    inlineIdentity: identity,
                  };
                  return yield* Effect.ensuring(
                    Effect.gen(function* () {
                      for (;;) {
                        if (
                          cancellation.aborted ||
                          (yield* dependencies.runStore.cancelled(run.id))
                        )
                          throw err("Script cancelled", 409);
                        const result = yield* dependencies.signal!(
                          run,
                          index,
                          signalStep,
                          context,
                          identityOptions,
                        );
                        if (result.type !== "waiting") return result;
                        yield* Effect.sleep(25);
                      }
                    }),
                    dependencies.signal!(run, index, signalStep, context, {
                      ...identityOptions,
                      cleanup: true,
                    }).pipe(Effect.asVoid, Effect.orDie),
                  );
                }),
              )
          : undefined,
        runStore: {
          getRun: () =>
            Effect.succeed({
              ...nested,
              log: nestedLogs,
            }),
          cancelled: () =>
            workflow(
              dependencies.runStore
                .cancelled(run.id)
                .pipe(Effect.map((value) => value || cancellation.aborted)),
            ),
          logStep: (_id, index, type, status, message, details) =>
            workflow(
              Effect.sync(() => {
                nestedLogs = [
                  {
                    ...details,
                    index,
                    type,
                    status,
                    message,
                    at: Date.now(),
                  },
                ];
                if (status === "unknown") unknown = true;
                progress = details?.progress ?? progress;
              }),
            ),
          finish: (_id, status, error, _reason, result = {}) =>
            workflow(
              Effect.sync(() => {
                outcome = { status, error: error ?? "", result };
              }),
            ),
        },
      });
      // Parent cancellation cannot erase an operation acknowledgement already journaled by its owner.
      const acknowledged = nestedLogs.at(-1);
      if (
        outcome?.status !== "completed" &&
        acknowledged?.status === "complete"
      )
        return acknowledged.output ?? {};
      if (!outcome || outcome.status !== "completed")
        throw new CategorizedAutomationFailure(
          unknown ? "unknown" : "failure",
          outcome?.error || "Operation cancelled",
          progress,
        );
      return outcome.result;
    }),
  );
}
