import {
  applyObsInputSettings,
  type ObsImagePreparation,
} from "./input-settings.ts";
import { ObsImageStoreError, type ObsImageStore } from "./image-store.ts";
import { applyObsSourceState } from "./source-state.ts";
import { applyObsFilters, filterState, filterResult } from "./filters.ts";
import {
  applyObsVisibility,
  visibilityState,
  visibilityResult,
} from "./visibility.ts";
import { prepareTransform } from "./relative-transform.ts";
import { prepareColorSettings, packedObsRgba } from "./color-source.ts";
import * as Schema from "effect/Schema";
import { EngineRequestError } from "./client.ts";
import type {
  AutomationObsOperation,
  AutomationFields,
  ObsPreparedPlan,
  ObsVisibilityPlan,
  ObsFilterPlan,
  ObsStatePlan,
  ObsInputSettingsPlan,
} from "@stream3/contracts";
import { ObsAutomationError } from "./automation-command.ts";
import type { ObsRequests } from "./client.ts";

type Operation = Extract<
  AutomationObsOperation,
  {
    type:
      | "input-text"
      | "input-url"
      | "input-file"
      | "mute"
      | "source"
      | "transform"
      | "flip"
      | "rotate"
      | "color-source"
      | "hide-sources"
      | "random-source-visible"
      | "filter"
      | "filter-state"
      | "hide-filters"
      | "random-filter-state";
  }
>;
const itemId = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);

type SourceArgs<P = ObsPreparedPlan> = [
  checkConnection: () => void,
  cancellation?: AbortSignal,
  prepare?: (plan: P) => Promise<void>,
  selectionDraw?: number,
  manualMute?: boolean,
];

/** One actual read/modify/write chain per controller; cancellation never releases unfinished work. */
export class ObsSourceCommands {
  private busy = false;
  constructor(
    private readonly client: ObsRequests,
    private readonly images?: ObsImageStore,
    private readonly imageFetcher?: typeof fetch,
    private readonly production: "native" | "external" = "native",
  ) {}

