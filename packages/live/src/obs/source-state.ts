import { obsSourceTarget } from "./source-target.ts";
import * as Schema from "effect/Schema";
import type {
  AutomationObsOperation,
  AutomationFields,
  ObsStatePlan,
} from "@stream3/contracts";
import { obsStatePlanResult } from "@stream3/contracts";
import {
  acknowledgedObsCommand,
  ObsAutomationError,
} from "./automation-command.ts";
import type { ObsRequests } from "./client.ts";

type Operation = Extract<AutomationObsOperation, { type: "mute" | "source" }>;
function fail(message: string): never {
  throw new ObsAutomationError("failure", message);
}
/** Pins one explicit state decision. OBS provides no atomic compare-and-set API. */
export async function applyObsSourceState(
  client: ObsRequests,
  operation: Operation,
  check: () => void,
  onAttempt: () => void,
  complete: (result: AutomationFields) => void,
  onRejected: (error: ObsAutomationError) => void,
  prepare?: (plan: ObsStatePlan) => Promise<void>,
  manualMute = false,
): Promise<AutomationFields> {
  if (!prepare && !manualMute)
    fail("Source state requires a persisted preparation boundary.");
  if (
    manualMute &&
    (operation.type !== "mute" ||
      typeof operation.value !== "boolean" ||
      operation.scene !== undefined)
  )
    fail("Mute requires an explicit boolean state.");
  const { requireRequest, identity } = await obsSourceTarget(
    client,
    operation,
    check,
  );
  const selected = await identity();
  const readState = async () => {
    if (operation.type === "mute") {
      requireRequest("GetInputMute");
      const response = await client.call("GetInputMute", {
        inputUuid: selected.source_uuid,
      });
      check();
      return Schema.decodeUnknownSync(Schema.Boolean)(response.inputMuted);
    }
    if (!selected.placement) fail("Visibility requires a scene placement.");
    requireRequest("GetSceneItemEnabled");
    const response = await client.call("GetSceneItemEnabled", {
      sceneUuid: selected.placement.container_uuid,
      sceneItemId: selected.placement.scene_item_id,
    });
    check();
    return Schema.decodeUnknownSync(Schema.Boolean)(response.sceneItemEnabled);
  };
  requireRequest(
    operation.type === "mute" ? "SetInputMute" : "SetSceneItemEnabled",
  );
  const initial = await readState();
  const authored =
    operation.type === "mute" ? operation.value : operation.visible;
  const desired = authored === "toggle" ? !initial : authored;
  const common = {
    ...selected,
    initial,
    desired,
    writeNeeded: initial !== desired,
  };
  let plan: ObsStatePlan;
  if (operation.type === "mute") plan = { kind: "mute-state", ...common };
  else {
    if (!selected.placement) fail("Visibility requires a scene placement.");
    plan = { kind: "source-state", ...common, placement: selected.placement };
  }
  if (prepare) await prepare(structuredClone(plan));
  check();
  if (JSON.stringify(await identity()) !== JSON.stringify(selected))
    fail(
      "The selected source identity changed after preparation. Retry with the current target.",
    );
  if ((await readState()) !== initial)
    fail("The source state changed after preparation. No write was sent.");
  check();
  const result = obsStatePlanResult(plan);
  if (!plan.writeNeeded) {
    complete(result);
    return result;
  }
  await acknowledgedObsCommand(
    (attempt) =>
      plan.kind === "mute-state"
        ? client.call(
            "SetInputMute",
            { inputUuid: plan.source_uuid, inputMuted: desired },
            attempt,
          )
        : client.call(
            "SetSceneItemEnabled",
            {
              sceneUuid: plan.placement.container_uuid,
              sceneItemId: plan.placement.scene_item_id,
              sceneItemEnabled: desired,
            },
            attempt,
          ),
    check,
    "The production engine rejected the source state change. Check that the selected input supports audio or the scene item remains available.",
    onAttempt,
    () => complete(result),
    onRejected,
  );
  return result;
}
