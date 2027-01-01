import {
  defineCatalog,
  catalogSchema,
  bindCatalog,
  schemaFieldNames,
} from "./automation-catalog-core";
import { ObsItemPropertiesResultSchema } from "../obs/obs-item-properties";
import * as Schema from "effect/Schema";
import { unreachable } from "./commands";
const name = Schema.String.check(Schema.isMaxLength(200));
/** Read-only operations deliberately exclude arbitrary OBS request names. */
export const AutomationObsReadSchemas = defineCatalog({
  "video-settings": Schema.Struct({ type: Schema.Literal("video-settings") }),
  status: Schema.Struct({ type: Schema.Literal("status") }),
  scene: Schema.Struct({ type: Schema.Literal("scene") }),
  visibility: Schema.Struct({
    type: Schema.Literal("visibility"),
    scene: name,
    name,
  }),
  "input-meter": Schema.Struct({ type: Schema.Literal("input-meter"), name }),
  mute: Schema.Struct({ type: Schema.Literal("mute"), name }),
  transform: Schema.Struct({
    type: Schema.Literal("transform"),
    scene: name,
    name,
  }),
  "item-properties": Schema.Struct({
    type: Schema.Literal("item-properties"),
    scene: name,
    name,
  }),
});
export const AutomationObsReadSchema = catalogSchema(AutomationObsReadSchemas);
export type AutomationObsRead = Schema.Schema.Type<
  typeof AutomationObsReadSchema
>;
export function newAutomationObsRead(
  type: AutomationObsRead["type"],
): AutomationObsRead {
  switch (type) {
    case "video-settings":
    case "status":
    case "scene":
      return { type };
    case "visibility":
    case "item-properties":
    case "transform":
      return { type, scene: "", name: "" };
    case "input-meter":
    case "mute":
      return { type, name: "" };
    default:
      return unreachable(type);
  }
}
const read = { effect: "read", retry: "safe" } as const;
const readOperation = <const S extends Schema.Top>(
  output: S,
  policy: typeof read,
) => ({ output, policy });
const observed = { observed_at: Schema.Number };
export const obsReadCatalog = bindCatalog(AutomationObsReadSchemas, {
  "video-settings": readOperation(
    Schema.Struct({ width: Schema.Number, height: Schema.Number, ...observed }),
    read,
  ),
  status: readOperation(
    Schema.Struct({
      connected: Schema.Boolean,
      streaming: Schema.NullOr(Schema.Boolean),
      recording: Schema.NullOr(Schema.Boolean),
      recording_paused: Schema.NullOr(Schema.Boolean),
      ...observed,
    }),
    read,
  ),
  scene: readOperation(
    Schema.Struct({ scene: Schema.String, ...observed }),
    read,
  ),
  visibility: readOperation(
    Schema.Struct({
      scene: Schema.String,
      name: Schema.String,
      visible: Schema.Boolean,
      ...observed,
    }),
    read,
  ),
  "input-meter": readOperation(
    Schema.Struct({
      name: Schema.String,
      peak: Schema.NullOr(Schema.Number),
      observed_at: Schema.NullOr(Schema.Number),
    }),
    read,
  ),
  mute: readOperation(
    Schema.Struct({ name: Schema.String, muted: Schema.Boolean, ...observed }),
    read,
  ),
  transform: readOperation(
    Schema.Struct({
      scene: Schema.String,
      name: Schema.String,
      x: Schema.Number,
      y: Schema.Number,
      scale_x: Schema.Number,
      scale_y: Schema.Number,
      rotation: Schema.Number,
      width: Schema.Number,
      height: Schema.Number,
      ...observed,
    }),
    read,
  ),
  "item-properties": readOperation(ObsItemPropertiesResultSchema, read),
});
export function automationObsReadFields(
  operation: AutomationObsRead,
): readonly string[] {
  return schemaFieldNames(obsReadCatalog[operation.type].output);
}
