import { automationEventCatalog } from "./automation-event-catalog";
import { customAutomationEventCatalog } from "./automation-custom-events";
import type {
  EventPreset,
  EventFieldDescriptor,
} from "./automation-event-fields";
import type { MetricsSnapshot } from "../integrations/metrics";
import type { ApiOutput } from "../infrastructure/protocol";

type ChoiceCatalog = Record<
  string,
  {
    source: string;
    fields: Record<string, EventFieldDescriptor>;
    presets: readonly EventPreset[];
  }
>;

/** UI choices are projections of the same event definitions used by public transports. */
export function automationEventChoices(
  metrics: MetricsSnapshot,
  catalog: ChoiceCatalog = automationEventCatalog,
): ApiOutput<"/api/automations/catalog">["events"] {
  const choices: ApiOutput<"/api/automations/catalog">["events"] = [];
  const definitions: readonly {
    source: string;
    fields: Record<string, EventFieldDescriptor>;
    presets: readonly EventPreset[];
  }[] = [
    ...Object.values(catalog),
    ...Object.values(customAutomationEventCatalog(metrics)),
  ];
  for (const definition of definitions) {
    const fields = Object.entries(definition.fields).map(([name, field]) => ({
      name,
      label: field.label,
      type: field.type,
      optional: field.optional,
      ...(field.example === undefined ? {} : { example: field.example }),
    }));
    for (const preset of definition.presets as readonly EventPreset[]) {
      const { availability, ...choice } = preset;
      if (availability === "source") {
        for (const source of metrics.sources) {
          if (source.kind !== definition.source) continue;
          choices.push({
            ...choice,
            key: choice.key.replace(definition.source, source.id),
            source: source.id,
            fields,
          });
        }
      } else choices.push({ ...choice, fields });
    }
  }
  return choices;
}
