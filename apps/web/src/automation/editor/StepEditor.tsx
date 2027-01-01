import { ResultBindings } from "./ResultBindings";
import { ScriptEditor } from "../scripting/ScriptEditor";
import { Section } from "../../ui/Section";
import { ElgatoStepEditor } from "../elgato/ElgatoStepEditor";
import { CoreStepEditor } from "./CoreStepEditor";
import { PointsStepEditor } from "./PointsStepEditor";
import { CoreControlEditor } from "./CoreControlEditor";
import { CoreDesktopStepEditor } from "./CoreDesktopStepEditor";
import { YoutubeChatEditor } from "../youtube/YoutubeChatEditor";
import { KickChatEditor } from "../kick/KickChatEditor";
import { TwitchChatEditor } from "../twitch/TwitchChatEditor";
import { ObsScreenshotEditor } from "../obs/ObsScreenshotEditor";
import { ObsColorSourceEditor } from "../obs/ObsColorSourceEditor";
import { ObsRelativeTransformEditor } from "../obs/ObsRelativeTransformEditor";
import { ObsRequestEditor } from "../obs/ObsRequestEditor";
import { StreamlabsWheelConnection } from "../../connections/StreamlabsWheelConnection";
import { DiscordStepEditor } from "../integrations/DiscordStepEditor";
import { ReferenceEditor } from "../../editor/ReferenceEditor";
import type { Reference } from "../../editor/reference-editing";
import { RuntimeValueEditor } from "./RuntimeValueEditor";
import { MidiOutputEditor } from "../media/MidiOutputEditor";
import { AutomationVariables, TemplateInput } from "./TemplateInput";
import { Plus, X } from "lucide-react";
import { automationForm } from "../form.styles";
import { AutomationAudioEditor } from "../media/AudioEditor";
import { AutomationHttpEditor } from "./HttpEditor";
import { useAutomationObsConnections } from "../AutomationCatalogContext";
import {
  ObsConnectionSelect,
  ObsResourceStatus,
  useObsResources,
} from "../obs/ObsConnectionSelect";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  isAutomationScalar,
  automationObsFields,
  automationObsConditionKey,
  automationObsConditions,
  isCustomObsRequest,
  obsMediaActions,
} from "@stream3/contracts";
import { CalculationEditor } from "./CalculationEditor";
import type {
  AccountConnection,
  KickBotStatus,
  YoutubeBotStatus,
  TwitchBotStatus,
  AutomationStep,
  AutomationCondition,
  AutomationSaved,
  ApiOutput,
} from "@stream3/contracts";
import { AutomationPlatformEditor } from "./PlatformEditor";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { AutomationBadge } from "../appearance";
import { Button, IconButton } from "../../ui/Button";
import { Field, Input } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { SearchPicker } from "../../ui/SearchPicker";
import { Text } from "../../ui/Text";
import { OperationError } from "../../ui/OperationError";
import { CheckboxField } from "../../ui/Checkbox";
import { space } from "../../ui/tokens.stylex";
export const options = (values: readonly string[]) =>
  values.map((value) => ({ value, label: value }));
export { condition, steps } from "./step-defaults";

type QueueWait = Extract<
  Extract<AutomationStep, { type: "enqueue" }>["completion"],
  { type: "wait" }
>;
function QueueWaitOptions({
  wait,
  change,
}: {
  wait: QueueWait;
  change: (next: QueueWait) => void;
}) {
  const { parallel } = wait;
  const values = (next: NonNullable<QueueWait["parallel"]>["values"]) => {
    if (parallel) change({ ...wait, parallel: { ...parallel, values: next } });
  };
  return (
    <>
      <CheckboxField
        label="Cancel children when cancelled or timed out"
        checked={!!wait.cancelChildren}
        onCheckedChange={(cancelChildren) =>
          change({ ...wait, cancelChildren })
        }
      />
      <CheckboxField
        label="Run once per value"
        checked={!!parallel}
        onCheckedChange={(enabled) =>
          change({
            ...wait,
            parallel: enabled
              ? { argument: "item", values: ["", ""] }
              : undefined,
          })
        }
      />
      {parallel && (
        <>
          <Field label="Branch argument">
            <Input
              value={parallel.argument}
              onChange={(event) =>
                change({
                  ...wait,
                  parallel: { ...parallel, argument: event.target.value },
                })
              }
            />
          </Field>
          <Text size="small" tone="muted">
            Each value queues this action with its own argument. The queue sets
            how many run at once. Results appear in input order under{" "}
            <code>branches</code> after every child finishes.
          </Text>
          {parallel.values.map((value, index) => (
            <div key={index} {...stylex.props(styles.branchRow)}>
              <Field label={"Value " + (index + 1)}>
                <RuntimeValueEditor
                  value={value}
                  change={(item) => values(parallel.values.with(index, item))}
                />
              </Field>
              <IconButton
                title="Remove branch"
                label={"Remove branch " + (index + 1)}
                variant="quiet"
                disabled={parallel.values.length <= 2}
                onClick={() =>
                  values(parallel.values.filter((_, i) => i !== index))
                }
              >
                <X size={14} />
              </IconButton>
            </div>
          ))}
          <Button
            size="small"
            xstyle={styles.addArgument}
            disabled={parallel.values.length >= 4}
            onClick={() => values([...parallel.values, ""])}
          >
            <Plus size={14} /> Add branch
          </Button>
        </>
      )}
    </>
  );
}

