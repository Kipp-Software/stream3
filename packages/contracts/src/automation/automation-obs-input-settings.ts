import { ObsImageIdentitySchema } from "../obs/obs-image-store";
import * as Schema from "effect/Schema";
import { ObsSourcePlacementSchema } from "./automation-obs-state";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
export const ObsInputSettingsPlanSchema = Schema.Struct({
  kind: Schema.Literal("input-settings"),
  operation: Schema.Literals(["input-text", "input-url", "input-file"]),
  source_uuid: text(200),
  source_name: text(2000),
  input_kind: text(200),
  placement: Schema.optional(ObsSourcePlacementSchema),
  image: Schema.optional(ObsImageIdentitySchema),
}).check(
  Schema.makeFilter(
    (plan) =>
      !plan.image ||
      (plan.operation === "input-file" && plan.input_kind === "image_source"),
  ),
);
export type ObsInputSettingsPlan = typeof ObsInputSettingsPlanSchema.Type;
