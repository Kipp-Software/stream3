import * as stylex from "@stylexjs/stylex";
import { Section } from "../ui/Section";
import { space } from "../ui/tokens.stylex";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { SearchSelect } from "../ui/SearchSelect";
import { SegmentedControl } from "../ui/SegmentedControl";
import { Button, IconButton } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { useState } from "react";
import { Plus, X, Workflow, Zap } from "lucide-react";
import {
  alertFields,
  changeAlertSelection,
  hasSubscriptionTier,
  validateAlertSettings,
  evaluateExpression,
  type AlertSettings,
  type AlertCondition,
  type MetricsSnapshot,
  type AccountConnection,
} from "@stream3/contracts";
import { AlertPicker } from "./AlertPicker";
import { ReferenceEditor } from "../editor/ReferenceEditor";
import { referenceCatalog } from "../editor/reference-editing";
export function AlertRuleEditor({
  settings,
  metrics,
  disabled,
  onChange,
  accounts,
}: {
  settings: AlertSettings;
  metrics?: MetricsSnapshot;
  disabled?: boolean;
  onChange: (settings: AlertSettings) => void;
  accounts?: AccountConnection[];
}) {
  let settingsError = "";
  try {
    validateAlertSettings(settings);
  } catch (reason) {
    settingsError = (reason as Error).message;
  }
  const fields = alertFields(settings, metrics).filter(
    (field) =>
      !["detail", "platform", "current", "target"].includes(field.name),
  );
  const sources =
    metrics?.sources.filter(
      (source) =>
        (!settings.platform || source.kind === settings.platform) &&
        (!settings.eventType ||
          source.eventDefinitions?.some(
            (definition) => definition.type === settings.eventType,
          )),
    ) ?? [];
  const conditions = settings.conditions ?? [];
  const amountRange = conditions.some(
    (condition) =>
      condition.field === "amount" &&
      (condition.operator === "gte" || condition.operator === "lte"),
  );
  // An amount range needs a currency condition. Start with equality so a new
  // condition can enter valid document history before the user chooses one.
  const initialCondition = (
    field: (typeof fields)[number],
  ): AlertCondition => ({
    field: field.name,
    operator: field.type === "number" && field.name !== "amount" ? "gte" : "eq",
    value: field.type === "number" ? 1 : field.type === "boolean" ? false : "",
  });
  const editCondition = (index: number, patch: Partial<AlertCondition>) =>
    onChange({
      ...settings,
      conditions: conditions.map((condition, i) =>
        i === index ? { ...condition, ...patch } : condition,
      ),
    });
  return (
    <div {...stylex.props(styles.root)}>
      <Field layout="row" label="Playback">
        <SegmentedControl
          label="Alert playback"
          value={settings.playback ?? "events"}
          disabled={disabled}
          options={[
            {
              value: "events",
              label: (
                <>
                  <Zap size={13} />
                  Events
                </>
              ),
            },
            {
              value: "actions",
              label: (
                <>
                  <Workflow size={13} />
                  Actions
                </>
              ),
            },
          ]}
          onValueChange={(playback) => onChange({ ...settings, playback })}
        />
      </Field>
      <Text size="small">
        {settings.playback === "actions" ? "Event" : "Trigger"}
      </Text>
      <AlertPicker
        label={settings.playback === "actions" ? "Event" : "Trigger"}
        accounts={accounts}
        settings={settings}
        metrics={metrics}
        disabled={disabled}
        onChange={(definition) =>
          onChange(
            changeAlertSelection(settings, {
              event: definition.event,
              platform: definition.platform,
              sourceId: definition.sourceId,
              eventType: definition.eventType,
            }),
          )
        }
      />
      {settings.event === "threshold" ? (
        <ThresholdEditor
          settings={settings}
          metrics={metrics}
          disabled={disabled}
          onChange={onChange}
        />
      ) : (
        <>
          <Field layout="row" label="Source">
            <Select
              aria-label="Alert source"
              value={settings.sourceId ?? ""}
              disabled={disabled}
              onValueChange={(selectedValue) =>
                onChange({
                  ...settings,
                  sourceId: selectedValue || undefined,
                })
              }
              options={[
                ...(!settings.eventType
                  ? [{ value: "", label: "Any matching source" }]
                  : []),
                ...(sources.map((source) => ({
                  value: source.id,
                  label: (
                    <>
                      {source.id} | {source.status}
                    </>
                  ),
                })) ?? []),
                ...(settings.sourceId &&
                !sources.some((source) => source.id === settings.sourceId)
                  ? [
                      {
                        value: settings.sourceId,
                        label: <>{settings.sourceId} | unavailable</>,
                      },
                    ]
                  : []),
              ]}
            />
          </Field>
          {hasSubscriptionTier(settings) && (
            <Field layout="row" label="Tier">
              <Select
                aria-label="Subscription tier"
                disabled={disabled}
                value={settings.tier ?? ""}
                onValueChange={(selectedValue) =>
                  onChange({
                    ...settings,
                    tier: selectedValue
                      ? (Number(selectedValue) as 1 | 2 | 3)
                      : undefined,
                  })
                }
                options={[
                  { value: "", label: "Any tier" },
                  ...([1, 2, 3].map((tier) => ({
                    value: tier,
                    label: <>Tier {tier}</>,
                  })) ?? []),
                ]}
              />
            </Field>
          )}
          <Section
            title="Conditions"
            hint={conditions.length ? String(conditions.length) : undefined}
            open={conditions.length > 0}
          >
            <Text as="p" tone="muted" size="caption" xstyle={styles.note}>
              Every condition must match. Missing values do not match.
            </Text>
            {conditions.map((condition, index) => {
              const field = fields.find(
                (field) => field.name === condition.field,
              );
              const type = field?.type ?? typeof condition.value;
              return (
                <div {...stylex.props(styles.condition)} key={index}>
                  <Select
                    xstyle={styles.conditionField}
                    aria-label={`Condition ${index + 1} field`}
                    disabled={disabled}
                    value={condition.field}
                    onValueChange={(selectedValue) => {
                      const field = fields.find(
                        (field) => field.name === selectedValue,
                      )!;
                      editCondition(index, initialCondition(field));
                    }}
                    options={[
                      ...(fields.map((field) => ({
                        value: field.name,
                        label: field.label,
                      })) ?? []),
                      ...(!field
                        ? [
                            {
                              value: condition.field,
                              label: <>{condition.field} | unavailable</>,
                            },
                          ]
                        : []),
                    ]}
                  />
                  <Select
                    aria-label={`Condition ${index + 1} operator`}
                    disabled={disabled}
                    value={condition.operator}
                    onValueChange={(selectedValue) =>
                      editCondition(index, {
                        operator: selectedValue as AlertCondition["operator"],
                      })
                    }
                    options={[
                      { value: "eq", label: "Equals" },
                      ...(type === "number"
                        ? [
                            { value: "gte", label: "At least" },
                            { value: "lte", label: "At most" },
                          ]
                        : []),
                      ...(type === "string"
                        ? [{ value: "contains", label: "Contains" }]
                        : []),
                    ]}
                  />
                  {amountRange &&
                  condition.field === "currency" &&
                  condition.operator === "eq" ? (
                    <CurrencyPicker
                      label={`Condition ${index + 1} value`}
                      disabled={disabled}
                      value={String(condition.value)}
                      onSelect={(value) => editCondition(index, { value })}
                    />
                  ) : type === "boolean" ? (
                    <Select
                      aria-label={`Condition ${index + 1} value`}
                      disabled={disabled}
                      value={String(condition.value)}
                      onValueChange={(selectedValue) =>
                        editCondition(index, {
                          value: selectedValue === "true",
                        })
                      }
                      options={[
                        { value: "true", label: "Yes" },
                        { value: "false", label: "No" },
                      ]}
                    />
                  ) : (
                    <Input
                      aria-label={`Condition ${index + 1} value`}
                      disabled={disabled}
                      type={type === "number" ? "number" : "text"}
                      step="any"
                      maxLength={2000}
                      value={String(condition.value)}
                      onChange={(event) => {
                        if (
                          type !== "number" ||
                          Number.isFinite(event.target.valueAsNumber)
                        )
                          editCondition(index, {
                            value:
                              type === "number"
                                ? event.target.valueAsNumber
                                : event.target.value,
                          });
                      }}
                    />
                  )}
                  <IconButton
                    type="button"
                    disabled={disabled}
                    variant="quiet"
                    xstyle={styles.remove}
                    title="Remove condition"
                    label={`Remove condition ${index + 1}`}
                    onClick={() =>
                      onChange({
                        ...settings,
                        conditions: conditions.filter((_, i) => i !== index),
                      })
                    }
                  >
                    <X size={12} />
                  </IconButton>
                </div>
              );
            })}
            <Button
              type="button"
              variant="quiet"
              size="small"
              disabled={disabled || conditions.length >= 12 || !fields.length}
              onClick={() => {
                const field =
                  fields.find((field) => field.type === "number") ?? fields[0];
                onChange({
                  ...settings,
                  conditions: [...conditions, initialCondition(field)],
                });
              }}
            >
              <Plus size={12} /> Add condition
            </Button>
            {conditions.some((condition) => condition.field === "amount") &&
              !conditions.some(
                (condition) => condition.field === "currency",
              ) && (
                <Text as="p" tone="muted" size="caption" xstyle={styles.note}>
                  Add a currency condition to keep monetary comparisons in one
                  currency.
                </Text>
              )}
          </Section>
          {settingsError && (
            <Text as="p" tone="danger" role="alert">
              {settingsError}
            </Text>
          )}
        </>
      )}
    </div>
  );
}
const currencies = Intl.supportedValuesOf("currency");

