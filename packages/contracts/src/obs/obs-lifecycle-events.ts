import * as Schema from "effect/Schema";
import { eventField } from "../automation/automation-event-fields";

export const obsTriggerEvents = {
  connected: "obs.connected",
  disconnected: "obs.disconnected",
  scene: "obs.scene",
  "stream-started": "obs.stream",
  "stream-stopped": "obs.stream",
  "record-started": "obs.record",
  "record-stopped": "obs.record",
} as const;

export const obsLifecycleTextLimit = 2000;
const name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(obsLifecycleTextLimit),
);
const uuid = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const output = {
  outputActive: Schema.Boolean,
  outputState: Schema.Literals([
    "unknown",
    "starting",
    "started",
    "stopping",
    "stopped",
    "reconnecting",
    "reconnected",
    "paused",
    "resumed",
  ]),
};
const consistentOutput = (value: {
  outputActive: boolean;
  outputState: string;
}) =>
  value.outputState === "started"
    ? value.outputActive
    : value.outputState !== "stopped" || !value.outputActive;

/** Decode selected protocol fields once, before observations reach durable intake. */
export const obsLifecycleSchemas = {
  version: Schema.Struct({
    obsVersion: name,
    availableRequests: Schema.Array(name).check(Schema.isMaxLength(1000)),
  }),
  scene: Schema.Struct({ sceneName: name, sceneUuid: uuid }),
  sceneSnapshot: Schema.Struct({
    currentProgramSceneName: name,
    currentProgramSceneUuid: uuid,
  }),
  sceneRename: Schema.Struct({
    oldSceneName: name,
    sceneName: name,
    sceneUuid: uuid,
  }),
  stream: Schema.Struct(output).check(Schema.makeFilter(consistentOutput)),
  record: Schema.Struct({
    ...output,
    outputPath: Schema.optional(
      Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
    ),
  }).check(Schema.makeFilter(consistentOutput)),
};

/** Stable target identity, independent of transport session and display name. */
export const obsConnectionFields = {
  obs_connection_id: eventField("string", "Production connection ID", "native"),
  obs_connection_name: eventField(
    "string",
    "Production connection name",
    "stream3",
  ),
  obs_studio_version: eventField("string", "Engine version", "33.0.3"),
  engine_protocol_version: eventField(
    "string",
    "Control protocol version",
    "2",
  ),
};
export const ObsConnectionFieldsSchema = Schema.Struct(
  Object.fromEntries(
    Object.entries(obsConnectionFields).map(([name, field]) => [
      name,
      field.schema,
    ]),
  ) as {
    [
      K in keyof typeof obsConnectionFields
    ]: (typeof obsConnectionFields)[K]["schema"];
  },
);
