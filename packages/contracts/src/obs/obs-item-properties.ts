import * as Schema from "effect/Schema";
import { isAutomationValue } from "../automation/automation-value";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const finite = Schema.Number.check(Schema.isFinite());
const natural = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const nonnegative = Schema.Number.check(
  Schema.isFinite(),
  Schema.isGreaterThanOrEqualTo(0),
);
const fields = {
  container_uuid: text(200),
  scene_item_id: natural,
  source_uuid: text(200),
  name: text(2000),
  is_group: Schema.Boolean,
  visible: Schema.Boolean,
  locked: Schema.Boolean,
  muted: Schema.NullOr(Schema.Boolean),
  mute_status: Schema.Literals(["available", "not-audio", "not-input"]),
  position_x: finite,
  position_y: finite,
  position_alignment: natural,
  rotation: finite,
  scale_x: finite,
  scale_y: finite,
  scale_filter: Schema.Null,
  source_width: nonnegative,
  source_height: nonnegative,
  width: finite,
  height: finite,
  bounds_type: Schema.Literals([
    "OBS_BOUNDS_NONE",
    "OBS_BOUNDS_STRETCH",
    "OBS_BOUNDS_SCALE_INNER",
    "OBS_BOUNDS_SCALE_OUTER",
    "OBS_BOUNDS_SCALE_TO_WIDTH",
    "OBS_BOUNDS_SCALE_TO_HEIGHT",
    "OBS_BOUNDS_MAX_ONLY",
  ]),
  bounds_alignment: natural,
  bounds_width: nonnegative,
  bounds_height: nonnegative,
  crop_left: natural,
  crop_right: natural,
  crop_top: natural,
  crop_bottom: natural,
  crop_to_bounds: Schema.NullOr(Schema.Boolean),
};
const muteConsistent = (item: { muted: boolean | null; mute_status: string }) =>
  (item.mute_status === "available") === (item.muted !== null);
export const ObsItemPropertiesSchema = Schema.Struct(fields).check(
  Schema.makeFilter(muteConsistent),
);
export const ObsItemPropertiesChildSchema = Schema.Struct({
  ...fields,
  parent_index: Schema.NullOr(natural),
}).check(Schema.makeFilter(muteConsistent));
export const ObsItemPropertiesResultSchema = Schema.Struct({
  item: ObsItemPropertiesSchema,
  group_children: Schema.Array(ObsItemPropertiesChildSchema).check(
    Schema.isMaxLength(12),
  ),
  observed_at: natural,
}).check(
  Schema.makeFilter(
    (result) => {
      if (!result.item.is_group && result.group_children.length) return false;
      return result.group_children.every((child, index) => {
        let depth = 1;
        let parent = child.parent_index;
        if (parent === null && child.container_uuid !== result.item.source_uuid)
          return false;
        while (parent !== null) {
          if (
            parent >= index ||
            !result.group_children[parent].is_group ||
            ++depth > 4
          )
            return false;
          const node = result.group_children[parent];
          if (depth === 2 && child.container_uuid !== node.source_uuid)
            return false;
          parent = node.parent_index;
        }
        return true;
      });
    },
    {
      message:
        "Group details require ordered parent identities and at most four levels.",
    },
  ),
  Schema.makeFilter(isAutomationValue, {
    message:
      "Item details exceed the existing value depth, node or byte limits.",
  }),
);
export type ObsItemProperties = typeof ObsItemPropertiesSchema.Type;
export type ObsItemPropertiesResult = typeof ObsItemPropertiesResultSchema.Type;
export const obsItemPropertiesExample = {
  item: {
    container_uuid: "preview-scene",
    scene_item_id: 1,
    source_uuid: "preview-source",
    name: "Example source",
    is_group: false,
    visible: true,
    locked: false,
    muted: null,
    mute_status: "not-audio" as const,
    position_x: 0,
    position_y: 0,
    position_alignment: 5,
    rotation: 0,
    scale_x: 1,
    scale_y: 1,
    scale_filter: null,
    source_width: 1920,
    source_height: 1080,
    width: 1920,
    height: 1080,
    bounds_type: "OBS_BOUNDS_NONE" as const,
    bounds_alignment: 0,
    bounds_width: 0,
    bounds_height: 0,
    crop_left: 0,
    crop_right: 0,
    crop_top: 0,
    crop_bottom: 0,
    crop_to_bounds: null,
  },
  group_children: [],
  observed_at: 0,
} satisfies ObsItemPropertiesResult;
export const obsItemPropertiesFields = [
  "item",
  "group_children",
  "observed_at",
];
