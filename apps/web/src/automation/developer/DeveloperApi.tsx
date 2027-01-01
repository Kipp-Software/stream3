import { ObsConnectionSelect } from "../obs/ObsConnectionSelect";
import { OperationPermissionInputs } from "./OperationPermissionInputs";
import * as Schema from "effect/Schema";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  developerOperationUsesConnection,
  validDeveloperOperationPermission,
  companionFeedSummary,
  developerAutomationEventCatalog,
  DeveloperAutomationEventGrantSchema,
  sameDeveloperEventResource,
  developerAutomationEventIds,
  type DeveloperAutomationEventId,
  type DeveloperAutomationEventGrant,
  developerOperationIds,
  type JsonValue,
  type DeveloperOperationId,
  type ApiOutput,
  type DeveloperConfiguration,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { CheckboxField } from "../../ui/Checkbox";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { Section } from "../../ui/Section";
import { sharingStyles } from "../sharing/sharing.styles";
import { automationForm } from "../form.styles";
import { copyText } from "../../clipboard";

function eventScope(resource: DeveloperAutomationEventGrant["resource"]) {
  switch (resource.type) {
    case "host":
      return "This host";
    case "webhook":
      return resource.sourceId + " · " + resource.name;
    case "account":
      return resource.accountId;
    case "connection":
      return resource.connectionId;
    case "custom":
      return resource.name;
  }
}