// A range requires a complete currency code. Keep the search local and only
// issue an edit for a selection, including valid codes missing from Intl.
function CurrencyPicker({
  label,
  value,
  disabled,
  onSelect,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  onSelect: (code: string) => void;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const code = query?.trim().toUpperCase() ?? "";
  const matches = /^[A-Z]{3}$/.test(code)
    ? [code]
    : currencies.filter((item) => item.startsWith(code));
  return (
    <SearchSelect
      label={label}
      value={value}
      disabled={disabled}
      query={query ?? ""}
      open={query !== null}
      items={matches.map((name) => ({ id: name, name }))}
      onOpenChange={(open) => setQuery(open ? (query ?? "") : null)}
      onQueryChange={setQuery}
      onSelect={(item) => {
        onSelect(item.id);
        setQuery(null);
      }}
    >
      {!matches.length && (
        <Text size="small">Enter a three-letter currency code.</Text>
      )}
    </SearchSelect>
  );
}

function ThresholdEditor({
  settings,
  metrics,
  disabled,
  onChange,
}: Parameters<typeof AlertRuleEditor>[0]) {
  const rule = settings.threshold!;
  const [expression, setExpression] = useState(rule.expression);
  const [previousValue, setPreviousValue] = useState(rule.expression);
  if (previousValue !== rule.expression) {
    setPreviousValue(rule.expression);
    setExpression(rule.expression);
  }
  let error = "";
  try {
    validateAlertSettings({ ...settings, threshold: { ...rule, expression } });
  } catch (reason) {
    error = (reason as Error).message;
  }
  const value = metrics
    ? evaluateExpression(
        expression,
        (name) =>
          metrics.variables[name] ??
          (metrics.metrics[name]
            ? {
                value: metrics.metrics[name].value,
                status: metrics.metrics[name].status,
                error: null,
              }
            : {
                value: null,
                status: "unavailable",
                error: "Unknown reference",
              }),
      )
    : undefined;
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.field)}>
        <Text size="small">Expression</Text>
        <ReferenceEditor
          label="Threshold expression"
          mode="expression"
          value={expression}
          disabled={disabled}
          references={referenceCatalog(metrics)}
          onChange={(expression) => {
            setExpression(expression);
            try {
              const next = { ...settings, threshold: { ...rule, expression } };
              validateAlertSettings(next);
              onChange(next);
            } catch {
              /* Keep unfinished text in the editor. */
            }
          }}
        />
      </div>
      {error && (
        <Text as="p" tone="danger" role="alert" data-unfinished-threshold="">
          {error}
        </Text>
      )}
      <Field layout="row" label="Target">
        <Input
          aria-label="Threshold target"
          type="number"
          step="any"
          value={rule.value}
          disabled={disabled}
          onChange={(event) => {
            if (Number.isFinite(event.target.valueAsNumber))
              onChange({
                ...settings,
                threshold: { ...rule, value: event.target.valueAsNumber },
              });
          }}
        />
      </Field>
      <Field layout="row" label="Repeat">
        <Select
          aria-label="Threshold repeat"
          value={rule.repeat}
          disabled={disabled}
          onValueChange={(selectedValue) =>
            onChange({
              ...settings,
              threshold: {
                ...rule,
                repeat: selectedValue as "once" | "crossing",
              },
            })
          }
          options={[
            { value: "once", label: "Once until reset" },
            { value: "crossing", label: "Every upward crossing" },
          ]}
        />
      </Field>
      <Text as="p" tone="muted" size="caption" xstyle={styles.note}>
        Current: {value?.value == null ? "—" : String(value.value)}
        {value?.status !== "fresh" ? " | waiting for fresh data" : ""}. The
        first reading sets a baseline. Reconnects keep crossing history.
      </Text>
      <Button
        variant="quiet"
        size="small"
        type="button"
        disabled={disabled}
        onClick={() =>
          onChange({
            ...settings,
            threshold: { ...rule, resetKey: crypto.randomUUID() },
          })
        }
      >
        Reset on next publish
      </Button>
    </div>
  );
}

const styles = stylex.create({
  conditionField: { gridColumn: "1 / 3" },
  remove: { gridColumn: "3", gridRow: "1" },
  root: { display: "grid", gap: space.md, minWidth: 0 },
  field: { display: "grid", gap: space.xs },
  condition: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) auto",
    gap: space.xs,
  },
  note: { marginBlock: 0, marginInline: 0 },
});
