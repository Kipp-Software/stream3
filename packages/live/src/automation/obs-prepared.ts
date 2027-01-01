import * as Cause from "effect/Cause";
import { RequestError } from "@stream3/workflows/errors";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import {
  ObsPreparedPlanSchema,
  obsPreparedPlanResult,
  type ObsPreparedPlan,
  type AutomationFields,
  type AutomationObsOperation,
} from "@stream3/contracts";
import { workflow, external } from "@stream3/workflows";
import { ObsAutomationError } from "../obs/automation-command.ts";
import type { AutomationActions } from "./actions.ts";

type Observation = NonNullable<
  Parameters<Effect.Success<typeof AutomationActions>["execute"]>[4]
>;
/** One scoped prepared-plan permit. The controller retains its slot until this permit and pending engine calls settle. */
export function observeObsPreparation(
  operation:
    | "hide-sources"
    | "random-source-visible"
    | "filter-state"
    | "random-filter-state"
    | "hide-filters"
    | Extract<
        AutomationObsOperation,
        { type: "mute" | "source" | "input-text" | "input-url" | "input-file" }
      >,
  start: (
    prepare: (plan: ObsPreparedPlan) => Promise<void>,
    signal: AbortSignal,
  ) => Promise<AutomationFields | void>,
  observation: Observation | undefined,
  cancellation?: AbortSignal,
) {
  return workflow(
    Effect.scoped(
      Effect.gen(function* () {
        if (!observation)
          return yield* Effect.fail(
            new ObsAutomationError(
              "failure",
              "Prepared source tracing is unavailable.",
            ),
          );
        if (
          (operation === "random-source-visible" ||
            operation === "random-filter-state") !==
          (observation.selectionDraw !== undefined)
        )
          return yield* Effect.fail(
            new ObsAutomationError(
              "failure",
              "Source preparation requires the operation's pinned selection draw.",
            ),
          );
        const ready = yield* Deferred.make<ObsPreparedPlan>();
        const controller = new AbortController();
        let offered = false;
        let settled = false;
        let resolvePermit: (() => void) | undefined;
        let rejectPermit: ((reason: unknown) => void) | undefined;
        const refuse = (reason?: unknown) => {
          if (settled) return;
          settled = true;
          rejectPermit?.(
            new ObsAutomationError(
              "failure",
              reason instanceof RequestError
                ? reason.message.slice(0, 1600)
                : "Could not save the preparation record. No source writes were started.",
            ),
          );
        };
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            refuse();
            controller.abort();
          }),
        );
        let workFinished = false;
        const work = Promise.resolve().then(() =>
          start(
            (value) => {
              if (offered || settled)
                return Promise.reject(
                  new ObsAutomationError(
                    "failure",
                    "Source preparation is no longer available.",
                  ),
                );
              offered = true;
              const plan = Schema.decodeUnknownSync(ObsPreparedPlanSchema)(
                value,
              );
              if (
                typeof operation !== "string" &&
                (operation.type === "input-text" ||
                  operation.type === "input-url" ||
                  operation.type === "input-file")
              ) {
                const kinds =
                  operation.type === "input-text"
                    ? [
                        "text_gdiplus",
                        "text_gdiplus_v2",
                        "text_ft2_source",
                        "text_ft2_source_v2",
                      ]
                    : operation.type === "input-url"
                      ? ["browser_source"]
                      : ["image_source", "ffmpeg_source"];
                if (
                  !("kind" in plan) ||
                  plan.kind !== "input-settings" ||
                  plan.operation !== operation.type ||
                  plan.source_name !== operation.name ||
                  plan.placement?.container_name !== operation.scene ||
                  !kinds.includes(plan.input_kind) ||
                  (plan.image !== undefined) !==
                    (operation.type === "input-file" &&
                      plan.input_kind === "image_source" &&
                      /^https?:/i.test(operation.path.trim()))
                )
                  throw new ObsAutomationError(
                    "failure",
                    "Prepared input settings target does not match the requested operation.",
                  );
              } else if (typeof operation !== "string") {
                if (
                  !("kind" in plan) ||
                  plan.kind !==
                    (operation.type === "mute" ? "mute-state" : "source-state")
                )
                  throw new ObsAutomationError(
                    "failure",
                    "Prepared state plan does not match the requested operation.",
                  );
                const requested =
                  operation.type === "mute"
                    ? operation.value
                    : operation.visible;
                if (
                  plan.source_name !== operation.name ||
                  plan.placement?.container_name !== operation.scene ||
                  plan.desired !==
                    (requested === "toggle" ? !plan.initial : requested)
                )
                  throw new ObsAutomationError(
                    "failure",
                    "Prepared state target or decision does not match the requested operation.",
                  );
              } else if (
                operation === "random-filter-state" ||
                operation === "filter-state" ||
                operation === "hide-filters"
              ) {
                if (
                  !("kind" in plan) ||
                  plan.kind !== "filters" ||
                  plan.mode !==
                    (operation === "filter-state"
                      ? "single"
                      : operation === "random-filter-state"
                        ? "random"
                        : "all")
                )
                  throw new ObsAutomationError(
                    "failure",
                    "Prepared filter plan does not match the requested operation.",
                  );
              } else if ("kind" in plan)
                throw new ObsAutomationError(
                  "failure",
                  "Prepared source visibility plan has the wrong target kind.",
                );
              if (
                ("kind" in plan
                  ? plan.kind === "filters" && plan.mode === "random"
                    ? plan.selection_draw
                    : undefined
                  : plan.selection_draw) !== observation.selectionDraw
              )
                throw new ObsAutomationError(
                  "failure",
                  "Prepared visibility selection does not match the pinned draw.",
                );
              const permit = new Promise<void>((resolve, reject) => {
                resolvePermit = resolve;
                rejectPermit = reject;
              });
              // Callback completion publishes data only; it does not execute an Effect/runtime.
              Deferred.doneUnsafe(ready, Effect.succeed(plan));
              return permit;
            },
            cancellation
              ? AbortSignal.any([controller.signal, cancellation])
              : controller.signal,
          ),
        );
        // Both branches await this single owner invocation; rejection is observed immediately.
        void work.then(
          () => {
            workFinished = true;
          },
          () => {
            workFinished = true;
          },
        );
        const outcome = external(() => work);
        const observe = Effect.gen(function* () {
          const plan = yield* Deferred.await(ready);
          const recorded = yield* Effect.exit(
            observation.prepared(plan, obsPreparedPlanResult(plan)),
          );
          if (Exit.isSuccess(recorded)) {
            if (
              workFinished ||
              cancellation?.aborted ||
              controller.signal.aborted
            )
              refuse();
            else if (!settled) {
              settled = true;
              resolvePermit?.();
            }
          } else refuse(Cause.squash(recorded.cause));
          return yield* outcome;
        }).pipe(
          Effect.ensuring(Effect.sync(() => refuse())),
          Effect.interruptible,
        );
        // raceFirst awaits observer interruption/finalizers. A stalled uninterruptible DB commit
        // can delay return beyond the provider deadline; the permit/slot remain owned meanwhile.
        return yield* Effect.raceFirst(observe, outcome);
      }),
    ),
  );
}