function ValueEditor({
  value,
  change,
  template = true,
}: {
  template?: boolean;
  value: AutomationCondition["value"];
  change: (value: AutomationCondition["value"]) => void;
}) {
  const kind = value === null ? "null" : typeof value;
  return (
    <div {...stylex.props(styles.row)}>
      <Select
        aria-label="Value type"
        xstyle={automationForm.valueType}
        value={kind}
        options={options(["string", "number", "boolean", "null"])}
        onValueChange={(v) =>
          change(
            v === "number"
              ? 0
              : v === "boolean"
                ? false
                : v === "null"
                  ? null
                  : "",
          )
        }
      />
      {kind === "boolean" ? (
        <CheckboxField
          label="True"
          checked={value === true}
          onCheckedChange={change}
        />
      ) : kind === "string" && template ? (
        <TemplateInput label="Value" value={String(value)} onChange={change} />
      ) : kind !== "null" ? (
        <Input
          aria-label="Value"
          xstyle={automationForm.value}
          type={kind === "number" ? "number" : "text"}
          value={String(value)}
          onChange={(e) =>
            change(kind === "number" ? Number(e.target.value) : e.target.value)
          }
        />
      ) : null}
    </div>
  );
}
export function ConditionEditor({
  value,
  change,
  variables = [],
  references,
}: {
  variables?: readonly string[];
  references?: readonly Reference[];
  value: AutomationCondition;
  change: (value: AutomationCondition) => void;
}) {
  const { connections, connectionError, retry, loading } =
    useAutomationObsConnections();
  const fields: Reference[] = [
    ...automationObsFields.map((field) => ({
      name: field.name,
      kind: "variable" as const,
      detail: `${field.label} / ${field.type} / current production state`,
    })),
    ...connections.flatMap((connection) =>
      automationObsFields.map((field) => ({
        name: automationObsConditionKey(field.name, connection.id),
        kind: "variable" as const,
        detail: `OBS · ${connection.name} / ${field.label} / ${field.type}${connection.connected ? "" : " / offline"}`,
      })),
    ),
    ...(references ??
      variables.map((name) => ({
        name,
        kind: "variable" as const,
        detail: "Trigger, step or workspace value",
      }))),
  ].filter(
    (field, index, items) =>
      items.findIndex((other) => other.name === field.name) === index,
  );
  const choices = [
    ...automationObsConditions.map((item) => ({
      ...item,
      category: "Production",
      searchText: "stream streaming recording connection",
      detail: "Current production state",
    })),
    ...connections.flatMap((connection) =>
      automationObsConditions.map((item) => ({
        key: automationObsConditionKey(item.key, connection.id),
        label: `${connection.name} · ${item.label}`,
        condition: {
          ...item.condition,
          field: automationObsConditionKey(item.condition.field, connection.id),
        },
        category: "OBS Studio",
        searchText: "stream streaming recording connection",
        detail: connection.connected ? "OBS Studio" : "OBS Studio / offline",
      })),
    ),
    ...fields.map((field) => ({
      key: `field:${field.name}`,
      label: field.name,
      detail: field.detail,
      searchText: field.detail,
      category: field.name.startsWith("obs.")
        ? "Production"
        : field.name.startsWith("global.")
          ? "Global values"
          : field.name.startsWith("metric.")
            ? "Metrics"
            : field.name.startsWith("variable.")
              ? "Workspace variables"
              : "Trigger and step fields",
      condition: {
        field: field.name,
        operator: "exists" as const,
        value: null,
      },
    })),
  ];
  return (
    <div {...stylex.props(styles.stack)}>
      <SearchPicker
        itemLabel="condition"
        label="Choose condition"
        searchLabel="Search conditions"
        fallback={value.field || "Choose a condition…"}
        options={choices}
        value={choices.find(
          (item) =>
            item.condition.field === value.field &&
            item.condition.operator === value.operator &&
            item.condition.value === value.value,
        )}
        onSelect={(item) => change({ ...item.condition })}
      />
      {connectionError && (
        <OperationError
          message="OBS Studio conditions unavailable. Your field is kept."
          retry={retry}
          disabled={loading}
        />
      )}
      <Field label="Condition field">
        <ReferenceEditor
          label="Condition field"
          mode="field"
          value={value.field}
          references={fields}
          onChange={(field) => change({ ...value, field })}
          placeholder="Choose a field, global value or metric"
        />
      </Field>
      {fields.find((ref) => ref.name === value.field)?.detail && (
        <Text size="small" tone="muted">
          {fields.find((ref) => ref.name === value.field)?.detail}
        </Text>
      )}
      <Select
        aria-label="Comparison"
        value={value.operator}
        options={Object.entries(conditionOperators).map(([value, label]) => ({
          value,
          label,
        }))}
        onValueChange={(operator) => {
          if (Object.hasOwn(conditionOperators, operator))
            change({
              ...value,
              operator: operator as AutomationCondition["operator"],
            });
        }}
      />
      {value.operator !== "exists" && value.operator !== "not-exists" && (
        <ValueEditor
          template={false}
          value={value.value}
          change={(v) => change({ ...value, value: v })}
        />
      )}
    </div>
  );
}
const conditionOperators = {
  equals: "Equals",
  "not-equals": "Does not equal",
  contains: "Contains",
  "starts-with": "Starts with",
  "ends-with": "Ends with",
  greater: "Greater than",
  "greater-or-equal": "At least",
  less: "Less than",
  "less-or-equal": "At most",
  exists: "Exists",
  "not-exists": "Does not exist",
} satisfies Record<AutomationCondition["operator"], string>;
export type ResourceCatalog = ApiOutput<"/api/automations/catalog">;
function ResourcePicker({
  label,
  value,
  values,
  change,
}: {
  label: string;
  value: string;
  values: readonly string[];
  change: (value: string) => void;
}) {
  const choices = values.map((name) => ({ key: name, label: name }));
  return (
    <SearchPicker
      label={label}
      searchLabel={`Search ${label.toLowerCase()}`}
      options={choices}
      value={choices.find((item) => item.key === value)}
      fallback={
        value ? `${value} / unavailable` : `Choose ${label.toLowerCase()}`
      }
      onSelect={(item) => change(item.key)}
    />
  );
}
function StepProperties({
  accounts = [],
  kickBot,
  youtubeBot,
  twitchBot,
  step,
  change,
  definitions,
  catalog: builtIn,
  client,
  active,
  variables = [],
}: {
  variables?: readonly string[];
  accounts?: readonly AccountConnection[];
  kickBot?: KickBotStatus;
  youtubeBot?: YoutubeBotStatus;
  twitchBot?: TwitchBotStatus;
  catalog: ResourceCatalog | null;
  client: Stream3Client;
  active: boolean;
  step: AutomationStep;
  change: (value: AutomationStep) => void;
  bindingPaths?: readonly string[];
  definitions: AutomationSaved[];
}) {
  const scene =
    step.type === "obs" &&
    (step.operation.type === "hide-sources" ||
      step.operation.type === "random-source-visible")
      ? step.operation.target.type === "group"
        ? step.operation.target.scene
        : undefined
      : step.type === "obs" &&
          (step.operation.type === "screenshot" ||
            step.operation.type === "random-filter-state" ||
            step.operation.type === "filter-state" ||
            step.operation.type === "hide-filters")
        ? step.operation.target.type === "source"
          ? step.operation.target.scene
          : undefined
        : (step.type === "obs" || step.type === "obs-read") &&
            "scene" in step.operation
          ? step.operation.scene
          : undefined;
  const source =
    step.type === "obs" && step.operation.type === "filter"
      ? step.operation.name
      : step.type === "obs" && step.operation.type === "filter-state"
        ? step.operation.target.type === "scene"
          ? step.operation.target.scene
          : step.operation.target.name
        : undefined;

  const isProduction =
    step.type === "obs" ||
    step.type === "obs-read" ||
    step.type === "obs-request";
  const connectionId = isProduction ? step.connectionId : undefined;
  const appTarget = connectionId?.startsWith("$");
  const external = !!connectionId && !appTarget;
  const { catalog, detail, resourceError, loading } = useObsResources({
    client,
    active,
    catalog: builtIn,
    connectionId,
    scene,
    source,
  });
  const target = isProduction && (
    <ObsConnectionSelect
      value={connectionId}
      onChange={(id) => {
        const next = { ...step };
        if (id) next.connectionId = id;
        else delete next.connectionId;
        change(next);
      }}
    />
  );
  const status = isProduction && (
    <ObsResourceStatus
      connectionId={connectionId}
      loading={loading}
      error={resourceError ?? catalog?.obs.error}
      connected={catalog?.obs.connected}
    />
  );
  switch (step.type) {
    case "script":
      return <ScriptEditor step={step} change={change} client={client} />;
    case "calculate":
      return (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Result name">
            <Input
              aria-label="Calculated value name"
              value={step.key}
              onChange={(e) => change({ ...step, key: e.target.value })}
            />
          </Field>
          <CalculationEditor
            operation={step.operation}
            change={(operation) => change({ ...step, operation })}
          />
        </>
      );
    case "signal": {
      const operation = step.operation;
      return (
        <>
          <TemplateInput
            label="Signal name"
            value={operation.name}
            onChange={(name) =>
              change({ ...step, operation: { ...operation, name } })
            }
          />
          <TemplateInput
            label="Correlation"
            value={operation.correlation}
            onChange={(correlation) =>
              change({ ...step, operation: { ...operation, correlation } })
            }
          />
          {operation.type === "wait" ? (
            <NumberField
              label="Timeout"
              unit="sec"
              value={operation.timeoutMs / 1000}
              min={0.001}
              max={900}
              step={1}
              change={(seconds) =>
                change({
                  ...step,
                  operation: {
                    ...operation,
                    timeoutMs: Math.round(seconds * 1000),
                  },
                })
              }
            />
          ) : (
            <RuntimeValueEditor
              objectOnly
              value={operation.fields}
              change={(fields) => {
                if (
                  fields !== null &&
                  typeof fields === "object" &&
                  !Array.isArray(fields)
                )
                  change({ ...step, operation: { ...operation, fields } });
              }}
            />
          )}
          {operation.type === "emit" && (
            <>
              <CheckboxField
                label="Queue until a waiter arrives"
                checked={operation.queue !== false}
                onCheckedChange={(queue) =>
                  change({ ...step, operation: { ...operation, queue } })
                }
              />
              <CheckboxField
                label="Include available arguments"
                checked={operation.includeArguments === true}
                onCheckedChange={(includeArguments) =>
                  change({
                    ...step,
                    operation: { ...operation, includeArguments },
                  })
                }
              />
            </>
          )}
        </>
      );
    }
    case "try":
      return null;
    case "catch":
      return (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Outcome">
            <Select
              aria-label="Failure outcome"
              value={step.outcome}
              options={[
                { value: "failure", label: "Confirmed failure" },
                { value: "unknown", label: "Unknown outcome" },
              ]}
              onValueChange={(outcome) => {
                if (outcome === "failure" || outcome === "unknown")
                  change({ ...step, outcome });
              }}
            />
          </Field>
        </>
      );
    case "foreach":
      return (
        <>
          <TemplateInput
            label="Collection"
            value={step.collection}
            onChange={(collection) => change({ ...step, collection })}
          />
          <Field layout="row" xstyle={automationForm.field} label="Item name">
            <Input
              aria-label="For each item name"
              value={step.item}
              onChange={(e) => change({ ...step, item: e.target.value })}
            />
          </Field>
          <Field
            layout="row"
            xstyle={automationForm.field}
            label="Iteration name"
          >
            <Input
              aria-label="Iteration name"
              placeholder="Optional, e.g. index"
              value={step.iteration ?? ""}
              onChange={(e) =>
                change({ ...step, iteration: e.target.value || undefined })
              }
            />
          </Field>
          <NumberField
            label="Maximum items"
            unit=""
            value={step.maxItems}
            min={1}
            max={100}
            step={1}
            change={(maxItems) => change({ ...step, maxItems })}
          />
        </>
      );
    case "repeat":
    case "while":
      return (
        <>
          {step.type === "while" && (
            <ConditionEditor
              variables={variables}
              value={step.condition}
              change={(condition) => change({ ...step, condition })}
            />
          )}
          <NumberField
            label={
              step.type === "repeat" ? "Repetitions" : "Maximum iterations"
            }
            unit=""
            value={step.type === "repeat" ? step.count : step.maxIterations}
            min={1}
            max={100}
            step={1}
            change={(count) =>
              change(
                step.type === "repeat"
                  ? { ...step, count }
                  : { ...step, maxIterations: count },
              )
            }
          />
          <Field
            layout="row"
            xstyle={automationForm.field}
            label="Iteration name"
          >
            <Input
              aria-label="Iteration name"
              placeholder="Optional, e.g. index"
              value={step.iteration ?? ""}
              onChange={(e) =>
                change({ ...step, iteration: e.target.value || undefined })
              }
            />
          </Field>
        </>
      );
    case "break":
      return null;
    case "continue":
      return null;
    case "log":
      return (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Level">
            <Select
              aria-label="Log level"
              value={step.level ?? "info"}
              options={options(["debug", "info", "warning"])}
              onValueChange={(value) => {
                const level = (["debug", "info", "warning"] as const).find(
                  (level) => level === value,
                );
                if (level) change({ ...step, level });
              }}
            />
          </Field>
          <TemplateInput
            label="Log message"
            value={step.message}
            onChange={(message) => change({ ...step, message })}
          />
          {Object.entries(step.fields).map(([key, value], index) => (
            <div key={index} {...stylex.props(styles.stack)}>
              <Field layout="row" xstyle={automationForm.field} label="Field">
                <Input
                  aria-label={`Log field ${index + 1} name`}
                  value={key}
                  onChange={(e) => {
                    const name = e.target.value;
                    if (name !== key && Object.hasOwn(step.fields, name))
                      return;
                    change({
                      ...step,
                      fields: Object.fromEntries(
                        Object.entries(step.fields).map(([k, v]) => [
                          k === key ? name : k,
                          v,
                        ]),
                      ),
                    });
                  }}
                />
              </Field>
              <RuntimeValueEditor
                value={value}
                change={(value) =>
                  change({ ...step, fields: { ...step.fields, [key]: value } })
                }
              />
              <Button
                variant="quiet"
                size="small"
                onClick={() =>
                  change({
                    ...step,
                    fields: Object.fromEntries(
                      Object.entries(step.fields).filter(
                        ([name]) => name !== key,
                      ),
                    ),
                  })
                }
              >
                Remove field
              </Button>
            </div>
          ))}
          <Button
            variant="quiet"
            size="small"
            disabled={Object.keys(step.fields).length >= 64}
            onClick={() => {
              let index = 1;
              while (Object.hasOwn(step.fields, `field${index}`)) index++;
              change({
                ...step,
                fields: { ...step.fields, [`field${index}`]: "" },
              });
            }}
          >
            <Plus size={12} />
            Add field
          </Button>
        </>
      );
    case "switch":
      return (
        <Field layout="row" xstyle={automationForm.field} label="Field">
          <Input
            aria-label="Switch field"
            value={step.field}
            onChange={(e) => change({ ...step, field: e.target.value })}
          />
        </Field>
      );
    case "case":
      return (
        <ValueEditor
          value={step.value}
          change={(value) => change({ ...step, value })}
        />
      );
    case "default":
      return null;
    case "random":
      return null;
    case "choice":
      return (
        <NumberField
          label="Weight"
          unit=""
          value={step.weight}
          min={1}
          max={1000}
          step={1}
          change={(weight) => change({ ...step, weight })}
        />
      );
    case "core":
      return (
        <CoreStepEditor
          bindings={step.bindings}
          operation={step.operation}
          change={(operation) => change({ ...step, operation })}
        />
      );
    case "points":
      return (
        <PointsStepEditor
          bindings={step.bindings}
          operation={step.operation}
          change={(operation) => change({ ...step, operation })}
        />
      );
    case "core-control":
      return (
        <CoreControlEditor
          bindings={step.bindings}
          definitions={definitions}
          operation={step.operation}
          change={(operation) => change({ ...step, operation })}
        />
      );
    case "elgato":
      return (
        <ElgatoStepEditor
          client={client}
          operation={step.operation}
          change={(operation) => change({ ...step, operation })}
        />
      );
    case "core-desktop":
      return (
        <CoreDesktopStepEditor
          operation={step.operation}
          change={(operation) => change({ ...step, operation })}
        />
      );
    case "quote":
      return (
        <>
          <Field
            layout="row"
            xstyle={automationForm.field}
            label="Quote action"
          >
            <Select
              value={step.operation.type}
              options={options([
                "random",
                "get",
                "search",
                "show",
                "count",
                "add",
                "remove",
              ])}
              onValueChange={(type) =>
                change({
                  ...step,
                  operation:
                    type === "random" || type === "count"
                      ? { type }
                      : type === "search"
                        ? { type, by: "text", query: "{{args}}" }
                        : type === "add"
                          ? { type, text: "", author: "{{name}}" }
                          : {
                              type: type as "get" | "remove" | "show",
                              id: "{{command.id}}",
                            },
                })
              }
            />
          </Field>
          {(step.operation.type === "get" ||
            step.operation.type === "show" ||
            step.operation.type === "remove") && (
            <Field layout="row" xstyle={automationForm.field} label="Quote ID">
              <TemplateInput
                label="Quote ID"
                value={step.operation.id}
                onChange={(value) => {
                  if (
                    step.operation.type === "get" ||
                    step.operation.type === "show" ||
                    step.operation.type === "remove"
                  )
                    change({
                      ...step,
                      operation: { ...step.operation, id: value },
                    });
                }}
              />
            </Field>
          )}
          {step.operation.type === "search" && (
            <>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Search by"
              >
                <Select
                  aria-label="Search by"
                  value={step.operation.by}
                  options={[
                    { value: "text", label: "Text or author" },
                    { value: "position", label: "Position" },
                    { value: "id", label: "Stable ID" },
                  ]}
                  onValueChange={(by) => {
                    if (
                      step.operation.type === "search" &&
                      (by === "text" || by === "position" || by === "id")
                    )
                      change({ ...step, operation: { ...step.operation, by } });
                  }}
                />
              </Field>
              <Field label="Quote query">
                <TemplateInput
                  label="Quote query"
                  value={step.operation.query}
                  onChange={(query) => {
                    if (step.operation.type === "search")
                      change({
                        ...step,
                        operation: { ...step.operation, query },
                      });
                  }}
                />
              </Field>
              <Text tone="muted">
                {step.operation.by === "text"
                  ? "Match every word or quoted phrase. One match is chosen at random."
                  : step.operation.by === "position"
                    ? "Use 1 for the first quote or -1 for the latest."
                    : "Quote IDs stay the same when other quotes are deleted."}
              </Text>
            </>
          )}
          {step.operation.type === "remove" && (
            <Field label="Expected revision (optional)">
              <TemplateInput
                label="Expected revision"
                value={step.operation.expectedRevision ?? ""}
                onChange={(value) => {
                  if (step.operation.type === "remove")
                    change({
                      ...step,
                      operation: {
                        ...step.operation,
                        expectedRevision: value || undefined,
                      },
                    });
                }}
              />
            </Field>
          )}
          {step.operation.type === "add" && (
            <>
              <Field label="Quote text">
                <TemplateInput
                  label="Quote text"
                  multiline
                  value={step.operation.text}
                  onChange={(value) => {
                    if (step.operation.type === "add")
                      change({
                        ...step,
                        operation: { ...step.operation, text: value },
                      });
                  }}
                />
              </Field>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Quote author"
              >
                <TemplateInput
                  label="Quote author"
                  value={step.operation.author}
                  onChange={(value) => {
                    if (step.operation.type === "add")
                      change({
                        ...step,
                        operation: {
                          ...step.operation,
                          author: value,
                        },
                      });
                  }}
                />
              </Field>
            </>
          )}
        </>
      );
    case "midi":
      return (
        <MidiOutputEditor
          message={step.message}
          change={(message) => change({ ...step, message })}
          client={client}
          active={active}
        />
      );
    case "audio":
      return (
        <AutomationAudioEditor
          operation={step.operation}
          change={(operation) => change({ ...step, operation })}
          client={client}
          active={active}
        />
      );
    case "first-words-reset":
      return null;
    case "streamlabs-wheel":
      return <StreamlabsWheelConnection client={client} active={active} />;
    case "discord":
      return (
        <DiscordStepEditor
          step={step}
          change={change}
          client={client}
          active={active}
        />
      );
    case "http":
      return (
        <AutomationHttpEditor
          request={step.request}
          change={(request) => change({ ...step, request })}
        />
      );
    case "platform":
      return (
        <AutomationPlatformEditor
          accounts={accounts}
          twitchBot={twitchBot}
          active={active}
          client={client}
          operation={step.operation}
          change={(operation) => change({ ...step, operation })}
        />
      );
    case "chat": {
      if (step.provider === "twitch")
        return (
          <TwitchChatEditor
            twitchBot={twitchBot}
            step={{ ...step, provider: "twitch" }}
            change={change}
            accounts={accounts}
          />
        );
      if (step.provider === "kick")
        return (
          <KickChatEditor
            step={{ ...step, provider: "kick" }}
            change={change}
            accounts={accounts}
            kickBot={kickBot}
          />
        );
      return (
        <YoutubeChatEditor
          step={{ ...step, provider: "youtube" }}
          change={change}
          accounts={accounts}
          youtubeBot={youtubeBot}
        />
      );
    }

    case "delay":
      return (
        <NumberField
          xstyle={automationForm.number}
          label="Wait"
          unit="ms"
          value={step.milliseconds}
          min={0}
          max={300000}
          step={100}
          change={(milliseconds) => change({ ...step, milliseconds })}
        />
      );
    case "value":
      return (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Name">
            <Input
              aria-label="Value name"
              value={step.key}
              onChange={(e) => change({ ...step, key: e.target.value })}
            />
          </Field>

          <Field layout="row" xstyle={automationForm.field} label="Operation">
            <Select
              value={step.operation}
              options={[
                { value: "set", label: "Set" },
                { value: "increment", label: "Increment" },
                { value: "max", label: "Keep maximum" },
                { value: "compare-set", label: "Compare and set" },
              ]}
              onValueChange={(operation) =>
                change({
                  ...step,
                  operation: operation as typeof step.operation,
                  ...(operation === "compare-set"
                    ? { expectation: step.expectation ?? { type: "missing" } }
                    : {}),
                })
              }
            />
          </Field>
          {step.operation === "compare-set" && (
            <>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Expected state"
              >
                <Select
                  value={step.expectation?.type ?? "missing"}
                  options={[
                    { value: "missing", label: "Missing" },
                    { value: "value", label: "Equals value" },
                  ]}
                  onValueChange={(type) =>
                    change({
                      ...step,
                      expectation:
                        type === "missing"
                          ? { type }
                          : { type: "value", value: null },
                    })
                  }
                />
              </Field>
              {step.expectation?.type === "value" && (
                <RuntimeValueEditor
                  value={step.expectation.value}
                  change={(value) =>
                    change({ ...step, expectation: { type: "value", value } })
                  }
                />
              )}
              <Text size="caption" tone="muted">
                Check the captured applied result before continuing. Missing and
                null are distinct.
              </Text>
            </>
          )}
          {step.operation === "set" || step.operation === "compare-set" ? (
            <RuntimeValueEditor
              value={step.value}
              change={(value) => change({ ...step, value })}
            />
          ) : (
            <ValueEditor
              value={isAutomationScalar(step.value) ? step.value : 0}
              change={(value) => change({ ...step, value })}
            />
          )}
        </>
      );
    case "if":
      return (
        <ConditionEditor
          variables={variables}
          value={step.condition}
          change={(condition) => change({ ...step, condition })}
        />
      );
    case "else":
      return null;
    case "end":
      return null;
    case "condition":
      return (
        <>
          <ConditionEditor
            variables={variables}
            value={step.condition}
            change={(condition) => change({ ...step, condition })}
          />
          <NumberField
            xstyle={automationForm.number}
            label="Steps to skip when false (0 stops)"
            unit=""
            value={step.skip}
            min={0}
            max={64}
            step={1}
            change={(skip) => change({ ...step, skip })}
          />
        </>
      );
    case "enqueue":
    case "call":
      return (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Execution">
            <SegmentedControl
              label="Call execution"
              value={step.type}
              options={(["call", "enqueue"] as const).map((type) => ({
                value: type,
                label: <AutomationBadge kind={{ entity: "step", type }} />,
              }))}
              onValueChange={(type) =>
                change(
                  type === "call"
                    ? {
                        type,
                        automationId: step.automationId,
                        arguments: step.arguments,
                        output: step.output,
                      }
                    : {
                        type: "enqueue",
                        automationId: step.automationId,
                        arguments: step.arguments,
                        output: step.output,
                        completion: { type: "wait", timeoutMs: 60000 },
                      },
                )
              }
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Action">
            <Select
              filterLabel="Filter actions"
              value={step.automationId}
              options={[
                { value: "", label: "Choose an action" },
                ...definitions.map((d) => ({
                  value: d.definition.id,
                  label:
                    step.type === "enqueue"
                      ? `${d.definition.name} / ${d.definition.queue}${d.enabled ? "" : " / Disabled"}`
                      : d.definition.name,
                })),
              ]}
              onValueChange={(automationId) =>
                change({ ...step, automationId })
              }
            />
          </Field>

          {step.type === "enqueue" && (
            <>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Continue"
              >
                <Select
                  value={
                    step.completion.type === "wait" && step.completion.guard
                      ? "guard"
                      : step.completion.type
                  }
                  options={[
                    { value: "wait", label: "After child completes" },
                    { value: "guard", label: "Only if child allows" },
                    { value: "continue", label: "Immediately" },
                  ]}
                  onValueChange={(type) =>
                    change({
                      ...step,
                      completion:
                        type === "wait" || type === "guard"
                          ? {
                              type: "wait",
                              timeoutMs: 60000,
                              ...(step.completion.type === "wait"
                                ? step.completion
                                : {}),
                              guard:
                                type === "guard"
                                  ? { field: "guard" }
                                  : undefined,
                            }
                          : { type: "continue" },
                    })
                  }
                />
              </Field>
              {step.completion.type === "wait" && step.completion.guard && (
                <Text size="small">
                  Child must finish normally with{" "}
                  <code>local.{step.completion.guard.field}</code> set to
                  “allow”. “deny”, Stop, and missing results block this
                  continuation. Child arguments are explicit; its entry
                  conditions are not evaluated.
                </Text>
              )}
              {step.completion.type === "wait" && (
                <NumberField
                  xstyle={automationForm.number}
                  label="Timeout"
                  unit="sec"
                  value={step.completion.timeoutMs / 1000}
                  min={0.001}
                  max={900}
                  step={1}
                  change={(seconds) =>
                    change({
                      ...step,
                      completion: {
                        ...step.completion,
                        type: "wait",
                        timeoutMs: Math.round(seconds * 1000),
                      },
                    })
                  }
                />
              )}
            </>
          )}
          {step.type === "enqueue" && step.completion.type === "wait" && (
            <QueueWaitOptions
              wait={step.completion}
              change={(completion) => change({ ...step, completion })}
            />
          )}
          <Text size="small" tone="muted">
            The initiating actor stays the viewer for viewer-scoped values. A
            selected target or lookup result does not change that actor. Pass
            child arguments explicitly.
          </Text>
          {Object.entries(step.arguments ?? {}).map(([name, value], index) => (
            <div key={index} {...stylex.props(styles.argumentRow)}>
              <Input
                aria-label={`Argument ${index + 1} name`}
                placeholder="Name"
                value={name}
                onChange={(e) => {
                  const next = e.target.value;
                  if (
                    next !== name &&
                    Object.hasOwn(step.arguments ?? {}, next)
                  )
                    return;
                  change({
                    ...step,
                    arguments: Object.fromEntries(
                      Object.entries(step.arguments ?? {}).map(
                        ([key, value]) => [key === name ? next : key, value],
                      ),
                    ),
                  });
                }}
              />
              <RuntimeValueEditor
                value={value}
                change={(value) =>
                  change({
                    ...step,
                    arguments: { ...step.arguments, [name]: value },
                  })
                }
              />
              <IconButton
                title="Remove argument"
                label={`Remove argument ${index + 1}`}
                variant="quiet"
                onClick={() =>
                  change({
                    ...step,
                    arguments: Object.fromEntries(
                      Object.entries(step.arguments ?? {}).filter(
                        ([key]) => key !== name,
                      ),
                    ),
                  })
                }
              >
                <X size={14} />
              </IconButton>
            </div>
          ))}
          <Button
            size="small"
            xstyle={styles.addArgument}
            disabled={Object.keys(step.arguments ?? {}).length >= 64}
            onClick={() => {
              let index = 1;
              while (Object.hasOwn(step.arguments ?? {}, `argument${index}`))
                index += 1;
              change({
                ...step,
                arguments: { ...step.arguments, [`argument${index}`]: "" },
              });
            }}
          >
            <Plus size={13} /> Add argument
          </Button>
        </>
      );
    case "alert": {
      const choices = (catalog?.alerts ?? []).map((alert) => ({
        ...alert,
        key: `${alert.overlayId}:${alert.layerId}`,
        label: `${alert.overlayName} / ${alert.layerName}`,
      }));
      return (
        <div {...stylex.props(styles.stack)}>
          <SearchPicker
            label="Published alert"
            searchLabel="Search published alerts"
            options={choices}
            value={choices.find(
              (item) =>
                item.overlayId === step.overlayId &&
                item.layerId === step.layerId,
            )}
            fallback={
              step.layerId
                ? "Saved alert unavailable"
                : "Choose a published alert"
            }
            onSelect={(item) =>
              change({
                ...step,
                overlayId: item.overlayId,
                layerId: item.layerId,
              })
            }
          />
        </div>
      );
    }
    case "stop":
      return null;
    case "obs-request":
      return (
        <>
          {target}
          {status}
          {connectionId && isCustomObsRequest(step.request) && (
            <Text tone="muted" size="small">
              When this action runs, the selected production target receives the
              request, including any bound secrets.
            </Text>
          )}
          <ObsRequestEditor
            client={client}
            request={step.request}
            onChange={(request) => change({ ...step, request })}
          />
        </>
      );
    case "obs-read": {
      const op = step.operation;

      return (
        <>
          {target}
          {"scene" in op && (
            <ResourcePicker
              label="Scene or group"
              value={op.scene}
              values={[
                ...(catalog?.obs.scenes ?? []),
                ...(catalog?.obs.groups ?? []),
              ]}
              change={(scene) =>
                change({ ...step, operation: { ...op, scene } })
              }
            />
          )}
          {"name" in op && (
            <ResourcePicker
              label={"scene" in op ? "Source" : "Input"}
              value={op.name}
              values={
                !("scene" in op)
                  ? (catalog?.obs.inputs ?? [])
                  : (detail?.obs.sources
                      .filter((source) => source.scene === op.scene)
                      .map((source) => source.name) ?? [])
              }
              change={(name) => change({ ...step, operation: { ...op, name } })}
            />
          )}
          {status}
        </>
      );
    }
    case "obs": {
      const op = step.operation;
      const editableSourceName =
        op.type === "source" ||
        op.type === "mute" ||
        op.type === "input-text" ||
        op.type === "input-url" ||
        op.type === "input-file";
      return (
        <>
          {target}
          {(op.type === "hide-sources" ||
            op.type === "random-source-visible") && (
            <>
              <Text size="small" tone="muted">
                {op.type === "hide-sources"
                  ? "Hides the currently visible direct children of this scene or group."
                  : "Shows one randomly selected hidden direct child. Already visible siblings stay visible."}
              </Text>
              <Field layout="row" xstyle={automationForm.field} label="Target">
                <Select
                  value={op.target.type}
                  options={[
                    { value: "scene", label: "Scene" },
                    { value: "group", label: "Group in scene" },
                  ]}
                  onValueChange={(type) =>
                    change({
                      ...step,
                      operation: {
                        ...op,
                        target:
                          type === "group"
                            ? { type, scene: op.target.scene, group: "" }
                            : { type: "scene", scene: op.target.scene },
                      },
                    })
                  }
                />
              </Field>
              <ResourcePicker
                label="Scene"
                value={op.target.scene}
                values={catalog?.obs.scenes ?? []}
                change={(scene) =>
                  change({
                    ...step,
                    operation: {
                      ...op,
                      target:
                        op.target.type === "group"
                          ? { ...op.target, scene, group: "" }
                          : { ...op.target, scene },
                    },
                  })
                }
              />
              {op.target.type === "group" && (
                <ResourcePicker
                  label="Group"
                  value={op.target.group}
                  values={
                    detail?.obs.sources
                      .filter(
                        (source) =>
                          source.scene === op.target.scene &&
                          source.isGroup === true,
                      )
                      .map((source) => source.name) ?? []
                  }
                  change={(group) =>
                    change({
                      ...step,
                      operation: {
                        ...op,
                        target: {
                          type: "group",
                          scene: op.target.scene,
                          group,
                        },
                      },
                    })
                  }
                />
              )}
            </>
          )}
          {(op.type === "random-filter-state" ||
            op.type === "filter-state" ||
            op.type === "hide-filters") && (
            <>
              <Text size="small" tone="muted">
                {op.target.type === "source"
                  ? "Filters belong to the source and affect every scene that uses it."
                  : "Scene filters affect the entire scene."}
                {op.type === "random-filter-state" &&
                  " One filter is chosen at random."}
              </Text>
              <Field layout="row" xstyle={automationForm.field} label="Target">
                <Select
                  value={op.target.type}
                  options={[
                    { value: "scene", label: "Scene" },
                    { value: "source", label: "Source in scene" },
                  ]}
                  onValueChange={(type) =>
                    change({
                      ...step,
                      operation: {
                        ...op,
                        target:
                          type === "source"
                            ? { type, scene: op.target.scene, name: "" }
                            : { type: "scene", scene: op.target.scene },
                      },
                    })
                  }
                />
              </Field>
              <ResourcePicker
                label="Scene"
                value={op.target.scene}
                values={catalog?.obs.scenes ?? []}
                change={(scene) =>
                  change({
                    ...step,
                    operation: {
                      ...op,
                      target:
                        op.target.type === "source"
                          ? { ...op.target, scene, name: "" }
                          : { ...op.target, scene },
                    },
                  })
                }
              />
              {op.target.type === "source" && (
                <ResourcePicker
                  label="Source"
                  value={op.target.name}
                  values={
                    detail?.obs.sources
                      .filter((item) => item.scene === op.target.scene)
                      .map((item) => item.name) ?? []
                  }
                  change={(name) =>
                    change({
                      ...step,
                      operation: {
                        ...op,
                        target: {
                          type: "source",
                          scene: op.target.scene,
                          name,
                        },
                      },
                    })
                  }
                />
              )}
              {(op.type === "filter-state" ||
                op.type === "random-filter-state") && (
                <>
                  {op.type === "filter-state" && (
                    <ResourcePicker
                      label="Filter"
                      value={op.filter}
                      values={
                        detail?.obs.filters
                          .filter(
                            (item) =>
                              item.source ===
                              (op.target.type === "scene"
                                ? op.target.scene
                                : op.target.name),
                          )
                          .map((item) => item.name) ?? []
                      }
                      change={(filter) =>
                        change({ ...step, operation: { ...op, filter } })
                      }
                    />
                  )}
                  <Field
                    layout="row"
                    xstyle={automationForm.field}
                    label="State"
                  >
                    <Select
                      value={op.state}
                      options={[
                        { value: "enabled", label: "Enabled" },
                        { value: "disabled", label: "Disabled" },
                        { value: "toggle", label: "Toggle" },
                      ]}
                      onValueChange={(state) =>
                        change({
                          ...step,
                          operation: { ...op, state: state as typeof op.state },
                        })
                      }
                    />
                  </Field>
                </>
              )}
            </>
          )}
          {op.type === "screenshot" && (
            <>
              <Field layout="row" xstyle={automationForm.field} label="Target">
                <Select
                  value={op.target.type}
                  options={[
                    { value: "scene", label: "Scene" },
                    { value: "source", label: "Source in scene" },
                  ]}
                  onValueChange={(type) =>
                    change({
                      ...step,
                      operation: {
                        ...op,
                        target:
                          type === "source"
                            ? { type, scene: op.target.scene, name: "" }
                            : { type: "scene", scene: op.target.scene },
                      },
                    })
                  }
                />
              </Field>
              <ResourcePicker
                label="Scene"
                value={op.target.scene}
                values={catalog?.obs.scenes ?? []}
                change={(scene) =>
                  change({
                    ...step,
                    operation: {
                      ...op,
                      target:
                        op.target.type === "source"
                          ? { ...op.target, scene, name: "" }
                          : { ...op.target, scene },
                    },
                  })
                }
              />
              {op.target.type === "source" && (
                <ResourcePicker
                  label="Source"
                  value={op.target.name}
                  values={
                    detail?.obs.sources
                      .filter((source) => source.scene === op.target.scene)
                      .map((source) => source.name) ?? []
                  }
                  change={(name) =>
                    change({
                      ...step,
                      operation: {
                        ...op,
                        target: {
                          type: "source",
                          scene: op.target.scene,
                          name,
                        },
                      },
                    })
                  }
                />
              )}
              <ObsScreenshotEditor
                external={external}
                operation={op}
                onChange={(operation) => change({ ...step, operation })}
              />
            </>
          )}
          {op.type === "color-source" && (
            <ObsColorSourceEditor
              color={op.color}
              onChange={(color) =>
                change({ ...step, operation: { ...op, color } })
              }
            />
          )}
          {(op.type === "flip" || op.type === "rotate") && (
            <ObsRelativeTransformEditor
              operation={op}
              onChange={(operation) => change({ ...step, operation })}
            />
          )}
          {op.type === "audio-track" && (
            <>
              <Field layout="row" xstyle={automationForm.field} label="Track">
                <Select
                  aria-label="Audio track"
                  value={String(op.track)}
                  options={[1, 2, 3, 4, 5, 6].map((track) => ({
                    value: String(track),
                    label: `Track ${track}`,
                  }))}
                  onValueChange={(value) =>
                    change({
                      ...step,
                      operation: { ...op, track: Number(value) },
                    })
                  }
                />
              </Field>
              <Field layout="row" xstyle={automationForm.field} label="State">
                <Select
                  aria-label="Audio track state"
                  value={op.state}
                  options={[
                    { value: "active", label: "Active" },
                    { value: "inactive", label: "Inactive" },
                    { value: "toggle", label: "Toggle" },
                  ]}
                  onValueChange={(value) =>
                    change({
                      ...step,
                      operation: { ...op, state: value as typeof op.state },
                    })
                  }
                />
              </Field>
            </>
          )}
          {op.type === "record-chapter" && (
            <>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Chapter name"
              >
                <TemplateInput
                  label="Chapter name"
                  value={op.chapterName}
                  onChange={(chapterName) =>
                    change({ ...step, operation: { ...op, chapterName } })
                  }
                />
              </Field>
            </>
          )}
          {op.type === "stream-state" && (
            <>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Streaming"
              >
                <Select
                  aria-label="Streaming state"
                  value={op.streaming ? "start" : "stop"}
                  options={[
                    { value: "start", label: "Start" },
                    { value: "stop", label: "Stop" },
                  ]}
                  onValueChange={(value) =>
                    change({
                      ...step,
                      operation: { ...op, streaming: value === "start" },
                    })
                  }
                />
              </Field>
              {appTarget ? (
                <Text tone="muted" size="small">
                  Check the production target in Apps before running this step.
                  Built-in streaming uses every selected destination in Live.
                </Text>
              ) : external ? (
                <Text tone="muted" size="small">
                  This {op.streaming ? "starts" : "stops"} streaming in OBS
                  Studio using its own output settings.
                </Text>
              ) : (
                op.streaming && (
                  <Text tone="muted" size="small">
                    Select destinations in Live before running this step. It
                    starts a broadcast to every selected destination.
                  </Text>
                )
              )}
            </>
          )}
          {op.type === "record-pause" && (
            <>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Recording state"
              >
                <Select
                  aria-label="Recording pause state"
                  value={op.paused ? "pause" : "resume"}
                  options={[
                    { value: "pause", label: "Pause" },
                    { value: "resume", label: "Resume" },
                  ]}
                  onValueChange={(value) =>
                    change({
                      ...step,
                      operation: { ...op, paused: value === "pause" },
                    })
                  }
                />
              </Field>
            </>
          )}
          {op.type === "audio-balance" && (
            <NumberField
              label="Audio balance"
              unit=""
              min={0}
              max={1}
              step={0.05}
              value={op.balance}
              change={(balance) =>
                change({ ...step, operation: { ...op, balance } })
              }
            />
          )}
          {op.type === "audio-sync" && (
            <NumberField
              label="Audio sync offset"
              unit="ms"
              min={-950}
              max={20000}
              step={1}
              value={op.milliseconds}
              change={(milliseconds) =>
                change({ ...step, operation: { ...op, milliseconds } })
              }
            />
          )}
          {op.type === "studio-mode" && (
            <CheckboxField
              label="Studio mode enabled"
              checked={op.enabled}
              onCheckedChange={(enabled) =>
                change({ ...step, operation: { ...op, enabled } })
              }
            />
          )}
          {(op.type === "source" ||
            op.type === "transform" ||
            op.type === "flip" ||
            op.type === "rotate" ||
            op.type === "color-source") && (
            <>
              <ResourcePicker
                label="Scene or group"
                value={op.scene}
                values={[
                  ...(catalog?.obs.scenes ?? []),
                  ...(catalog?.obs.groups ?? []),
                ]}
                change={(scene) =>
                  change({ ...step, operation: { ...op, scene, name: "" } })
                }
              />
              {op.type === "source" && (
                <Field label="Visibility state">
                  <Select
                    aria-label="Visibility state"
                    value={String(op.visible)}
                    options={[
                      { value: "true", label: "Visible" },
                      { value: "false", label: "Hidden" },
                      { value: "toggle", label: "Toggle" },
                    ]}
                    onValueChange={(value) =>
                      change({
                        ...step,
                        operation: {
                          ...op,
                          visible:
                            value === "toggle" ? "toggle" : value === "true",
                        },
                      })
                    }
                  />
                </Field>
              )}
            </>
          )}
          {op.type === "input-text" && (
            <Field label="Text content">
              <TemplateInput
                label="Text content"
                multiline
                value={op.text}
                onChange={(value) =>
                  change({
                    ...step,
                    operation: { ...op, text: value },
                  })
                }
              />
            </Field>
          )}
          {op.type === "input-url" && (
            <Field
              layout="row"
              xstyle={automationForm.field}
              label="Browser URL"
            >
              <TemplateInput
                label="Browser URL"
                value={op.url}
                onChange={(value) =>
                  change({ ...step, operation: { ...op, url: value } })
                }
              />
            </Field>
          )}
          {op.type === "input-file" && (
            <Field
              label="File path"
              description={
                external
                  ? "Use a path on the OBS Studio computer. URL imports require the built-in engine."
                  : undefined
              }
            >
              <TemplateInput
                label="File path"
                value={op.path}
                onChange={(value) =>
                  change({
                    ...step,
                    operation: { ...op, path: value },
                  })
                }
              />
            </Field>
          )}
          {op.type === "replay" && (
            <>
              <Field
                layout="row"
                xstyle={automationForm.field}
                label="Replay action"
              >
                <Select
                  aria-label="Replay action"
                  value={op.action}
                  options={options(["start", "stop", "save"])}
                  onValueChange={(action) =>
                    change({
                      ...step,
                      operation: { ...op, action: action as typeof op.action },
                    })
                  }
                />
              </Field>
            </>
          )}
          {op.type === "transform" &&
            (["x", "y", "scaleX", "scaleY", "rotation"] as const).map((key) => (
              <NumberField
                xstyle={automationForm.number}
                key={key}
                label={
                  {
                    x: "Position X",
                    y: "Position Y",
                    scaleX: "Scale X",
                    scaleY: "Scale Y",
                    rotation: "Rotation",
                  }[key]
                }
                unit={
                  key === "rotation" ? "°" : key.startsWith("scale") ? "" : "px"
                }
                min={
                  key.startsWith("scale")
                    ? -100
                    : key === "rotation"
                      ? -360
                      : -100000
                }
                max={
                  key.startsWith("scale")
                    ? 100
                    : key === "rotation"
                      ? 360
                      : 100000
                }
                step={key.startsWith("scale") ? 0.1 : 1}
                value={op[key]}
                change={(value) =>
                  change({ ...step, operation: { ...op, [key]: value } })
                }
              />
            ))}
          {op.type === "filter" && (
            <>
              <ResourcePicker
                label="Filter"
                value={op.filter}
                values={
                  detail?.obs.filters
                    .filter((item) => item.source === op.name)
                    .map((item) => item.name) ?? []
                }
                change={(filter) =>
                  change({ ...step, operation: { ...op, filter } })
                }
              />
              <CheckboxField
                label="Enabled"
                checked={op.enabled}
                onCheckedChange={(enabled) =>
                  change({ ...step, operation: { ...op, enabled } })
                }
              />
            </>
          )}
          {op.type === "media" && (
            <Select
              aria-label="Media action"
              value={op.action}
              options={options(obsMediaActions)}
              onValueChange={(action) =>
                change({
                  ...step,
                  operation: { ...op, action: action as typeof op.action },
                })
              }
            />
          )}

          {"name" in op &&
            !(appTarget && (op.type === "scene" || editableSourceName)) && (
              <ResourcePicker
                label={
                  op.type === "scene"
                    ? "Scene"
                    : op.type === "source" ||
                        op.type === "transform" ||
                        op.type === "flip" ||
                        op.type === "rotate" ||
                        op.type === "color-source"
                      ? "Source"
                      : "Input"
                }
                value={op.name ?? ""}
                values={
                  op.type === "scene"
                    ? (catalog?.obs.scenes ?? [])
                    : op.type === "source" ||
                        op.type === "transform" ||
                        op.type === "flip" ||
                        op.type === "rotate" ||
                        op.type === "color-source"
                      ? (detail?.obs.sources
                          .filter((item) => item.scene === op.scene)
                          .map((item) => item.name) ?? [])
                      : op.type === "filter"
                        ? Array.from(
                            new Set([
                              ...(catalog?.obs.inputs ?? []),
                              ...(catalog?.obs.scenes ?? []),
                              ...(catalog?.obs.groups ?? []),
                            ]),
                          )
                        : (catalog?.obs.inputs ?? [])
                }
                change={(name) =>
                  change({ ...step, operation: { ...op, name } })
                }
              />
            )}
          {(op.type === "mute" ||
            op.type === "input-text" ||
            op.type === "input-url" ||
            op.type === "input-file") && (
            <>
              <CheckboxField
                label="Limit to a scene or group"
                checked={op.scene !== undefined}
                onCheckedChange={(checked) =>
                  change({
                    ...step,
                    operation: { ...op, scene: checked ? "" : undefined },
                  })
                }
              />
              {op.scene !== undefined && (
                <ResourcePicker
                  label="Scene or group"
                  value={op.scene}
                  values={[
                    ...(catalog?.obs.scenes ?? []),
                    ...(catalog?.obs.groups ?? []),
                  ]}
                  change={(scene) =>
                    change({ ...step, operation: { ...op, scene } })
                  }
                />
              )}
            </>
          )}
          {editableSourceName && (
            <>
              {op.scene !== undefined && (
                <Field label="Scene or group name">
                  <TemplateInput
                    label="Scene or group name"
                    value={op.scene}
                    onChange={(scene) =>
                      change({ ...step, operation: { ...op, scene } })
                    }
                  />
                </Field>
              )}
              <Field label="Source name">
                <TemplateInput
                  label="Source name"
                  value={op.name}
                  onChange={(name) =>
                    change({ ...step, operation: { ...op, name } })
                  }
                />
              </Field>
            </>
          )}
          {op.type === "scene" && (
            <Field label="Scene name">
              <TemplateInput
                label="Scene name"
                value={op.name}
                onChange={(name) =>
                  change({ ...step, operation: { ...op, name } })
                }
              />
            </Field>
          )}

          {op.type === "volume" ? (
            <NumberField
              xstyle={automationForm.number}
              label="Volume"
              unit=""
              value={op.value}
              min={0}
              max={1}
              step={0.05}
              change={(value) =>
                change({ ...step, operation: { ...op, value } })
              }
            />
          ) : op.type === "mute" ? (
            <Field label="Mute state">
              <Select
                aria-label="Mute state"
                value={String(op.value)}
                options={[
                  { value: "true", label: "Muted" },
                  { value: "false", label: "Not muted" },
                  { value: "toggle", label: "Toggle" },
                ]}
                onValueChange={(value) =>
                  change({
                    ...step,
                    operation: {
                      ...op,
                      value: value === "toggle" ? "toggle" : value === "true",
                    },
                  })
                }
              />
            </Field>
          ) : (
            "value" in op && (
              <CheckboxField
                label="Recording"
                checked={Boolean(op.value)}
                onCheckedChange={(value) =>
                  change({ ...step, operation: { ...op, value } })
                }
              />
            )
          )}
          {status}
        </>
      );
    }
  }
}
export function StepEditor(props: Parameters<typeof StepProperties>[0]) {
  const { step, change } = props;
  const result =
    step.type === "first-words-reset" ||
    step.type === "streamlabs-wheel" ||
    step.type === "chat" ||
    step.type === "discord" ||
    (step.type === "obs" &&
      [
        "input-text",
        "input-url",
        "input-file",
        "mute",
        "source",
        "scene",
        "replay",
        "stream-state",
        "record-pause",
        "record-chapter",
        "media",
        "audio-track",
        "transform",
        "flip",
        "rotate",
        "color-source",
        "screenshot",
        "hide-sources",
        "filter-state",
        "random-filter-state",
        "hide-filters",
        "random-source-visible",
      ].includes(step.operation.type)) ||
    step.type === "script" ||
    step.type === "signal" ||
    step.type === "obs-request" ||
    step.type === "obs-read" ||
    step.type === "core" ||
    step.type === "points" ||
    step.type === "core-control" ||
    step.type === "elgato" ||
    step.type === "core-desktop" ||
    step.type === "quote" ||
    step.type === "http" ||
    step.type === "platform" ||
    step.type === "call" ||
    step.type === "enqueue" ||
    step.type === "value";
  return (
    <AutomationVariables.Provider value={props.variables ?? []}>
      <div {...stylex.props(styles.stack)}>
        <StepProperties {...props} />
        {"operation" in step &&
          typeof step.operation === "object" &&
          step.type !== "calculate" &&
          step.type !== "signal" && (
            <ResultBindings
              step={step}
              change={change}
              variables={[
                ...(props.variables ?? []),
                ...(props.bindingPaths ?? []),
              ]}
            />
          )}
        {result && step.output && (
          <Text size="small" tone="muted">
            <code>{`{{result.${step.output}.${step.type === "enqueue" && step.completion.type === "wait" && step.completion.parallel ? "branches" : "field"}}}`}</code>
          </Text>
        )}
        {result && (
          <Section title="Result" open={Boolean(step.output)}>
            {step.output &&
              props.variables?.some((name) =>
                name.startsWith(`result.${step.output}.`),
              ) && (
                <Text size="small" tone="muted">
                  This name replaces an earlier result, including all of its
                  fields. Use a distinct name to retain both responses.
                </Text>
              )}
            <Field
              layout="row"
              xstyle={automationForm.field}
              label="Result name"
            >
              <Input
                value={step.output ?? ""}
                placeholder="e.g. lookup"
                onChange={(e) =>
                  change({ ...step, output: e.target.value || undefined })
                }
              />
            </Field>
          </Section>
        )}
      </div>
    </AutomationVariables.Provider>
  );
}
const styles = stylex.create({
  branchRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0,1fr) 28px",
    alignItems: "center",
    gap: space.sm,
  },
  argumentRow: {
    display: "grid",
    gridTemplateColumns: "minmax(80px, 0.8fr) minmax(140px, 2fr) 28px",
    alignItems: "start",
    gap: space.sm,
  },
  addArgument: { alignSelf: "flex-start" },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    flexWrap: "wrap",
    minWidth: 0,
  },
  stack: { display: "flex", flexDirection: "column", gap: space.sm },
});
