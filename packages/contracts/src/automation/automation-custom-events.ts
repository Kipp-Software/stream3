import { integrationProviderForId } from "../integrations/integrations";
import type { AutomationPlacement } from "./automation-placement";
import { alertCatalog } from "../media/alert-catalog";
import { defineCatalog } from "./automation-catalog-core";
import { defineActivityEvent, eventField } from "./automation-event-fields";
import type { MetricsSnapshot } from "../integrations/metrics";

/** User-declared and integration-provided event definitions use the native event abstraction. */
export function customAutomationEventCatalog(metrics: MetricsSnapshot) {
  const entries = alertCatalog(metrics).flatMap((event) => {
    if (event.platform !== "custom" || !event.sourceId) return [];
    const integration = integrationProviderForId(event.sourceId);
    const placement: AutomationPlacement =
      integration === "discord"
        ? { root: "discord", group: "messages" }
        : integration
          ? { root: integration, group: "events" }
          : { root: "system", group: "events" };
    const declaration = metrics.sources
      .find((source) => source.id === event.sourceId)
      ?.eventDefinitions?.find(
        (definition) => definition.type === event.eventType,
      );
    const fields: Record<
      string,
      ReturnType<typeof eventField>
    > = Object.fromEntries([
      ...event.fields.map(
        (field) =>
          [
            field.name,
            eventField(field.type, field.label, field.example),
          ] as const,
      ),
      ...Object.entries(declaration?.structuredFields ?? {}).map(
        ([name, type]) => [name, eventField(type, name)] as const,
      ),
    ]);
    return [
      [
        event.key,
        defineActivityEvent({
          source: event.sourceId,
          event: event.eventType ?? event.event,
          visibility: "restricted",
          delivery: "durable",
          fields,
          presets: [
            {
              placement,
              key: event.key,
              event: event.eventType ?? event.event,
              source: event.sourceId,
              platform: "custom",
              label: event.label,
            },
          ],
        }),
      ] as const,
    ];
  });
  return defineCatalog(Object.fromEntries(entries));
}
