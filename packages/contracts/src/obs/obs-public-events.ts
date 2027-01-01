import * as Schema from "effect/Schema";
import { ObsConnectionFieldsSchema } from "./obs-lifecycle-events";
import { defineCatalog } from "../automation/automation-catalog-core";
import { defineSchemaEvent } from "../automation/automation-event-fields";

export const obsPublicEventNames = [
  "SceneListChanged",
  "SceneItemEnableStateChanged",
  "InputMuteStateChanged",
  "StudioModeStateChanged",
  "CurrentSceneTransitionDurationChanged",
] as const;
export type ObsPublicEventName = (typeof obsPublicEventNames)[number];
export type ObsPublicEventType = `obs.${ObsPublicEventName}`;
const name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(2000),
);
const uuid = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
/** The embedded engine supplies stable identities on every scene and input event. */
export const obsPublicEventSchemas = {
  SceneListChanged: Schema.Struct({
    scenes: Schema.Array(
      Schema.Struct({ sceneIndex: integer, sceneName: name, sceneUuid: uuid }),
    ).check(Schema.isMaxLength(100)),
  }),
  SceneItemEnableStateChanged: Schema.Struct({
    sceneName: name,
    sceneUuid: uuid,
    sceneItemId: integer,
    sceneItemEnabled: Schema.Boolean,
  }),
  InputMuteStateChanged: Schema.Struct({
    inputName: name,
    inputUuid: uuid,
    inputMuted: Schema.Boolean,
  }),
  StudioModeStateChanged: Schema.Struct({ studioModeEnabled: Schema.Boolean }),
  CurrentSceneTransitionDurationChanged: Schema.Struct({
    transitionDuration: integer,
  }),
};

export const obsPublicAutomationEvents = defineCatalog({
  "obs:obs.SceneListChanged": defineSchemaEvent({
    source: "obs",
    event: "obs.SceneListChanged",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      ...ObsConnectionFieldsSchema.fields,
      ...obsPublicEventSchemas.SceneListChanged.fields,
    }),
    example: {
      scenes: [
        { sceneIndex: 0, sceneName: "Main", sceneUuid: "scene-main" },
        { sceneIndex: 1, sceneName: "Break", sceneUuid: "scene-break" },
      ],
    },
    labels: { scenes: "Scenes" },
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        event: "obs.SceneListChanged",
        label: "Scene list changed",
        key: "obs.SceneListChanged",
        source: "obs",
      },
    ],
  }),
  "obs:obs.SceneItemEnableStateChanged": defineSchemaEvent({
    source: "obs",
    event: "obs.SceneItemEnableStateChanged",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      ...ObsConnectionFieldsSchema.fields,
      ...obsPublicEventSchemas.SceneItemEnableStateChanged.fields,
    }),
    example: {
      sceneName: "Main",
      sceneUuid: "scene-main",
      sceneItemId: 7,
      sceneItemEnabled: true,
    },
    labels: {
      sceneName: "Scene name",
      sceneUuid: "Scene UUID",
      sceneItemId: "Scene item ID",
      sceneItemEnabled: "Scene item visible",
    },
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        event: "obs.SceneItemEnableStateChanged",
        label: "Scene item visibility changed",
        key: "obs.SceneItemEnableStateChanged",
        source: "obs",
      },
    ],
  }),
  "obs:obs.InputMuteStateChanged": defineSchemaEvent({
    source: "obs",
    event: "obs.InputMuteStateChanged",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      ...ObsConnectionFieldsSchema.fields,
      ...obsPublicEventSchemas.InputMuteStateChanged.fields,
    }),
    example: {
      inputName: "Microphone",
      inputUuid: "input-microphone",
      inputMuted: true,
    },
    labels: {
      inputName: "Input name",
      inputUuid: "Input UUID",
      inputMuted: "Input muted",
    },
    presets: [
      {
        placement: { root: "obs", group: "audio" },
        event: "obs.InputMuteStateChanged",
        label: "Input mute changed",
        key: "obs.InputMuteStateChanged",
        source: "obs",
      },
    ],
  }),
  "obs:obs.StudioModeStateChanged": defineSchemaEvent({
    source: "obs",
    event: "obs.StudioModeStateChanged",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      ...ObsConnectionFieldsSchema.fields,
      ...obsPublicEventSchemas.StudioModeStateChanged.fields,
    }),
    example: { studioModeEnabled: true },
    labels: { studioModeEnabled: "Studio mode enabled" },
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        event: "obs.StudioModeStateChanged",
        label: "Studio mode changed",
        key: "obs.StudioModeStateChanged",
        source: "obs",
      },
    ],
  }),
  "obs:obs.CurrentSceneTransitionDurationChanged": defineSchemaEvent({
    source: "obs",
    event: "obs.CurrentSceneTransitionDurationChanged",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      ...ObsConnectionFieldsSchema.fields,
      ...obsPublicEventSchemas.CurrentSceneTransitionDurationChanged.fields,
    }),
    example: { transitionDuration: 300 },
    labels: { transitionDuration: "Transition duration (ms)" },
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        event: "obs.CurrentSceneTransitionDurationChanged",
        label: "Transition duration changed",
        key: "obs.CurrentSceneTransitionDurationChanged",
        source: "obs",
      },
    ],
  }),
});
export const obsPublicEventCatalog = Object.values(
  obsPublicAutomationEvents,
).map((definition) => ({
  event: definition.event as ObsPublicEventType,
  label: definition.presets[0].label,
  fields: Object.entries(definition.fields).map(([name, field]) => ({
    name,
    ...field,
  })),
}));
