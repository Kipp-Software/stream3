import * as Schema from "effect/Schema";
import { EngineRequestError } from "./client.ts";
import type {
  AutomationMutationProgress,
  ObsVisibilityPlan,
  AutomationObsOperation,
  AutomationFields,
} from "@stream3/contracts";
import { ObsAutomationError } from "./automation-command.ts";
import type { ObsRequests } from "./client.ts";

type Operation = Extract<
  AutomationObsOperation,
  { type: "hide-sources" | "random-source-visible" }
>;
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const id = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const scenes = Schema.Struct({
  scenes: Schema.Array(
    Schema.Struct({ sceneName: text(2000), sceneUuid: text(200) }),
  ).check(Schema.isMaxLength(1000)),
});
const items = Schema.Struct({
  sceneItems: Schema.Array(
    Schema.Struct({
      sceneItemId: id,
      sourceUuid: text(200),
      sourceName: text(2000),
      sceneItemEnabled: Schema.Boolean,
      isGroup: Schema.optional(Schema.NullOr(Schema.Boolean)),
    }),
  ).check(Schema.isMaxLength(256)),
});
const source = Schema.Struct({ sourceUuid: text(200) });
function fail(message: string): never {
  throw new ObsAutomationError("failure", message);
}
function list(value: unknown) {
  const result = Schema.decodeUnknownSync(items)(value).sceneItems;
  if (new Set(result.map((item) => item.sceneItemId)).size !== result.length)
    fail(
      "The production engine returned duplicate scene item identities. Refresh the selected container before retrying.",
    );
  return result;
}
/** Only this actual execution mutates progress; callers snapshot it when their bounded await ends. */
export type VisibilityState = {
  progress: {
    -readonly [
      K in keyof AutomationMutationProgress
    ]: AutomationMutationProgress[K];
  };
  completed: boolean;
  selection?: ObsVisibilityPlan["items"][number] | null;
};
export function visibilityState(): VisibilityState {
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
export function visibilityResult(state: VisibilityState): AutomationFields {
  return {
    changed: state.progress.acknowledged_count > 0,
    ...state.progress,
    ...(state.selection !== undefined
      ? {
          selected_source_name: state.selection?.source_name ?? null,
          selected_source_uuid: state.selection?.source_uuid ?? null,
          selected_scene_item_id: state.selection?.scene_item_id ?? null,
        }
      : {}),
  };
}
export async function applyObsVisibility(
  client: ObsRequests,
  operation: Operation,
  check: () => void,
  state: VisibilityState,
  prepare?: (plan: ObsVisibilityPlan) => Promise<void>,
  selectionDraw?: number,
): Promise<AutomationFields> {
  const random = operation.type === "random-source-visible";
  if (
    random &&
    (selectionDraw === undefined ||
      !Number.isFinite(selectionDraw) ||
      selectionDraw < 0 ||
      selectionDraw >= 1)
  )
    fail("Random visibility requires a pinned draw between zero and one.");
  if (random) state.selection = null;
  if (!prepare) fail("Visibility requires a persisted preparation boundary.");
  const sceneList = Schema.decodeUnknownSync(scenes)(
    await client.call("GetSceneList"),
  );
  check();
  const matches = sceneList.scenes.filter(
    (scene) => scene.sceneName === operation.target.scene,
  );
  if (matches.length !== 1)
    fail(
      "Select an available, unambiguous scene before changing source visibility.",
    );
  let containerUuid = matches[0].sceneUuid;
  let children = list(
    await client.call("GetSceneItemList", { sceneUuid: containerUuid }),
  );
  check();
  if (operation.target.type === "group") {
    const groupName = operation.target.group;
    const groups = children.filter(
      (item) => item.sourceName === groupName && item.isGroup === true,
    );
    if (groups.length !== 1)
      fail(
        "Select one direct group placement in the selected scene. Duplicate group placements are ambiguous.",
      );
    containerUuid = groups[0].sourceUuid;
    children = list(
      await client.call("GetGroupSceneItemList", { sceneUuid: containerUuid }),
    );
    check();
  }
  const eligible = children
    .filter((item) => (random ? !item.sceneItemEnabled : item.sceneItemEnabled))
    .sort((a, b) => a.sceneItemId - b.sceneItemId);
  const selected = random
    ? eligible.length
      ? [eligible[Math.floor(selectionDraw! * eligible.length)]]
      : []
    : eligible;
  const plan: ObsVisibilityPlan = {
    container_uuid: containerUuid,
    ...(random ? { selection_draw: selectionDraw! } : {}),
    items: selected.map((item) => ({
      scene_item_id: item.sceneItemId,
      source_uuid: item.sourceUuid,
      source_name: item.sourceName,
    })),
  };
  if (random) state.selection = plan.items[0] ?? null;
  state.progress.selected_count = plan.items.length;
  state.progress.unattempted_count = plan.items.length;
  // Persist a separate projection; the observer cannot retarget this execution's selected tuples.
  await prepare({
    container_uuid: plan.container_uuid,
    ...(random ? { selection_draw: selectionDraw! } : {}),
    items: plan.items.map((item) => ({ ...item })),
  });
  check();
  for (const item of plan.items) {
    const current = Schema.decodeUnknownSync(source)(
      await client.call("GetSceneItemSource", {
        sceneUuid: plan.container_uuid,
        sceneItemId: item.scene_item_id,
      }),
    );
    check();
    if (current.sourceUuid !== item.source_uuid)
      fail(
        "A scene item changed after selection. Check the acknowledged prefix before retrying.",
      );
    try {
      await client.call(
        "SetSceneItemEnabled",
        {
          sceneUuid: plan.container_uuid,
          sceneItemId: item.scene_item_id,
          sceneItemEnabled: random,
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
    // The final received acknowledgement wins late cancellation; a prefix does not.
    if (state.progress.acknowledged_count === state.progress.selected_count)
      state.completed = true;
    else check();
  }
  state.completed = true;
  return visibilityResult(state);
}
