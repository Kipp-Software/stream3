import * as stylex from "@stylexjs/stylex";
import {
  activityFields,
  type Activity,
  type AlertField,
  type AlertSettings,
  type MetricsSnapshot,
  type MetricValue,
} from "@stream3/contracts";
import { Field, Input } from "../ui/Field";
import { Select } from "../ui/Select";
import { space } from "../ui/tokens.stylex";

/** Keep simulated event fields and mapped aliases identical in Studio and Live. */
export function AlertSampleValues({
  settings,
  fields,
  metrics,
  sample,
  values,
  onChange,
  includeTier = false,
}: {
  settings: Partial<AlertSettings>;
  fields: AlertField[];
  metrics?: MetricsSnapshot;
  sample?: Activity;
  values: Record<string, MetricValue>;
  onChange: (values: Record<string, MetricValue>) => void;
  includeTier?: boolean;
}) {
  const mapping =
    metrics?.sources
      .find((source) => source.id === settings.sourceId)
      ?.eventDefinitions?.find((event) => event.type === settings.eventType)
      ?.mapping ?? {};
  const mappedPayloadFields = new Set(
    Object.entries(mapping)
      .filter(
        ([target, key]) =>
          (target === "rewardId" ? "reward_id" : target) !== key,
      )
      .map(([, key]) => key),
  );
  const defaults = sample && activityFields(sample);
  return (
    <div {...stylex.props(styles.grid)}>
      {fields
        .filter(
          (field) =>
            !["platform", "detail"].includes(field.name) &&
            (includeTier || field.name !== "tier") &&
            !mappedPayloadFields.has(field.name),
        )
        .map((field) => {
          const current =
            values[field.name] ??
            defaults?.[field.name] ??
            field.example ??
            (field.type === "number"
              ? 1
              : field.type === "boolean"
                ? false
                : "");
          const change = (value: MetricValue) =>
            onChange({ ...values, [field.name]: value });
          return (
            <Field key={field.name} label={field.label}>
              {field.name === "tier" ? (
                <Select
                  aria-label={field.label}
                  value={String(current)}
                  onValueChange={(value) => change(Number(value))}
                  options={[1, 2, 3].map((tier) => ({
                    value: tier,
                    label: `Tier ${tier}`,
                  }))}
                />
              ) : field.type === "boolean" ? (
                <Select
                  aria-label={field.label}
                  value={String(current)}
                  onValueChange={(value) => change(value === "true")}
                  options={[
                    { value: "false", label: "No" },
                    { value: "true", label: "Yes" },
                  ]}
                />
              ) : (
                <Input
                  type={field.type === "number" ? "number" : "text"}
                  step="any"
                  maxLength={2000}
                  value={String(current)}
                  onChange={(event) =>
                    change(
                      field.type === "number" && event.target.value !== ""
                        ? event.target.valueAsNumber
                        : event.target.value,
                    )
                  }
                />
              )}
            </Field>
          );
        })}
    </div>
  );
}

const styles = stylex.create({
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    alignItems: "end",
    gap: space.md,
    paddingTop: space.md,
  },
});
