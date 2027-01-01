import * as Schema from "effect/Schema";
import {
  developerAutomationEventCatalog,
  developerAutomationEventIds,
  type DeveloperEventResource,
} from "./developer-event-catalog";
const identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
  Schema.makeFilter((value) => value !== "*" && value !== "all"),
);
export const DeveloperEventResourceSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("host") }),
  Schema.Struct({ type: Schema.Literal("custom"), name: identity }),
  Schema.Struct({
    type: Schema.Literal("webhook"),
    sourceId: Schema.String.check(Schema.isPattern(/^wh_[0-9a-f]{32}$/)),
    name: identity.check(
      Schema.isMaxLength(120),
      Schema.isPattern(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/),
    ),
  }),
  Schema.Struct({ type: Schema.Literal("account"), accountId: identity }),
  Schema.Struct({ type: Schema.Literal("connection"), connectionId: identity }),
]);
export const DeveloperAutomationEventGrantSchema = Schema.Struct({
  event: Schema.Literals(developerAutomationEventIds),
  resource: DeveloperEventResourceSchema,
}).check(
  Schema.makeFilter(
    (rule) =>
      developerAutomationEventCatalog[rule.event].resource ===
      rule.resource.type,
  ),
);
export function sameDeveloperEventResource(
  a: DeveloperEventResource,
  b: DeveloperEventResource,
): boolean {
  switch (a.type) {
    case "host":
      return b.type === "host";
    case "custom":
      return b.type === "custom" && a.name === b.name;
    case "webhook":
      return (
        b.type === "webhook" && a.sourceId === b.sourceId && a.name === b.name
      );
    case "account":
      return b.type === "account" && a.accountId === b.accountId;
    case "connection":
      return b.type === "connection" && a.connectionId === b.connectionId;
  }
}
