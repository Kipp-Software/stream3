import * as Schema from "effect/Schema";
import type { AutomationObsOperation } from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
const finite = Schema.Number.check(Schema.isFinite());
const scales = Schema.Struct({ scaleX: finite, scaleY: finite });
const rotation = Schema.Struct({ rotation: finite });
/** Preserve numeric in-range values; wrapping is native visual equivalence, not SB numeric parity. */
export function relativeRotation(current: number, degrees: number) {
  const sum = current + degrees;
  if (!Number.isFinite(sum))
    throw new Error("The production engine returned an invalid rotation.");
  return sum >= -360 && sum <= 360 ? sum : sum % 360;
}

export async function prepareTransform(
  client: ObsRequests,
  operation: Extract<
    AutomationObsOperation,
    { type: "transform" | "flip" | "rotate" }
  >,
  sceneItemId: number,
  check: () => void,
) {
  let patch: {
    positionX?: number;
    positionY?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
  };
  if (operation.type === "transform") {
    patch = {
      positionX: operation.x,
      positionY: operation.y,
      scaleX: operation.scaleX,
      scaleY: operation.scaleY,
      rotation: operation.rotation,
    };
  } else if (operation.type === "rotate" && operation.mode === "absolute") {
    patch = { rotation: operation.degrees };
  } else {
    const response = await client.call("GetSceneItemTransform", {
      sceneName: operation.scene,
      sceneItemId,
    });
    check();
    if (operation.type === "flip") {
      const selected = Schema.decodeUnknownSync(scales)(
        response.sceneItemTransform,
      );
      patch = {
        ...(operation.axis !== "vertical"
          ? { scaleX: selected.scaleX === 0 ? 0 : -selected.scaleX }
          : {}),
        ...(operation.axis !== "horizontal"
          ? { scaleY: selected.scaleY === 0 ? 0 : -selected.scaleY }
          : {}),
      };
    } else {
      const selected = Schema.decodeUnknownSync(rotation)(
        response.sceneItemTransform,
      );
      patch = {
        rotation: relativeRotation(selected.rotation, operation.degrees),
      };
    }
  }
  return { sceneName: operation.scene, sceneItemId, sceneItemTransform: patch };
}
