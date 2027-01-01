import { useLocalAction } from "../ui/useLocalAction";
import { accessibility } from "../ui/accessibility.stylex";
import { Spinner } from "../ui/Spinner";
import * as stylex from "@stylexjs/stylex";
import { colors, space } from "../ui/tokens.stylex";
import { ExpandableSections } from "../ui/ExpandableSections";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Fieldset } from "../ui/Fieldset";
import { Checkbox } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { Button, IconButton } from "../ui/Button";
import { Field, Input, PasswordInput, Textarea } from "../ui/Field";
import {
  type ApiAction,
  evaluateVariables,
  defaultSources,
  parseMetricSample,
  validateCustomEvents,
  type CustomEventDefinition,
  normalizeSourceId,
  type MetricsSnapshot,
  type SourceConfig,
  type VariableDefinition,
} from "@stream3/contracts";
import {
  useState,
  useId,
  useEffect,
  useSyncExternalStore,
  useMemo,
} from "react";
import { Plus, AlertCircle, Trash2 } from "lucide-react";

import { CustomEventEditor } from "../alerts/CustomEventEditor";
import { VariableAutosave } from "./variable-autosave";
import { ReferenceEditor } from "./ReferenceEditor";
import { referenceCatalog } from "./reference-editing";

type Run = ApiAction;
export function MetricsPanel({
  snapshot,
  run,
  disabled,
}: {
  snapshot?: MetricsSnapshot;
  run: Run;
  disabled: boolean;
}) {
  const [metricFilter, setMetricFilter] = useState("");
  if (!snapshot) return null;
  const readings = Object.values(snapshot.metrics).filter((metric) =>
    metric.key.includes(metricFilter.trim().toLowerCase()),
  );
  return (
    <section {...stylex.props(styles.root)} aria-label="Variables & metrics">
      <ExpandableSections
        items={[
          {
            id: "variables",
            title: "Overlay variables",
            hint: String(snapshot.definitions.length),
            content: (
              <VariableForm snapshot={snapshot} run={run} disabled={disabled} />
            ),
          },
        ]}
      />
      <ExpandableSections
        items={[
          {
            id: "metrics",
            title: "Available metrics",
            hint: String(Object.keys(snapshot.metrics).length),
            content: (
              <>
                <Field label="Find a metric" xstyle={styles.search}>
                  <Input
                    aria-label="Find a metric"
                    value={metricFilter}
                    onChange={(event) => setMetricFilter(event.target.value)}
                    placeholder="Filter by key…"
                  />
                </Field>
                <div {...stylex.props(styles.readings)}>
                  {readings.slice(0, 100).map((metric) => (
                    <div {...stylex.props(styles.reading)} key={metric.key}>
                      <code>{metric.key}</code>
                      <span>
                        {metric.value === null ? "—" : String(metric.value)}
                      </span>
                      <small>
                        {metric.status} | {metric.origin}
                        {metric.receivedAt
                          ? ` | ${new Date(metric.receivedAt).toLocaleTimeString()}`
                          : ""}
                      </small>
                    </div>
                  ))}
                </div>
                {readings.length > 100 && (
                  <Text as="p" tone="muted">
                    Showing 100 of {readings.length} metrics. Refine the filter
                    to find a metric.
                  </Text>
                )}
              </>
            ),
          },
        ]}
      />
    </section>
  );
}
export function nextCustomSourceId(ids: readonly string[]) {
  let id = "custom",
    suffix = 2;
  while (ids.includes(id)) id = `custom_${suffix++}`;
  return id;
}
const sourceStatuses: Record<string, string> = {
  disabled: "Disabled",
  disconnected: "Offline",
  connecting: "Connecting",
  connected: "Connected",
  degraded: "Needs attention",
  "auth-required": "Auth needed",
};
export function SourceConnections({
  snapshot,
  run,
  disabled,
}: {
  snapshot?: MetricsSnapshot;
  run: Run;
  disabled: boolean;
}) {
  if (!snapshot) return null;
  const sources = snapshot.sources.filter((source) => source.kind === "custom");
  const ids = snapshot.sources.map((source) => source.id);
  const newId = nextCustomSourceId(ids);
  return (
    <ContentSection title="Custom sources" hint={`${sources.length} sources`}>
      <ExpandableSections
        items={[
          ...sources.map((source) => ({
            id: source.id,
            title: source.id,
            hint: sourceStatuses[source.status] ?? source.status,
            content: (
              <SourceForm source={source} run={run} disabled={disabled} />
            ),
          })),
          {
            id: `new-${newId}`,
            title: "Add custom source",
            content: (
              <SourceForm
                source={{
                  ...defaultSources[0],
                  id: newId,
                  kind: "custom",
                  transport: "poll",
                  capabilities: [],
                  status: "disabled",
                  error: null,
                }}
                run={run}
                disabled={disabled}
                existingIds={ids}
                isNew
              />
            ),
          },
        ]}
      />
    </ContentSection>
  );
}
function SourceForm({
  source,
  run: request,
  disabled: externallyDisabled,
  isNew = false,
  existingIds = [],
}: {
  source: SourceConfig & { status: string; error: string | null };
  run: Run;
  disabled: boolean;
  isNew?: boolean;
  existingIds?: readonly string[];
}) {
  const { run, pending } = useLocalAction(request);
  const disabled = externallyDisabled || !!pending;
  const [error, setError] = useState<string | null>(null);
  const [transport, setTransport] = useState(source.transport);
  const [enabled, setEnabled] = useState(source.enabled);
  const [sourceId, setSourceId] = useState(source.id);
  const [eventDefinitions, setEventDefinitions] = useState<
    CustomEventDefinition[]
  >([...(source.eventDefinitions ?? [])]);
  const [sample, setSample] = useState(source.sample ?? "");
  let sampleError = "";
  let sampleMetrics: ReturnType<typeof parseMetricSample> = [];
  if (sample.trim()) {
    try {
      sampleMetrics = parseMetricSample(sample);
    } catch (reason) {
      sampleError = (reason as Error).message;
    }
  }

  return (
    <ContentSection>
      <form
        {...stylex.props(styles.form)}
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget,
            data = new FormData(form);
          const textField = (name: string) => {
            const value = data.get(name);
            return typeof value === "string" ? value : "";
          };
          const id = isNew ? sourceId : source.id;
          try {
            validateCustomEvents(eventDefinitions);
          } catch (reason) {
            setError((reason as Error).message);
            return;
          }
          if ((!sample.trim() && !eventDefinitions.length) || sampleError) {
            setError(
              sampleError
                ? null
                : "Enter sample JSON to define the integration’s metrics.",
            );
            return;
          }
          if (isNew && existingIds.includes(id)) {
            const input = form.elements.namedItem("id") as HTMLInputElement;
            input.setCustomValidity(
              "Choose a unique source ID. This ID already exists.",
            );
            input.reportValidity();
            return;
          }
          const config: SourceConfig = {
            id,
            kind: source.kind,
            enabled: data.get("enabled") === "on",
            transport,
            accountId: textField("accountId"),
            intervalMs:
              transport === "poll"
                ? Number(data.get("interval")) * 1000
                : source.intervalMs,
            url:
              transport === "poll" ? textField("url") || undefined : undefined,
            capabilities: source.capabilities,
            sample: sample.trim() || undefined,
            eventDefinitions,
          };
          const accessToken = transport === "poll" ? textField("token") : "";
          const result = await run(
            "Configuring source",
            "/api/metrics/source",
            {
              source: config,
              ...(accessToken
                ? { credentials: { accessToken, clientId: "" } }
                : {}),
            },
          );
          if (result) {
            (form.elements.namedItem("token") as HTMLInputElement).value = "";
            setError(null);
            if (isNew) {
              form.reset();
              setSourceId(nextCustomSourceId([...existingIds, id]));
              setSample("");
              setEventDefinitions([]);
              setTransport(source.transport);
              setEnabled(source.enabled);
            }
          } else setError("Source was not saved. Try again.");
        }}
      >
        {source.error && (
          <output {...stylex.props(styles.message)}>
            <AlertCircle size={12} />
            {source.error}
          </output>
        )}
        <Fieldset xstyle={styles.fields} disabled={disabled}>
          {isNew && (
            <Field label="Source ID" xstyle={styles.wide}>
              <Input
                name="id"
                value={sourceId}
                pattern="[a-z][a-z0-9_]{0,39}"
                required
                onChange={(event) => {
                  setSourceId(normalizeSourceId(event.target.value));
                  event.currentTarget.setCustomValidity("");
                }}
              />
            </Field>
          )}
          <Field label="Connection type">
            <Select
              name="transport"
              value={transport}
              onValueChange={(selectedValue) =>
                setTransport(selectedValue as SourceConfig["transport"])
              }
              options={[
                { value: "poll", label: "API polling" },
                { value: "push", label: "Event bridge" },
              ]}
            />
          </Field>
          <Field label="Poll every (seconds)" hidden={transport !== "poll"}>
            <Input
              name="interval"
              type="number"
              min={10}
              disabled={transport !== "poll"}
              max={3600}
              defaultValue={source.intervalMs / 1000}
              required={transport === "poll"}
            />
          </Field>
          <Field
            label="JSON endpoint"
            hidden={transport !== "poll"}
            xstyle={styles.wide}
          >
            <Input
              name="url"
              type="url"
              disabled={transport !== "poll"}
              defaultValue={source.url}
              placeholder="https://…"
              required={transport === "poll" && enabled}
            />
          </Field>
          <Field label="Sample JSON" xstyle={styles.wide}>
            <Textarea
              xstyle={styles.sample}
              name="sample"
              value={sample}
              required={!eventDefinitions.length}
              maxLength={32000}
              rows={3}
              spellCheck={false}
              aria-invalid={Boolean(sampleError)}
              placeholder={'{ "body": { "users": number, "online": number } }'}
              onChange={(event) => {
                setSample(event.target.value);
                setError(null);
              }}
            />
          </Field>
          {sampleError && (
            <Text as="p" tone="danger" xstyle={styles.wideMessage} role="alert">
              {sampleError}
            </Text>
          )}
          {sampleMetrics.length > 0 && (
            <div {...stylex.props(styles.preview)}>
              <span>Metrics | {sampleMetrics.length}</span>
              <ul {...stylex.props(styles.previewList)}>
                {sampleMetrics.map((metric) => (
                  <li key={metric.key} {...stylex.props(styles.previewRow)}>
                    <code {...stylex.props(styles.previewCode)}>
                      {sourceId}.{metric.key}
                    </code>
                    <small>{metric.type}</small>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div {...stylex.props(styles.wide)}>
            <CustomEventEditor
              definitions={eventDefinitions}
              webhook={
                transport === "push" && /^wh_[0-9a-f]{32}$/.test(source.id)
              }
              disabled={disabled}
              onChange={setEventDefinitions}
            />
          </div>
        </Fieldset>
        <Fieldset xstyle={styles.requestSettings} disabled={disabled}>
          <legend {...stylex.props(styles.requestTitle)}>
            Request settings
          </legend>
          <Fieldset xstyle={styles.fields} disabled={disabled}>
            <Field label="Account ID">
              <Input
                name="accountId"
                defaultValue={source.accountId}
                placeholder="Optional"
              />
            </Field>
            <Field label="Bearer token" hidden={transport !== "poll"}>
              <PasswordInput
                name="token"
                secretLabel="bearer token"
                autoComplete="off"
                placeholder="Optional | this host session"
              />
            </Field>
          </Fieldset>
        </Fieldset>
        {error && (
          <p role="alert" {...stylex.props(styles.message)}>
            {error}
          </p>
        )}
        <div {...stylex.props(styles.actions)}>
          <label {...stylex.props(styles.checkLabel)}>
            <Checkbox
              name="enabled"
              checked={enabled}
              disabled={disabled}
              onCheckedChange={(nextChecked) => setEnabled(nextChecked)}
            />
            Enabled
          </label>
          <div {...stylex.props(styles.buttons)}>
            <Inspector title="Custom source details" label="Details">
              <ContentSection title="Source ID">
                <Text>
                  Use lowercase letters, numbers and underscores. Start with a
                  letter; maximum 40 characters.
                </Text>
              </ContentSection>
              <ContentSection title="Metrics">
                <Text>
                  Paste example JSON values or use number, string and boolean as
                  types. Nested fields become metric paths.
                </Text>
                <Text>
                  API polling reads the JSON endpoint every 10–3,600 seconds. An
                  event bridge sends metrics through authenticated requests.
                </Text>
              </ContentSection>
              <ContentSection title="Alert events">
                <Text>
                  Define payloads to expose event fields as caption references
                  and conditions. Recipes add editable examples; match them to
                  your producer’s payload and save the source to make its
                  trigger available.
                </Text>
                <Text>
                  Send events to <code>/api/metrics/event</code> with the source
                  ID, event type, stable ID, observedAt and payload. Host admin
                  authentication is required.
                </Text>
              </ContentSection>
              <ContentSection title="Event fields">
                <Text>
                  Standard mappings require a name; other fields remain
                  available by payload path. Captions and standard mappings use
                  scalar values.
                </Text>
                <Text>
                  Arrays and objects are available to automations through For
                  each and value paths. Limits: eight collections, 100 items per
                  array, depth four and 64 KiB total.
                </Text>
              </ContentSection>
              <ContentSection title="Authentication">
                <Text>
                  Account ID is optional. A bearer token applies to API polling
                  and lasts for the current host session.
                </Text>
              </ContentSection>
            </Inspector>
            {!isNew && (
              <Button
                loading={pending === "Removing source"}
                type="button"
                variant="danger"
                size="small"
                disabled={disabled}
                title={`Remove ${source.id} and its metrics`}
                onClick={async () => {
                  const result = await run(
                    "Removing source",
                    "/api/metrics/source/remove",
                    {
                      id: source.id,
                    },
                  );
                  if (!result) setError("Source was not removed. Try again.");
                }}
              >
                <Trash2 size={12} /> Remove source
              </Button>
            )}
            <Button
              type="submit"
              size="small"
              disabled={disabled}
              loading={pending === "Configuring source"}
            >
              {isNew ? "Add source" : "Save changes"}
            </Button>
          </div>
        </div>
      </form>
    </ContentSection>
  );
}
function VariableForm({
  snapshot,
  run,
  disabled,
}: {
  snapshot: MetricsSnapshot;
  run: Run;
  disabled: boolean;
}) {
  const [autosave] = useState(
    () =>
      new VariableAutosave(
        snapshot.definitions,
        Object.keys(snapshot.metrics),
        (variables) =>
          run("Saving variables", "/api/variables/save", { variables }),
      ),
  );
  const { definitions, status, error } = useSyncExternalStore(
    autosave.subscribe,
    autosave.snapshot,
    autosave.snapshot,
  );
  const errorId = useId();
  useEffect(() => {
    autosave.configure(
      Object.keys(snapshot.metrics),
      (variables) =>
        run("Saving variables", "/api/variables/save", { variables }),
      !disabled,
    );
    autosave.receive(snapshot.definitions);
  }, [snapshot, run, disabled, autosave]);
  useEffect(() => () => autosave.stop(), [autosave]);
  const values = evaluateVariables(definitions, snapshot.metrics);
  const references = useMemo(
    () => referenceCatalog(snapshot, definitions),
    [snapshot, definitions],
  );
  const edit = (
    index: number,
    patch: Partial<VariableDefinition>,
    delay = 400,
  ) =>
    autosave.edit(
      definitions.map((definition, i) =>
        i === index ? { ...definition, ...patch } : definition,
      ),
      delay,
    );
  const statusText =
    disabled && status === "pending"
      ? "Waiting to save…"
      : {
          idle: "",
          pending: "Waiting to save…",
          saving: "Saving…",
          saved: "Saved",
          invalid: "Fix errors to save",
          error: "Save failed",
        }[status];
  return (
    <div {...stylex.props(styles.variables)}>
      {definitions.length > 0 && (
        <div {...stylex.props(styles.scroll)}>
          <table {...stylex.props(styles.table)}>
            <colgroup>
              <col {...stylex.props(styles.nameColumn)} />
              <col />
              <col {...stylex.props(styles.missingColumn)} />
              <col {...stylex.props(styles.valueColumn)} />
              <col {...stylex.props(styles.removeColumn)} />
            </colgroup>
            <thead>
              <tr>
                <th {...stylex.props(styles.th)} scope="col">
                  Name
                </th>
                <th {...stylex.props(styles.th)} scope="col">
                  Expression
                </th>
                <th {...stylex.props(styles.th)} scope="col">
                  Missing value
                </th>
                <th {...stylex.props(styles.th)} scope="col">
                  <span {...stylex.props(accessibility.visuallyHidden)}>
                    Preview
                  </span>
                </th>
                <th {...stylex.props(styles.th)} scope="col">
                  <span {...stylex.props(accessibility.visuallyHidden)}>
                    Actions
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {definitions.map((definition, index) => (
                <tr key={index}>
                  <td {...stylex.props(styles.td)}>
                    <Input
                      value={definition.name}
                      onChange={(event) =>
                        edit(index, { name: event.target.value })
                      }
                      aria-label={`Variable ${index + 1} name`}
                      aria-describedby={error ? errorId : undefined}
                      disabled={disabled}
                      required
                    />
                  </td>
                  <td {...stylex.props(styles.td)}>
                    <ReferenceEditor
                      value={definition.expression}
                      onChange={(expression) => edit(index, { expression })}
                      label={`Variable ${index + 1} expression`}
                      describedBy={error ? errorId : undefined}
                      references={references}
                      definitions={definitions}
                      ownName={definition.name}
                      disabled={disabled}
                    />
                  </td>
                  <td {...stylex.props(styles.td)}>
                    <Select
                      value={definition.missing}
                      aria-label={`Variable ${index + 1} missing value`}
                      disabled={disabled}
                      onValueChange={(selectedValue) =>
                        edit(
                          index,
                          {
                            missing:
                              selectedValue as VariableDefinition["missing"],
                          },
                          0,
                        )
                      }
                      options={[
                        { value: "unknown", label: "Show unknown" },
                        { value: "zero", label: "Contribute zero" },
                      ]}
                    />
                  </td>
                  <td {...stylex.props(styles.td)}>
                    <output
                      {...stylex.props(styles.output)}
                      title={values[definition.name]?.error ?? undefined}
                      aria-label={`${definition.name || "Variable"} preview`}
                    >
                      {values[definition.name]?.value === null ||
                      !values[definition.name]
                        ? "—"
                        : String(values[definition.name].value)}
                    </output>
                  </td>
                  <td {...stylex.props(styles.td)}>
                    <IconButton
                      type="button"
                      variant="danger"
                      label={`Remove ${definition.name || "variable"}`}
                      disabled={disabled}
                      onClick={() =>
                        autosave.edit(
                          definitions.filter((_, i) => i !== index),
                          0,
                        )
                      }
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!definitions.length && (
        <Text as="p" tone="muted">
          No variables yet.
        </Text>
      )}
      {error && (
        <Text id={errorId} role="alert" as="p" tone="danger">
          {error}
        </Text>
      )}
      <div {...stylex.props(styles.variableActions)}>
        <Button
          type="button"
          disabled={disabled || definitions.length >= 100}
          onClick={() => {
            let suffix = 1;
            while (
              definitions.some(
                (definition) => definition.name === `variable_${suffix}`,
              )
            )
              suffix++;
            autosave.edit(
              [
                ...definitions,
                {
                  name: `variable_${suffix}`,
                  expression: "0",
                  missing: "unknown",
                },
              ],
              0,
            );
          }}
        >
          <Plus size={12} /> Add variable
        </Button>
        <output {...stylex.props(styles.saveStatus)}>
          {status === "saving" && <Spinner size={11} />}
          {statusText}
        </output>
        <Inspector title="Variables & metrics details" label="Details">
          <ContentSection title="Expressions">
            <Text>
              Use metric keys, other variables, numbers, + − × ÷ and
              parentheses. Text layers display {"{{members}}"}; goal bars bind
              to <code>members</code>.
            </Text>
          </ContentSection>
          <ContentSection title="Metric values">
            <Text>
              Values come from connected sources. Source failures retain the
              last known values. Test alerts do not change metrics.
            </Text>
          </ContentSection>
        </Inspector>
        {status === "error" && (
          <Button
            type="button"
            variant="quiet"
            size="small"
            disabled={disabled}
            onClick={autosave.retry}
          >
            Retry save
          </Button>
        )}
      </div>
    </div>
  );
}

const styles = stylex.create({
  root: {
    minWidth: 0,
    gridTemplateColumns: "minmax(0, 1fr)",
    display: "grid",
    gap: space.md,
  },
  search: {
    display: "grid",
    gap: "5px",
    fontSize: "12px",
  },
  readings: {
    marginBlock: "8px",
    marginInline: "0",
  },
  reading: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(150px, 1fr) minmax(80px, 1fr) auto",
      "@media (max-width: 900px)": "1fr",
    },
    gap: "10px",
    paddingBlock: "6px",
    paddingInline: "8px",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    overflowWrap: "anywhere",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minWidth: 0,
  },
  requestSettings: {
    borderWidth: 0,
    paddingBlock: 0,
    paddingInline: 0,
    marginBlock: 0,
    marginInline: 0,
    minWidth: 0,
  },
  requestTitle: {
    fontSize: 12,
    fontWeight: 500,
    paddingBlock: space.md,
    paddingInline: 0,
  },
  fields: {
    display: "grid",
    gridTemplateColumns: {
      default: "repeat(2, minmax(0, 1fr))",
      "@media (max-width: 500px)": "1fr",
    },
    alignItems: "start",
    gap: "8px",
    borderWidth: 0,
    paddingBlock: "0",
    paddingInline: "0",
    marginBlock: "0",
    marginInline: "0",
    minWidth: "0",
  },
  wide: {
    gridColumn: "1 / -1",
  },
  wideMessage: {
    gridColumn: "1 / -1",
    display: "flex",
    alignItems: "flex-start",
    gap: "6px",
    marginTop: "8px",
    overflowWrap: "anywhere",
  },
  preview: {
    gridColumn: "1 / -1",
    color: `${colors["--muted"]}`,
    fontSize: "11px",
  },
  actions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: "8px",
  },
  buttons: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: "8px",
  },
  variables: {
    minWidth: 0,
    gridTemplateColumns: "minmax(0, 1fr)",
    display: "grid",
    gap: space.md,
  },
  scroll: {
    position: "relative",
    minWidth: 0,
    overflowX: "auto",
  },
  table: {
    width: "100%",
    minWidth: "580px",
    tableLayout: "fixed",
    borderCollapse: "collapse",
  },
  nameColumn: {
    width: "20%",
  },
  missingColumn: {
    width: "146px",
  },
  valueColumn: {
    width: "40px",
  },
  removeColumn: {
    width: "32px",
  },
  variableActions: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.sm,
  },
  saveStatus: {
    marginLeft: "auto",
    display: "flex",
    alignItems: "center",
    gap: "5px",
    color: `${colors["--muted"]}`,
    fontSize: "11px",
  },
  message: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginTop: "8px",
    overflowWrap: "anywhere",
  },
  checkLabel: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    color: `${colors["--muted"]}`,
  },
  sample: {
    minHeight: 72,
    fontFamily: "ui-monospace, monospace",
    fontSize: 12,
    lineHeight: 1.5,
  },
  previewList: {
    listStyle: "none",
    marginBlock: "8px 0",
    marginInline: "0",
    paddingBlock: 0,
    paddingInline: 0,
  },
  previewRow: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    paddingBlock: 4,
  },
  previewCode: {
    color: `${colors["--text"]}`,
    overflowWrap: "anywhere",
  },
  th: {
    color: `${colors["--muted"]}`,
    fontSize: 11,
    fontWeight: 400,
    textAlign: "left",
    paddingBlock: "0 5px",
    paddingInline: "5px",
  },
  td: {
    paddingBlock: "4px",
    paddingInline: "5px",
    verticalAlign: "middle",
  },
  output: {
    display: "block",
    fontSize: 12,
    textAlign: "right",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});