export function DeveloperApi({
  client,
  actions,
}: {
  client: Stream3Client;
  actions: readonly { id: string; name: string }[];
}) {
  const [status, setStatus] =
    useState<ApiOutput<"/api/developer/status"> | null>(null);
  const [configuration, setConfiguration] = useState<DeveloperConfiguration>({
    enabled: false,
    port: 7475,
    udpPort: null,
  });
  const [grants, setGrants] = useState<
    ApiOutput<"/api/developer/grants">["grants"]
  >([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<"http" | "websocket" | "udp">(
    "http",
  );
  const [days, setDays] = useState("30");
  const [selected, setSelected] = useState<string[]>([]);
  const [observableActions, setObservableActions] = useState<
    { id: string; name: string }[]
  >([]);
  const [catalogIds, setCatalogIds] = useState<string[]>([]);
  const [stepActions, setStepActions] = useState<string[]>([]);
  const [scheduleActions, setScheduleActions] = useState<string[]>([]);
  const [eventActions, setEventActions] = useState<string[]>([]);
  const [variableEvents, setVariableEvents] = useState(false);
  const [variableScope, setVariableScope] = useState("global");
  const [keyPrefix, setKeyPrefix] = useState("");
  const [readVariables, setReadVariables] = useState(false);
  const [writeVariables, setWriteVariables] = useState(false);
  const [operations, setOperations] = useState<DeveloperOperationId[]>([]);
  const [operationInputs, setOperationInputs] = useState<
    Partial<Record<DeveloperOperationId, Readonly<Record<string, JsonValue>>>>
  >({});
  const [operationFilter, setOperationFilter] = useState("");
  const [productionTarget, setProductionTarget] = useState<string>();
  const [discordConnectionId, setDiscordConnectionId] = useState("");
  const rules = operations.map((id) => ({
    id,
    ...(operationInputs[id] ? { inputs: operationInputs[id] } : {}),
    ...(developerOperationUsesConnection(id)
      ? {
          connectionId:
            id === "discord.send"
              ? discordConnectionId
              : (productionTarget ?? "native"),
        }
      : {}),
  }));
  const incomplete =
    transport !== "udp" &&
    rules.find((rule) => !validDeveloperOperationPermission(rule));
  const [eventRules, setEventRules] = useState<DeveloperAutomationEventGrant[]>(
    [],
  );
  const [automationEvent, setAutomationEvent] =
    useState<DeveloperAutomationEventId>("core:clipboard-changed");
  const [webhookName, setWebhookName] = useState("");
  const [eventResourceId, setEventResourceId] = useState("");
  const eventResourceKind =
    developerAutomationEventCatalog[automationEvent].resource;
  const eventPicker = useRef<HTMLButtonElement>(null);
  const productionEvent = automationEvent.startsWith("obs:");
  const id = productionEvent
    ? eventResourceId || "native"
    : eventResourceId.trim();
  const candidate: DeveloperAutomationEventGrant = {
    event: automationEvent,
    resource:
      eventResourceKind === "host"
        ? { type: "host" }
        : eventResourceKind === "webhook"
          ? { type: "webhook", sourceId: id, name: webhookName.trim() }
          : eventResourceKind === "custom"
            ? { type: "custom", name: id }
            : eventResourceKind === "account"
              ? { type: "account", accountId: id }
              : { type: "connection", connectionId: id },
  };
  const validEvent = Schema.is(DeveloperAutomationEventGrantSchema)(candidate);
  const alreadyAdded = eventRules.some(
    (rule) =>
      rule.event === candidate.event &&
      sameDeveloperEventResource(rule.resource, candidate.resource),
  );
  const [token, setToken] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      client.request(
        "/api/controls/eligible-actions",
        {},
        { signal: controller.signal },
      ),
      client.request(
        "/api/developer/status",
        {},
        { signal: controller.signal },
      ),
      client.request(
        "/api/developer/grants",
        {},
        { signal: controller.signal },
      ),
    ])
      .then(([available, status, value]) => {
        if (controller.signal.aborted) return;
        setObservableActions(available.actions);
        setStatus(status);
        setConfiguration(status.configuration);
        setGrants(value.grants);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : "Could not load developer settings",
          );
      });
    return () => controller.abort();
  }, [client]);
  const run = async (work: () => Promise<unknown>) => {
    setPending(true);
    setError("");
    try {
      await work();
      const [status, value] = await Promise.all([
        client.request("/api/developer/status", {}),
        client.request("/api/developer/grants", {}),
      ]);
      setStatus(status);
      setGrants(value.grants);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not update developer settings",
      );
    } finally {
      setPending(false);
    }
  };
  return (
    <Section title="Developer API" open={false}>
      <section
        aria-label="Developer API settings"
        {...stylex.props(sharingStyles.group)}
      >
        <Text size="small" tone="muted">
          Run deployed actions with{" "}
          <a
            href="https://www.npmjs.com/package/@stream3/sdk"
            target="_blank"
            rel="noopener noreferrer"
          >
            @stream3/sdk on npm
          </a>
          . Live keeps serving requests when Studio closes. See the{" "}
          <a
            href="https://github.com/Kipp-Software/stream3-sdk#readme"
            target="_blank"
            rel="noopener noreferrer"
          >
            quickstart on GitHub
          </a>
          .
        </Text>
        {error && (
          <Text tone="danger" role="alert">
            {error}
          </Text>
        )}
        {status?.error && (
          <Text tone="danger" role="alert">
            {status.error}
          </Text>
        )}
        {!status && !error && (
          <Text as="output" tone="muted">
            Loading developer settings…
          </Text>
        )}
        <CheckboxField
          label="Enable developer API"
          checked={configuration.enabled}
          disabled={pending || !status}
          onCheckedChange={(enabled) =>
            setConfiguration((old) => ({ ...old, enabled }))
          }
        />
        <Field
          label="HTTP / WebSocket port"
          layout="row"
          xstyle={automationForm.field}
        >
          <Input
            type="number"
            min={0}
            max={65535}
            value={configuration.port}
            disabled={pending}
            onChange={(event) =>
              setConfiguration((old) => ({
                ...old,
                port: Number(event.target.value),
              }))
            }
          />
        </Field>
        <CheckboxField
          label="Enable UDP actions"
          checked={configuration.udpPort !== null}
          disabled={pending}
          onCheckedChange={(enabled) =>
            setConfiguration((old) => ({
              ...old,
              udpPort: enabled ? 4243 : null,
            }))
          }
        />
        {configuration.udpPort !== null && (
          <Field label="UDP port" layout="row" xstyle={automationForm.field}>
            <Input
              type="number"
              min={0}
              max={65535}
              value={configuration.udpPort}
              disabled={pending}
              onChange={(event) =>
                setConfiguration((old) => ({
                  ...old,
                  udpPort: Number(event.target.value),
                }))
              }
            />
          </Field>
        )}
        <Button
          size="small"
          xstyle={sharingStyles.action}
          disabled={pending || !status}
          onClick={() =>
            void run(() =>
              client.request("/api/developer/configure", configuration),
            )
          }
        >
          Save API settings
        </Button>
        {status && (
          <Text as="output" size="small" tone="muted">
            {status.url
              ? `${status.url}${status.udpPort === null ? "" : ` · UDP ${status.udpPort}`}`
              : "Developer API is stopped"}
          </Text>
        )}
        {status?.url && (
          <Section title="API diagnostics" open={false}>
            <Text size="small" tone="muted">
              {status.connections} WebSocket connections ·{" "}
              {status.subscriptions} subscriptions · {status.inFlightCommands}{" "}
              commands in flight
            </Text>
            <Text size="small" tone="muted">
              {status.unacknowledgedEvents} events awaiting acknowledgement (
              {status.unacknowledgedBytes} bytes)
            </Text>
            <Text size="small" tone="muted">
              {status.replayGaps} replay gaps · {status.slowConsumerDisconnects}{" "}
              slow-consumer disconnects · {status.droppedDatagrams} dropped UDP
              packets
            </Text>
            <Button
              size="small"
              disabled={pending}
              onClick={() => void run(async () => {})}
            >
              Refresh diagnostics
            </Button>
            <Text size="small" tone="muted">
              Counters reset when the listener restarts. No credentials or event
              payloads are recorded.
            </Text>
          </Section>
        )}
        <Field
          label="Developer connection name"
          layout="row"
          xstyle={automationForm.field}
        >
          <Input
            value={name}
            maxLength={100}
            disabled={pending}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field label="Transport" layout="row" xstyle={automationForm.field}>
          <Select
            value={transport}
            options={[
              { value: "http", label: "HTTP" },
              { value: "websocket", label: "WebSocket" },
              { value: "udp", label: "UDP (HTTP status only)" },
            ]}
            onValueChange={(value) => {
              if (value === "http" || value === "websocket" || value === "udp")
                setTransport(value);
            }}
            disabled={pending}
          />
        </Field>
        <Field
          label="Access expires"
          layout="row"
          xstyle={automationForm.field}
        >
          <Select
            value={days}
            options={[
              { value: "7", label: "In 7 days" },
              { value: "30", label: "In 30 days" },
              { value: "90", label: "In 90 days" },
            ]}
            onValueChange={setDays}
            disabled={pending}
          />
        </Field>
        {actions.map((action) => (
          <CheckboxField
            key={action.id}
            label={action.name}
            checked={selected.includes(action.id)}
            disabled={pending}
            onCheckedChange={(checked) =>
              setSelected((old) =>
                checked
                  ? [...old, action.id]
                  : old.filter((id) => id !== action.id),
              )
            }
          />
        ))}
        {transport !== "udp" && (
          <>
            <Text xstyle={sharingStyles.title}>
              Action and command discovery
            </Text>
            <Text size="small" tone="muted">
              Share names, enabled states, command aliases, trigger and step
              IDs, step types and choice weights. Listener and shared field
              details require access to the named event.
            </Text>
            {observableActions.map((action) => (
              <CheckboxField
                key={action.id}
                label={`Discover ${action.name}`}
                checked={catalogIds.includes(action.id)}
                disabled={pending}
                onCheckedChange={(checked) =>
                  setCatalogIds((current) =>
                    checked
                      ? [...current, action.id]
                      : current.filter((id) => id !== action.id),
                  )
                }
              />
            ))}
            <Text xstyle={sharingStyles.title}>Event access</Text>
            <Text size="small" tone="muted">
              Observe all runs of selected actions. This permission is separate
              from running them.
            </Text>
            {observableActions.map((action) => (
              <CheckboxField
                key={action.id}
                label={`Observe ${action.name}`}
                checked={eventActions.includes(action.id)}
                disabled={pending}
                onCheckedChange={(checked) =>
                  setEventActions((old) =>
                    checked
                      ? [...old, action.id]
                      : old.filter((id) => id !== action.id),
                  )
                }
              />
            ))}
            <Text size="small" tone="muted">
              Step status includes step IDs and outcomes. Inputs, outputs and
              nested actions stay private.
            </Text>
            {observableActions.map((action) => (
              <CheckboxField
                key={action.id}
                label={`Observe steps of ${action.name}`}
                checked={stepActions.includes(action.id)}
                disabled={pending}
                onCheckedChange={(checked) =>
                  setStepActions((old) =>
                    checked
                      ? [...old, action.id]
                      : old.filter((id) => id !== action.id),
                  )
                }
              />
            ))}
            <Text size="small" tone="muted">
              Include timer and cron firings even when no run starts.
            </Text>
            {observableActions.map((action) => (
              <CheckboxField
                key={action.id}
                label={`Observe schedules of ${action.name}`}
                checked={scheduleActions.includes(action.id)}
                disabled={pending}
                onCheckedChange={(checked) =>
                  setScheduleActions((old) =>
                    checked
                      ? [...old, action.id]
                      : old.filter((id) => id !== action.id),
                  )
                }
              />
            ))}
            <CheckboxField
              label="Observe variable changes"
              checked={variableEvents}
              disabled={pending}
              onCheckedChange={setVariableEvents}
            />
            <CheckboxField
              label="Read variables"
              checked={readVariables}
              disabled={pending}
              onCheckedChange={setReadVariables}
            />
            <CheckboxField
              label="Write variables"
              checked={writeVariables}
              disabled={pending}
              onCheckedChange={setWriteVariables}
            />
            {(variableEvents || readVariables || writeVariables) && (
              <>
                <Field
                  label="Variable scope"
                  layout="row"
                  xstyle={automationForm.field}
                >
                  <Input
                    value={variableScope}
                    disabled={pending}
                    onChange={(event) => setVariableScope(event.target.value)}
                    placeholder="global or viewer:twitch:123"
                  />
                </Field>
                <Field
                  label="Key prefix"
                  layout="row"
                  xstyle={automationForm.field}
                >
                  <Input
                    value={keyPrefix}
                    disabled={pending}
                    maxLength={60}
                    onChange={(event) => setKeyPrefix(event.target.value)}
                    placeholder="All keys in this scope"
                  />
                </Field>
                <Text size="small" tone="muted">
                  Use an exact global or viewer scope. Add temporary: for
                  temporary values; their events contain change metadata only.
                  Saved-value events include before and after values.
                </Text>
              </>
            )}
            <Section title="Operation access" open={false}>
              <Text size="small" tone="muted">
                Set the required inputs for each operation. Other inputs allow
                any value unless you add a limit. Desktop commands, file access,
                HTTP requests and raw engine requests can grant broad access.
                Select only needed operations.
              </Text>
              <Field label="Find operation">
                <Input
                  value={operationFilter}
                  onChange={(event) => setOperationFilter(event.target.value)}
                />
              </Field>
              {developerOperationIds
                .filter((id) => id.includes(operationFilter.toLowerCase()))
                .map((id) => (
                  <div key={id}>
                    <CheckboxField
                      label={`Invoke ${id}`}
                      checked={operations.includes(id)}
                      disabled={pending}
                      onCheckedChange={(checked) =>
                        setOperations((old) =>
                          checked
                            ? [...old, id]
                            : old.filter((item) => item !== id),
                        )
                      }
                    />
                    {operations.includes(id) && (
                      <OperationPermissionInputs
                        operation={id}
                        inputs={operationInputs[id]}
                        disabled={pending}
                        onChange={(inputs) =>
                          setOperationInputs((old) => ({
                            ...old,
                            [id]: inputs,
                          }))
                        }
                      />
                    )}
                  </div>
                ))}
              {operations.includes("discord.send") && (
                <Field label="Discord connection ID">
                  <Input
                    value={discordConnectionId}
                    onChange={(event) =>
                      setDiscordConnectionId(event.target.value)
                    }
                  />
                </Field>
              )}
              {operations.some((op) => op.startsWith("obs")) && (
                <ObsConnectionSelect
                  value={productionTarget}
                  disabled={pending}
                  onChange={setProductionTarget}
                />
              )}
            </Section>
            <Section title="Automation event access" open={false}>
              <Text size="small" tone="muted">
                Observe selected events through the existing Live feeds. Specify
                an exact account, connection or custom event name. For a
                webhook, enter the source ID and declared event type. Host
                events can include sensitive local data.
              </Text>
              {eventRules.map((rule, index) => (
                <div key={index}>
                  <Text size="small">
                    {rule.event} · {eventScope(rule.resource)}
                  </Text>
                  <Button
                    size="small"
                    disabled={pending}
                    onClick={() => {
                      setEventRules((old) => old.filter((_, i) => i !== index));
                      eventPicker.current?.focus();
                    }}
                  >
                    Remove {rule.event}
                  </Button>
                </div>
              ))}
              <Field label="Automation event">
                <Select
                  ref={eventPicker}
                  filterLabel="Filter automation events"
                  value={automationEvent}
                  options={developerAutomationEventIds.map((value) => ({
                    value,
                    label: value,
                  }))}
                  onValueChange={(value) => {
                    setAutomationEvent(value as DeveloperAutomationEventId);
                    setEventResourceId("");
                    setWebhookName("");
                  }}
                  disabled={pending}
                />
              </Field>
              {productionEvent ? (
                <ObsConnectionSelect
                  disabled={pending}
                  value={eventResourceId || undefined}
                  onChange={(target) => setEventResourceId(target ?? "")}
                />
              ) : (
                eventResourceKind !== "host" && (
                  <Field
                    label={
                      eventResourceKind === "account"
                        ? "Event account ID"
                        : eventResourceKind === "custom"
                          ? "Custom event name"
                          : eventResourceKind === "webhook"
                            ? "Webhook source ID"
                            : "Event connection ID"
                    }
                  >
                    <Input
                      value={eventResourceId}
                      onChange={(event) =>
                        setEventResourceId(event.target.value)
                      }
                      disabled={pending}
                    />
                  </Field>
                )
              )}
              {eventResourceKind === "webhook" && (
                <Field label="Webhook event type">
                  <Input
                    placeholder="merch.order"
                    value={webhookName}
                    disabled={pending}
                    maxLength={120}
                    onChange={(event) => setWebhookName(event.target.value)}
                  />
                </Field>
              )}
              {eventResourceKind === "webhook" &&
                !!id &&
                webhookName.trim() &&
                !validEvent && (
                  <Text role="alert" tone="danger" size="small">
                    Use the webhook’s source ID starting with wh_ and its exact
                    event type, such as merch.order.
                  </Text>
                )}
              <Button
                size="small"
                disabled={
                  pending ||
                  eventRules.length >= 64 ||
                  !validEvent ||
                  alreadyAdded
                }
                onClick={() => setEventRules((old) => [...old, candidate])}
              >
                Add event permission
              </Button>
            </Section>
          </>
        )}
        {!actions.length && (
          <Text tone="muted">
            Deploy an action with a manual trigger to grant access.
          </Text>
        )}
        {incomplete && (
          <Text tone="danger" aria-live="polite">
            Check the input limits and connection for {incomplete.id}.
          </Text>
        )}
        <Button
          size="small"
          xstyle={sharingStyles.action}
          disabled={
            pending ||
            !!incomplete ||
            !status ||
            !name.trim() ||
            (!selected.length &&
              (transport === "udp" ||
                (!eventActions.length &&
                  !stepActions.length &&
                  !scheduleActions.length &&
                  !catalogIds.length &&
                  !variableEvents &&
                  !readVariables &&
                  !writeVariables &&
                  !operations.length &&
                  !eventRules.length)))
          }
          onClick={() =>
            void run(async () => {
              const result = await client.request(
                "/api/developer/create-grant",
                {
                  name: name.trim(),
                  actionIds: selected,
                  transport,
                  events:
                    transport === "udp"
                      ? { actionIds: [], variables: [] }
                      : {
                          actionIds: eventActions,
                          ...(stepActions.length
                            ? { stepActionIds: stepActions }
                            : {}),
                          ...(scheduleActions.length
                            ? { scheduleActionIds: scheduleActions }
                            : {}),
                          catalogIds,
                          variables: variableEvents
                            ? [{ scope: variableScope, keyPrefix }]
                            : [],
                        },
                  access:
                    transport === "udp"
                      ? { variables: [], operations: [] }
                      : {
                          variables:
                            readVariables || writeVariables
                              ? [
                                  {
                                    scope: variableScope,
                                    keyPrefix,
                                    read: readVariables,
                                    write: writeVariables,
                                  },
                                ]
                              : [],
                          operations: rules,
                          events: eventRules,
                        },
                  expiresAt: Date.now() + Number(days) * 86400000,
                },
              );
              setToken(result.token);
              setName("");
              setSelected([]);
              setCatalogIds([]);
              setEventActions([]);
              setStepActions([]);
              setScheduleActions([]);
              setVariableEvents(false);
              setVariableScope("global");
              setKeyPrefix("");
              setReadVariables(false);
              setWriteVariables(false);
              setEventRules([]);
              setOperations([]);
              setOperationInputs({});
            })
          }
        >
          Create developer grant
        </Button>
        {token && (
          <>
            <Field
              label="Developer token"
              layout="row"
              xstyle={automationForm.field}
            >
              <Input
                value={token}
                readOnly
                onFocus={(event) => event.target.select()}
              />
            </Field>
            <Text size="small" tone="muted">
              Save this token now. It cannot be shown again.
            </Text>
            <Button
              size="small"
              onClick={() =>
                void copyText(token).catch(() =>
                  setError(
                    "Could not copy token. Select and copy it manually.",
                  ),
                )
              }
            >
              Copy developer token
            </Button>
            <Button size="small" onClick={() => setToken("")}>
              Hide developer token
            </Button>
          </>
        )}
        {grants.map((grant) => (
          <div key={grant.id} {...stylex.props(sharingStyles.entry)}>
            <span {...stylex.props(sharingStyles.content)}>
              <Text>{grant.name}</Text>
              <Text size="small" tone="muted">
                {grant.transport} · {grant.actionIds.length} actions ·{" "}
                {grant.events.catalogIds?.length ?? 0} discoverable ·{" "}
                {grant.events.actionIds.length} observed actions ·{" "}
                {grant.events.stepActionIds?.length ?? 0} step feeds ·{" "}
                {grant.events.scheduleActionIds?.length ?? 0} schedule feeds ·{" "}
                {grant.events.variables.length} observed variable scopes ·{" "}
                {grant.access.variables.length} variable permissions ·{" "}
                {grant.access.operations.length} operations ·{" "}
                {grant.access.events?.length ?? 0} automation events · expires{" "}
                {new Date(grant.expiresAt).toLocaleDateString()}
              </Text>
              {grant.companion?.feeds.map((feed) => (
                <Text
                  key={feed.name}
                  size="small"
                  tone="muted"
                  xstyle={sharingStyles.name}
                  title={companionFeedSummary(feed)}
                >
                  {companionFeedSummary(feed)}
                </Text>
              ))}
              {grant.access.variables.map((rule, index) => (
                <Text key={`access-${index}`} size="small" tone="muted">
                  {rule.scope} · {rule.keyPrefix || "All keys"} ·{" "}
                  {rule.read ? "Read " : ""}
                  {rule.write ? "Write" : ""}
                </Text>
              ))}
              {grant.access.operations.map((rule, index) => (
                <Text key={`operation-${index}`} size="small" tone="muted">
                  {rule.id}
                  {rule.connectionId ? ` · ${rule.connectionId}` : ""}
                  {rule.inputs
                    ? ` · Exact inputs: ${JSON.stringify(rule.inputs)}`
                    : " · All inputs"}
                </Text>
              ))}
              {(grant.access.events ?? []).map((rule, index) => (
                <Text key={`event-${index}`} size="small" tone="muted">
                  {rule.event} · {eventScope(rule.resource)}
                </Text>
              ))}
              {grant.events.variables.map((rule, index) => (
                <Text
                  key={index}
                  size="small"
                  tone="muted"
                  title={`${rule.scope}: ${rule.keyPrefix || "all keys"}`}
                  xstyle={sharingStyles.name}
                >
                  {rule.scope} ·{" "}
                  {rule.keyPrefix ? `${rule.keyPrefix}*` : "all keys"}
                </Text>
              ))}
            </span>
            <Button
              size="small"
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  await client.request("/api/developer/revoke-grant", {
                    id: grant.id,
                  });
                  setToken("");
                })
              }
              aria-label={`Revoke developer grant ${grant.name}`}
            >
              Revoke
            </Button>
          </div>
        ))}
      </section>
    </Section>
  );
}
