import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  isAutomationValue,
} from "../automation/automation-value";
import { ObsConnectionFieldsSchema } from "./obs-lifecycle-events";

// The normal engine subscription includes every category except the optional
// high-frequency meter, visibility, active input and transform notifications.
export const obsProtocolEvents = {
  SourceFilterListReindexed: { subscription: 1 << 5 },
  SourceFilterCreated: { subscription: 1 << 5 },
  SourceFilterRemoved: { subscription: 1 << 5 },
  SourceFilterSettingsChanged: { subscription: 1 << 5 },
  SourceFilterEnableStateChanged: { subscription: 1 << 5 },
  InputCreated: { subscription: 1 << 3 },
  InputRemoved: { subscription: 1 << 3 },
  InputNameChanged: { subscription: 1 << 3 },
  InputSettingsChanged: { subscription: 1 << 3 },
  InputActiveStateChanged: { subscription: 1 << 17, onDemand: true },
  InputShowStateChanged: { subscription: 1 << 18, onDemand: true },
  InputMuteStateChanged: { subscription: 1 << 3 },
  InputVolumeChanged: { subscription: 1 << 3 },
  InputAudioBalanceChanged: { subscription: 1 << 3 },
  InputAudioSyncOffsetChanged: { subscription: 1 << 3 },
  InputAudioTracksChanged: { subscription: 1 << 3 },
  InputAudioMonitorTypeChanged: { subscription: 1 << 3 },
  InputVolumeMeters: { subscription: 1 << 16, onDemand: true },
  MediaInputPlaybackStarted: { subscription: 1 << 8 },
  MediaInputPlaybackEnded: { subscription: 1 << 8 },
  MediaInputActionTriggered: { subscription: 1 << 8 },
  StreamStateChanged: { subscription: 1 << 6 },
  RecordStateChanged: { subscription: 1 << 6 },
  ReplayBufferStateChanged: { subscription: 1 << 6 },
  ReplayBufferSaved: { subscription: 1 << 6 },
  SceneItemCreated: { subscription: 1 << 7 },
  SceneItemRemoved: { subscription: 1 << 7 },
  SceneItemListReindexed: { subscription: 1 << 7 },
  SceneItemEnableStateChanged: { subscription: 1 << 7 },
  SceneItemLockStateChanged: { subscription: 1 << 7 },
  SceneItemTransformChanged: { subscription: 1 << 19, onDemand: true },
  SceneCreated: { subscription: 1 << 2 },
  SceneRemoved: { subscription: 1 << 2 },
  SceneNameChanged: { subscription: 1 << 2 },
  CurrentProgramSceneChanged: { subscription: 1 << 2 },
  CurrentPreviewSceneChanged: { subscription: 1 << 2 },
  SceneListChanged: { subscription: 1 << 2 },
  CurrentSceneTransitionChanged: { subscription: 1 << 4 },
  CurrentSceneTransitionDurationChanged: { subscription: 1 << 4 },
  SceneTransitionStarted: { subscription: 1 << 4 },
  SceneTransitionEnded: { subscription: 1 << 4 },
  SceneTransitionVideoEnded: { subscription: 1 << 4 },
  StudioModeStateChanged: { subscription: 1 << 10 },
  ScreenshotSaved: { subscription: 1 << 10 },
} as const;
export type ObsProtocolEventName = keyof typeof obsProtocolEvents;
export const obsProtocolEventNames = Object.keys(
  obsProtocolEvents,
) as ObsProtocolEventName[];
export const ObsProtocolEventNameSchema = Schema.Literals(
  obsProtocolEventNames,
);
export const obsProtocolDemandKey = (name: ObsProtocolEventName) =>
  `obs.protocol.${name}`;
export const obsProtocolBaseSubscriptions = Object.values(
  obsProtocolEvents,
).reduce(
  (mask, entry) => ("onDemand" in entry ? mask : mask | entry.subscription),
  0,
);
export function obsProtocolSubscriptions(
  names: Iterable<ObsProtocolEventName>,
): number {
  let mask = obsProtocolBaseSubscriptions;
  for (const name of names) mask |= obsProtocolEvents[name].subscription;
  return mask;
}
export const ObsProtocolFieldsSchema = Schema.Struct({
  ...ObsConnectionFieldsSchema.fields,
  protocol_event: ObsProtocolEventNameSchema,
  protocol_data: AutomationRuntimeFieldsSchema.check(
    Schema.makeFilter(isAutomationValue),
  ),
});
export const decodeMeterInputs = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      inputUuid: Schema.String,
      inputName: Schema.optional(Schema.String),
      inputLevelsMul: Schema.Array(
        Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]),
      ).check(Schema.isMaxLength(8)),
    }),
  ),
);
export function projectObsProtocolEvent(
  name: ObsProtocolEventName,
  payload: unknown,
) {
  // OBS omits eventData for events with no fields. Null is an invalid body.
  let data = Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
    payload === undefined ? {} : payload,
  );
  // A per-channel tuple nests one level deeper than a retained automation
  // value permits. Transpose the readings without losing channel order.
  if (name === "InputVolumeMeters") {
    data = {
      inputs: decodeMeterInputs(data.inputs).map(
        ({ inputLevelsMul, ...identity }) => ({
          ...identity,
          magnitudeMul: inputLevelsMul.map(([magnitude]) => magnitude),
          peakMul: inputLevelsMul.map(([, peak]) => peak),
          inputPeakMul: inputLevelsMul.map(([, , peak]) => peak),
        }),
      ),
    };
  }
  // Playback links and portal grants can carry private tokens.
  // Never retain them in automation history or developer event journals.
  if (name === "InputCreated" || name === "InputSettingsChanged") {
    for (const key of ["inputSettings", "defaultInputSettings"]) {
      const settings = data[key];
      if (
        settings &&
        typeof settings === "object" &&
        !Array.isArray(settings) &&
        (Object.hasOwn(settings, "url") ||
          Object.hasOwn(settings, "RestoreToken"))
      )
        data = {
          ...data,
          [key]: Object.fromEntries(
            Object.entries(settings).filter(
              ([field]) => field !== "url" && field !== "RestoreToken",
            ),
          ),
        };
    }
  }
  return Schema.decodeUnknownSync(ObsProtocolFieldsSchema)({
    protocol_event: name,
    protocol_data: data,
  });
}
