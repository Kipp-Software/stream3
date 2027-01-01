import * as Schema from "effect/Schema";
import {
  obsPublicEventSchemas,
  type ObsPublicEventName,
  type AutomationRuntimeFields,
} from "@stream3/contracts";

/** Strip unselected OBS data before any listener or durable admission sees it. */
export function projectObsPublicEvent(
  name: ObsPublicEventName,
  payload: unknown,
): AutomationRuntimeFields {
  switch (name) {
    case "SceneListChanged": {
      const value = Schema.decodeUnknownSync(
        obsPublicEventSchemas.SceneListChanged,
      )(payload);
      return { scenes: value.scenes.map((scene) => ({ ...scene })) };
    }
    case "SceneItemEnableStateChanged":
      return Schema.decodeUnknownSync(
        obsPublicEventSchemas.SceneItemEnableStateChanged,
      )(payload);
    case "InputMuteStateChanged":
      return Schema.decodeUnknownSync(
        obsPublicEventSchemas.InputMuteStateChanged,
      )(payload);
    case "StudioModeStateChanged":
      return Schema.decodeUnknownSync(
        obsPublicEventSchemas.StudioModeStateChanged,
      )(payload);
    case "CurrentSceneTransitionDurationChanged":
      return Schema.decodeUnknownSync(
        obsPublicEventSchemas.CurrentSceneTransitionDurationChanged,
      )(payload);
  }
}