  /** Destructive image management shares the entire source lease, not just the transfer engine slot. */
  async manageImageStore<T>(
    work: (signal: AbortSignal, confirmed: (value: T) => void) => Promise<T>,
    cancellation?: AbortSignal,
  ): Promise<T> {
    if (this.busy)
      throw new ObsImageStoreError(
        "busy",
        "A source change is still finishing. Wait before managing images.",
      );
    this.busy = true;
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), 30000);
    const signal = AbortSignal.any([
      deadline.signal,
      ...(cancellation ? [cancellation] : []),
    ]);
    let abort = () => {};
    let confirmed: { value: T } | undefined;
    const actual = (async () => {
      signal.throwIfAborted();
      return await work(signal, (value) => {
        confirmed = { value };
      });
    })().finally(() => {
      this.busy = false;
      clearTimeout(timer);
    });
    try {
      return await Promise.race([
        actual,
        new Promise<never>((_, reject) => {
          abort = () =>
            reject(
              new ObsImageStoreError(
                "cancelled",
                "Image management ended. Refresh its status before retrying.",
              ),
            );
          signal.addEventListener("abort", abort, { once: true });
          if (signal.aborted) abort();
        }),
      ]);
    } catch (error) {
      if (confirmed) return confirmed.value;
      throw error;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }

  execute(
    operation: Extract<
      Operation,
      { type: "hide-sources" | "random-source-visible" }
    >,
    ...args: SourceArgs<ObsVisibilityPlan>
  ): Promise<AutomationFields>;
  execute(
    operation: Exclude<Operation, { type: "filter" }>,
    ...args: SourceArgs
  ): Promise<AutomationFields>;
  execute(
    operation: Extract<Operation, { type: "filter" }>,
    ...args: SourceArgs
  ): Promise<void>;
  execute(
    operation: Operation,
    ...args: SourceArgs
  ): Promise<AutomationFields | void>;
  async execute(
    operation: Operation,
    checkConnection: () => void,
    cancellation?: AbortSignal,
    prepare?:
      | ((plan: ObsVisibilityPlan) => Promise<void>)
      | ((plan: ObsFilterPlan) => Promise<void>)
      | ((plan: ObsStatePlan) => Promise<void>)
      | ((plan: ObsInputSettingsPlan) => Promise<void>),
    selectionDraw?: number,
    manualMute = false,
  ): Promise<AutomationFields | void> {
    if (this.busy)
      throw new ObsAutomationError(
        "failure",
        "A source change is still finishing. Wait before retrying.",
      );
    const deadline = new AbortController();
    const started = performance.now();
    let timer = setTimeout(
      () => deadline.abort(new Error("Production request deadline exceeded")),
      8000,
    );
    const extendImageBudget = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => deadline.abort(new Error("Image preparation deadline exceeded")),
        Math.max(0, 60000 - (performance.now() - started)),
      );
    };
    const signal = AbortSignal.any([
      deadline.signal,
      ...(cancellation ? [cancellation] : []),
    ]);
    const check = () => {
      signal.throwIfAborted();
      checkConnection();
    };
    const visibility =
      operation.type === "hide-sources" ||
      operation.type === "random-source-visible"
        ? visibilityState()
        : undefined;
    const filters =
      operation.type === "filter-state" ||
      operation.type === "hide-filters" ||
      operation.type === "random-filter-state"
        ? filterState()
        : undefined;
    const imageState: ObsImagePreparation = { phase: "none" };
    let attempted = false;
    let acknowledged = false;
    let rejected = false;
    let completedState: AutomationFields | undefined;
    const result: AutomationFields | void =
      operation.type === "filter"
        ? undefined
        : operation.type === "transform"
          ? { confirmed: true }
          : { acknowledged: true };
    this.busy = true;
    const work = (async () => {
      try {
        check();
        if (
          operation.type === "input-text" ||
          operation.type === "input-url" ||
          operation.type === "input-file"
        )
          return await applyObsInputSettings(
            this.client,
            this.production,
            operation,
            check,
            () => {
              check();
              attempted = true;
            },
            (value) => {
              completedState = value;
            },
            () => {
              rejected = true;
            },
            prepare as
              | ((plan: ObsInputSettingsPlan) => Promise<void>)
              | undefined,
            this.images
              ? {
                  store: this.images,
                  fetcher: this.imageFetcher,
                  signal,
                  state: imageState,
                  extendBudget: extendImageBudget,
                }
              : undefined,
          );
        if (operation.type === "mute" || operation.type === "source")
          return await applyObsSourceState(
            this.client,
            operation,
            check,
            () => {
              check();
              attempted = true;
            },
            (value) => {
              completedState = value;
            },
            () => {
              rejected = true;
            },
            prepare as ((plan: ObsStatePlan) => Promise<void>) | undefined,
            manualMute,
          );
        if (
          operation.type === "hide-sources" ||
          operation.type === "random-source-visible"
        )
          return await applyObsVisibility(
            this.client,
            operation,
            check,
            visibility!,
            prepare as ((plan: ObsVisibilityPlan) => Promise<void>) | undefined,
            selectionDraw,
          );
        if (
          operation.type === "filter-state" ||
          operation.type === "hide-filters" ||
          operation.type === "random-filter-state"
        )
          return await applyObsFilters(
            this.client,
            operation,
            check,
            filters!,
            prepare as ((plan: ObsFilterPlan) => Promise<void>) | undefined,
            selectionDraw,
          );
        if (operation.type === "filter") {
          await this.client.call(
            "SetSourceFilterEnabled",
            {
              sourceName: operation.name,
              filterName: operation.filter,
              filterEnabled: operation.enabled,
            },
            () => {
              check();
              attempted = true;
            },
          );
          acknowledged = true;
          return;
        }
        const packedColor =
          operation.type === "color-source"
            ? packedObsRgba(operation.color)
            : undefined;
        const item = await this.client.call("GetSceneItemId", {
          sceneName: operation.scene,
          sourceName: operation.name,
        });
        check();
        const sceneItemId = Schema.decodeUnknownSync(itemId)(item.sceneItemId);
        const onAttempt = () => {
          check();
          attempted = true;
        };
        if (operation.type === "color-source") {
          const settings = await prepareColorSettings(
            this.client,
            operation,
            sceneItemId,
            packedColor!,
            check,
          );
          check();
          await this.client.call("SetInputSettings", settings, onAttempt);
        } else {
          const transform = await prepareTransform(
            this.client,
            operation,
            sceneItemId,
            check,
          );
          check();
          await this.client.call("SetSceneItemTransform", transform, onAttempt);
        }
        acknowledged = true;
        return result;
      } catch (error) {
        rejected ||=
          error instanceof EngineRequestError &&
          error.code >= 200 &&
          error.code < 1000;
        throw error;
      } finally {
        this.busy = false;
      }
    })();
    let abort!: () => void;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_resolve, reject) => {
          abort = () => reject(signal.reason);
          signal.addEventListener("abort", abort, { once: true });
          if (signal.aborted) abort();
        }),
      ]);
    } catch (error) {
      if (completedState) return completedState;
      if (filters) {
        if (filters.completed) return filterResult(filters);
        const progress = { ...filters.progress };
        const unknown = progress.uncertain_count > 0;
        const detail =
          error instanceof ObsAutomationError
            ? error.message
            : unknown
              ? "The production engine did not confirm the current filter write."
              : "Filter change stopped. Check the selected source and connection.";
        throw new ObsAutomationError(
          unknown ? "unknown" : "failure",
          `${detail} Selected ${progress.selected_count}; acknowledged ${progress.acknowledged_count}; rejected ${progress.rejected_count}; uncertain ${progress.uncertain_count}; unattempted ${progress.unattempted_count}. No automatic retry was performed.`,
          progress,
        );
      }
      if (visibility) {
        if (visibility.completed) return visibilityResult(visibility);
        const progress = { ...visibility.progress };
        const unknown = progress.uncertain_count > 0;
        const detail =
          error instanceof ObsAutomationError
            ? error.message
            : unknown
              ? "The production engine did not confirm the current visibility write."
              : "Visibility change stopped. Check the selected container and connection.";
        throw new ObsAutomationError(
          unknown ? "unknown" : "failure",
          `${detail} Selected ${progress.selected_count}; acknowledged ${progress.acknowledged_count}; rejected ${progress.rejected_count}; uncertain ${progress.uncertain_count}; unattempted ${progress.unattempted_count}. No automatic retry was performed.`,
          progress,
        );
      }
      if (acknowledged) return result;
      if (imageState.phase !== "none") {
        const retained = imageState.phase === "imported";
        const knownRejection =
          rejected ||
          (error instanceof ObsAutomationError &&
            error.outcome === "failure") ||
          (error instanceof ObsImageStoreError &&
            ![
              "transport",
              "invalid-response",
              "cancelled",
              "connection",
            ].includes(error.code));
        const unknown = !knownRejection && (attempted || !retained);
        const detail =
          error instanceof ObsAutomationError ||
          error instanceof ObsImageStoreError
            ? error.message
            : attempted
              ? "The production engine did not confirm the image source assignment."
              : "The image operation ended before source assignment.";
        throw new ObsAutomationError(
          unknown ? "unknown" : "failure",
          `${detail} ${retained ? "The managed image remains in managed storage." : "A managed image or temporary transfer may remain in managed storage."} ${attempted ? "Check the production engine before retrying." : "No source settings were sent."} No automatic retry or deletion was performed.`,
        );
      }
      if (error instanceof ObsAutomationError) throw error;
      if (
        rejected ||
        (error instanceof EngineRequestError &&
          error.code >= 200 &&
          error.code < 1000)
      )
        throw new ObsAutomationError(
          "failure",
          "The production engine rejected the source change. Check the selected scene, source and values.",
        );
      throw new ObsAutomationError(
        attempted ? "unknown" : "failure",
        attempted
          ? "The production engine did not confirm the source change. Check the production engine before retrying."
          : signal.aborted
            ? "Source change cancelled before mutation."
            : "Source change is unavailable. Check the connection, selected source and supported requests.",
      );
    } finally {
      clearTimeout(timer);
      if (abort) signal.removeEventListener("abort", abort);
    }
  }
}
