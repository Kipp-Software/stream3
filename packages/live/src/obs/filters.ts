import * as Schema from "effect/Schema";
import { EngineRequestError } from "./client.ts";
import type {
  AutomationObsOperation,
  AutomationMutationProgress,
  ObsFilterPlan,
} from "@stream3/contracts";
import { obsFilterPlanResult } from "@stream3/contracts";
import { ObsAutomationError } from "./automation-command.ts";
import type { ObsRequests } from "./client.ts";

type Operation = Extract<
  AutomationObsOperation,
  { type: "filter-state" | "hide-filters" | "random-filter-state" }
>;
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const scenes = Schema.Struct({
  scenes: Schema.Array(
    Schema.Struct({ sceneName: text(2000), sceneUuid: text(200) }),
  ).check(Schema.isMaxLength(1000)),
});
const children = Schema.Struct({
  sceneItems: Schema.Array(
    Schema.Struct({ sourceName: text(2000), sourceUuid: text(200) }),
  ).check(Schema.isMaxLength(256)),
});
const filter = Schema.Struct({
  filterName: text(2000),
  filterKind: text(200),
  filterEnabled: Schema.Boolean,
});
const list = Schema.Struct({
  filters: Schema.Array(filter).check(Schema.isMaxLength(256)),
});
const currentFilter = Schema.Struct({
  filterKind: text(200),
  filterEnabled: Schema.Boolean,
});
function fail(message: string): never {
  throw new ObsAutomationError("failure", message);
}
export type FilterState = {
  progress: {
    -readonly [
      K in keyof AutomationMutationProgress
    ]: AutomationMutationProgress[K];
  };
  completed: boolean;
  plan?: ObsFilterPlan;
};
export function filterState(): FilterState {
  return {
    completed: false,
    progress: {
      selected_count: 0,
      acknowledged_count: 0,
      rejected_count: 0,
      uncertain_count: 0,
      unattempted_count: 0,
    },
  };
}
export function filterResult(state: FilterState) {
  if (!state.plan) throw new Error("Filter preparation has not completed");
  return obsFilterPlanResult(state.plan);
}
export async function applyObsFilters(
  client: ObsRequests,
  operation: Operation,
  check: () => void,
  state: FilterState,
  prepare?: (plan: ObsFilterPlan) => Promise<void>,
  selectionDraw?: number,
) {
  const random = operation.type === "random-filter-state";
  if (
    random &&
    (selectionDraw === undefined ||
      !Number.isFinite(selectionDraw) ||
      selectionDraw < 0 ||
      selectionDraw >= 1)
  )
    fail(
      "Random filter selection requires a pinned draw between zero and one.",
    );
  if (!prepare) fail("Filters require a persisted preparation boundary.");
  const available = Schema.decodeUnknownSync(scenes)(
    await client.call("GetSceneList"),
  );
  check();
  const matching = available.scenes.filter(
    (scene) => scene.sceneName === operation.target.scene,
  );
  if (matching.length !== 1)
    fail("Select an available, unambiguous scene before changing filters.");
  let sourceUuid = matching[0].sceneUuid;
  let sourceName = matching[0].sceneName;
  if (operation.target.type === "source") {
    const name = operation.target.name;
    const items = Schema.decodeUnknownSync(children)(
      await client.call("GetSceneItemList", { sceneUuid: sourceUuid }),
    );
    check();
    const matchingItems = items.sceneItems.filter(
      (item) => item.sourceName === name,
    );
    if (
      !matchingItems.length ||
      new Set(matchingItems.map((item) => item.sourceUuid)).size !== 1
    )
      fail(
        "Select a direct source with one unambiguous identity in the selected scene.",
      );
    sourceUuid = matchingItems[0].sourceUuid;
    sourceName = matchingItems[0].sourceName;
  }
  const filters = Schema.decodeUnknownSync(list)(
    await client.call("GetSourceFilterList", { sourceUuid }),
  ).filters;
  check();
  if (new Set(filters.map((item) => item.filterName)).size !== filters.length)
    fail(
      "The production engine returned duplicate filter names. Refresh the source before retrying.",
    );
  const ordered = random
    ? [...filters].sort((a, b) =>
        a.filterName < b.filterName ? -1 : a.filterName > b.filterName ? 1 : 0,
      )
    : filters;
  const selected = random
    ? ordered.length
      ? [ordered[Math.floor(selectionDraw! * ordered.length)]]
      : []
    : operation.type === "filter-state"
      ? filters.filter((item) => item.filterName === operation.filter)
      : filters.filter((item) => item.filterEnabled);
  if (operation.type === "filter-state" && selected.length !== 1)
    fail("Select an available filter on the selected source.");
  const selection = {
    source_uuid: sourceUuid,
    source_name: sourceName,
    filters: selected.map((item) => ({
      filter_name: item.filterName,
      filter_kind: item.filterKind,
      observed_enabled: item.filterEnabled,
      desired_enabled:
        operation.type === "hide-filters"
          ? false
          : operation.state === "toggle"
            ? !item.filterEnabled
            : operation.state === "enabled",
    })),
  };
  const plan: ObsFilterPlan = random
    ? {
        ...selection,
        kind: "filters",
        mode: "random",
        selection_draw: selectionDraw!,
      }
    : {
        ...selection,
        kind: "filters",
        mode: operation.type === "filter-state" ? "single" : "all",
      };
  state.plan = plan;
  const writes = plan.filters.filter(
    (item) => item.observed_enabled !== item.desired_enabled,
  );
  state.progress.selected_count = writes.length;
  state.progress.unattempted_count = writes.length;
  await prepare({
    ...plan,
    filters: plan.filters.map((item) => ({ ...item })),
  });
  check();
  for (const item of writes) {
    const current = Schema.decodeUnknownSync(currentFilter)(
      await client.call("GetSourceFilter", {
        sourceUuid,
        filterName: item.filter_name,
      }),
    );
    check();
    if (current.filterKind !== item.filter_kind)
      fail(
        "A selected filter changed kind after preparation. Inspect the acknowledged changes before retrying.",
      );
    try {
      await client.call(
        "SetSourceFilterEnabled",
        {
          sourceUuid,
          filterName: item.filter_name,
          filterEnabled: item.desired_enabled,
        },
        () => {
          check();
          state.progress.unattempted_count--;
          state.progress.uncertain_count = 1;
        },
      );
    } catch (error) {
      if (
        error instanceof EngineRequestError &&
        error.code >= 200 &&
        error.code < 1000 &&
        state.progress.uncertain_count === 1
      ) {
        state.progress.uncertain_count = 0;
        state.progress.rejected_count++;
      }
      throw error;
    }
    state.progress.uncertain_count = 0;
    state.progress.acknowledged_count++;
    if (state.progress.acknowledged_count === state.progress.selected_count)
      state.completed = true;
    else check();
  }
  state.completed = true;
  return filterResult(state);
}
