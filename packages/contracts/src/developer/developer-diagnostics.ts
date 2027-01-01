import * as Schema from "effect/Schema";
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);
export const DeveloperDiagnosticsSchema = Schema.Struct({
  droppedDatagrams: count,
  connections: count,
  subscriptions: count,
  inFlightCommands: count,
  unacknowledgedEvents: count,
  unacknowledgedBytes: count,
  replayGaps: count,
  slowConsumerDisconnects: count,
});
export type DeveloperDiagnostics = typeof DeveloperDiagnosticsSchema.Type;
export const emptyDeveloperDiagnostics: DeveloperDiagnostics = {
  droppedDatagrams: 0,
  connections: 0,
  subscriptions: 0,
  inFlightCommands: 0,
  unacknowledgedEvents: 0,
  unacknowledgedBytes: 0,
  replayGaps: 0,
  slowConsumerDisconnects: 0,
};
