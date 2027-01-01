import * as Schema from "effect/Schema";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(160));
export const RendererObservationSchema = Schema.Struct({
  id,
  startedAt: Schema.Number,
  status: Schema.Literals(["loading", "presented", "failed", "completed"]),
});
export type RendererObservation = Schema.Schema.Type<
  typeof RendererObservationSchema
>;
export const RendererReportSchema = Schema.Struct({
  overlayId: id,
  observations: Schema.Array(RendererObservationSchema).check(
    Schema.isMaxLength(256),
  ),
});
export type RendererReport = Schema.Schema.Type<typeof RendererReportSchema>;
export const RendererHealthSchema = Schema.Struct({
  observers: Schema.Int,
  failed: Schema.Int,
  unobserved: Schema.Int,
});
export const rendererHealthLimits = {
  observers: 128,
  staleMs: 15000,
  intervalMs: 2000,
};
