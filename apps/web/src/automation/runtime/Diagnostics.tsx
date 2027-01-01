import { StatusRegion } from "../../ui/StatusRegion";
import { ChevronRight, Clock, Workflow, Zap } from "lucide-react";
import { explainAutomationDecision } from "./diagnosis";
import { AutomationBadge } from "../appearance";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import { obsTriggerEvents } from "@stream3/contracts";
import type {
  ApiOutput,
  AutomationDefinition,
  AutomationRuntimeFields,
  AutomationInput,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { Section } from "../../ui/Section";
import { colors, space } from "../../ui/tokens.stylex";
export function AutomationTriggerTest({
  client,
  definition,
  exampleTrigger,
  revision,
  fields,
  disabled,
}: {
  client: Stream3Client;
  definition: AutomationDefinition;
  exampleTrigger?: Extract<
    AutomationDefinition["triggers"][number],
    { type: "event" | "obs" }
  >;
  revision: number;
  fields: AutomationRuntimeFields | null;
  disabled: boolean;
}) {
  // Start with the event used by “Use example fields”. Keep manual overrides.
  const [type = exampleTrigger ? "event" : "chat", setType] =
    useState<AutomationInput["type"]>();
  const [
    source = exampleTrigger?.type === "obs"
      ? "obs"
      : (exampleTrigger?.source ?? "twitch"),
    setSource,
  ] = useState<string>();
  const [message, setMessage] = useState("!hello");
  const [role, setRole] = useState("everyone");
  const [firstMessage, setFirstMessage] = useState(false);
  const [
    event = exampleTrigger?.type === "obs"
      ? obsTriggerEvents[exampleTrigger.event]
      : (exampleTrigger?.event ?? ""),
    setEvent,
  ] = useState<string>();
  const [userId, setUserId] = useState("example-viewer");
  const [result, setResult] =
    useState<ApiOutput<"/api/automation-drafts/simulate"> | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], definition) ||
    !Object.is(previousInputs[1], revision) ||
    !Object.is(previousInputs[2], fields) ||
    !Object.is(previousInputs[3], type) ||
    !Object.is(previousInputs[4], source) ||
    !Object.is(previousInputs[5], message) ||
    !Object.is(previousInputs[6], role) ||
    !Object.is(previousInputs[7], firstMessage) ||
    !Object.is(previousInputs[8], event) ||
    !Object.is(previousInputs[9], userId)
  ) {
    setPreviousInputs([
      definition,
      revision,
      fields,
      type,
      source,
      message,
      role,
      firstMessage,
      event,
      userId,
    ]);
    setPending(false);
    setResult(null);
    setError("");
  }
  useEffect(() => {
    request.current?.abort();

    return () => request.current?.abort();
  }, [
    definition,
    revision,
    fields,
    type,
    source,
    message,
    role,
    firstMessage,
    event,
    userId,
  ]);
  return (
    <Section title="Check trigger matching" open={false}>
      <Field label="Sample input type">
        <Select
          value={type}
          options={["chat", "event", "timer", "manual"].map((value) => ({
            value,
            label: value,
          }))}
          onValueChange={(type) => {
            setType(type as AutomationInput["type"]);
            setResult(null);
          }}
        />
      </Field>
      <Field label="Sample source">
        <Input
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setResult(null);
          }}
        />
      </Field>
      {type === "event" && (
        <Field label="Sample event">
          <Input
            value={event}
            onChange={(e) => {
              setEvent(e.target.value);
              setResult(null);
            }}
          />
        </Field>
      )}
      {type === "chat" && (
        <>
          <Field label="Sample chat message">
            <Input
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setResult(null);
              }}
            />
          </Field>
          <Field label="Sample viewer role">
            <Select
              value={role}
              options={[
                "everyone",
                "subscriber",
                "moderator",
                "broadcaster",
              ].map((value) => ({ value, label: value }))}
              onValueChange={(role) => {
                setRole(role);
                setResult(null);
              }}
            />
          </Field>
          <CheckboxField
            label="First observed viewer message"
            checked={firstMessage}
            onCheckedChange={(first) => {
              setFirstMessage(first);
              setResult(null);
            }}
          />
        </>
      )}
      <Field label="Sample viewer ID">
        <Input
          value={userId}
          onChange={(e) => {
            setUserId(e.target.value);
            setResult(null);
          }}
        />
      </Field>
      <Button
        loading={pending}
        size="small"
        disabled={disabled || !fields || pending}
        onClick={() => {
          if (!fields) return;
          request.current?.abort();
          const controller = new AbortController();
          request.current = controller;
          setPending(true);
          setError("");
          setResult(null);
          void client
            .request(
              "/api/automation-drafts/simulate",
              {
                id: definition.id,
                expectedRevision: revision,
                input: {
                  id: crypto.randomUUID(),
                  type,
                  source,
                  event,
                  userId,
                  fields:
                    type === "chat"
                      ? {
                          ...fields,
                          message,
                          command: message.trim().split(/\s+/)[0].toLowerCase(),
                          args: message.trim().split(/\s+/).slice(1).join(" "),
                          role,
                          firstMessage,
                        }
                      : fields,
                },
              },
              { signal: controller.signal },
            )
            .then((next) => {
              if (!controller.signal.aborted) setResult(next);
            })
            .catch((error: unknown) => {
              if (!controller.signal.aborted)
                setError(
                  error instanceof Error
                    ? error.message
                    : "Could not check this trigger",
                );
            })
            .finally(() => {
              if (!controller.signal.aborted) setPending(false);
            });
        }}
      >
        Check saved trigger
      </Button>
      <Text size="small" tone="muted">
        Rejected triggers never enter the action, so an in-action decline branch
        cannot run. Timer gate decisions are recorded when the blocking reason
        changes.
      </Text>
      {error && (
        <Text role="alert" tone="danger">
          {error}
        </Text>
      )}
      {result && (
        <StatusRegion xstyle={styles.stack}>
          <Text>
            {result.matches ? "Trigger matches" : "Trigger does not match"}
          </Text>
          <Text size="small" tone="muted">
            {explainAutomationDecision(result.reason).label}.{" "}
            {explainAutomationDecision(result.reason).next}
          </Text>
          {Object.keys(result.fields).length > 0 && (
            <pre {...stylex.props(styles.json)}>
              {JSON.stringify(result.fields, null, 2)}
            </pre>
          )}
        </StatusRegion>
      )}
    </Section>
  );
}
export function AutomationDiagnostics({
  client,
  active,
  names,
  onSelect,
}: {
  client: Stream3Client;
  active: boolean;
  names: ReadonlyMap<string, string>;
  onSelect: (id: string) => void;
}) {
  const [state, setState] =
    useState<ApiOutput<"/api/automations/diagnostics"> | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const next = await client.request(
          "/api/automations/diagnostics",
          {},
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setState(next);
          setError("");
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error ? error.message : "Diagnostics unavailable",
          );
      }
      if (!controller.signal.aborted)
        timer = setTimeout(() => void refresh(), 5000);
    };
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, active]);
  const entries = state?.entries ?? [];
  const last = Math.max(0, Math.ceil(entries.length / 20) - 1);
  const selectedPage = Math.min(page, last);
  return (
    <section aria-label="Trigger diagnostics" {...stylex.props(styles.stack)}>
      <Text size="small" tone="muted">
        {state
          ? `${entries.length} recent decisions`
          : error
            ? "Diagnostics unavailable"
            : "Loading diagnostics…"}
      </Text>
      {error && (
        <Text role="alert" tone="danger">
          {error}
        </Text>
      )}
      {state && !entries.length && (
        <Text tone="muted">
          No trigger decisions recorded yet. Check that the action is deployed
          and its event source is connected. Only inputs considered for an
          action appear here.
        </Text>
      )}
      <div>
        {entries
          .slice(selectedPage * 20, selectedPage * 20 + 20)
          .map((entry) => {
            const content = (
              <>
                <span {...stylex.props(styles.decisionContent)}>
                  <span {...stylex.props(styles.nameRow)}>
                    <Workflow size={14} aria-hidden="true" />
                    <Text
                      size="small"
                      title={
                        names.get(entry.automationId) ?? entry.automationId
                      }
                      xstyle={styles.name}
                    >
                      {names.get(entry.automationId) ?? entry.automationId}
                    </Text>
                  </span>
                  <span {...stylex.props(styles.metadata)}>
                    <span {...stylex.props(styles.fact)}>
                      <Clock size={12} aria-hidden="true" />
                      {new Date(entry.at).toLocaleTimeString()}
                    </span>
                    <span {...stylex.props(styles.fact)} title="Trigger source">
                      <Zap size={12} aria-hidden="true" />
                      {entry.source}
                    </span>
                    <AutomationBadge
                      kind={{ entity: "decision", type: entry.reason }}
                    />
                  </span>
                  <Text size="small" tone="muted">
                    {explainAutomationDecision(entry.reason).label}.{" "}
                    {explainAutomationDecision(entry.reason).next}
                  </Text>
                </span>
                {entry.runId && <ChevronRight size={14} aria-hidden="true" />}
              </>
            );
            return entry.runId ? (
              <Button
                key={entry.id}
                variant="quiet"
                size="small"
                xstyle={styles.decision}
                onClick={() => onSelect(entry.runId!)}
              >
                {content}
              </Button>
            ) : (
              <div key={entry.id} {...stylex.props(styles.decision)}>
                {content}
              </div>
            );
          })}
      </div>
      {last > 0 && (
        <div {...stylex.props(styles.row)}>
          <Button
            size="small"
            disabled={selectedPage === 0}
            onClick={() => setPage(selectedPage - 1)}
          >
            Newer decisions
          </Button>
          <Text size="small">
            {selectedPage + 1} / {last + 1}
          </Text>
          <Button
            size="small"
            disabled={selectedPage === last}
            onClick={() => setPage(selectedPage + 1)}
          >
            Older decisions
          </Button>
        </div>
      )}
    </section>
  );
}
const styles = stylex.create({
  decision: {
    width: "100%",
    height: "auto",
    textAlign: "left",
    borderRadius: 0,
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "center",
    columnGap: space.md,
    paddingBlock: space.sm,
    paddingInline: space.sm,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  decisionContent: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    minWidth: 0,
  },
  nameRow: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    minWidth: 0,
    color: colors["--muted"],
  },
  name: { overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  metadata: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
    fontSize: 11,
    color: colors["--muted"],
    overflowWrap: "anywhere",
  },
  fact: { display: "inline-flex", alignItems: "center", gap: space.xs },

  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
    paddingBlock: space.xs,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderColor: colors["--line"],
  },
  stack: { display: "flex", flexDirection: "column", gap: space.sm },
  json: {
    fontSize: 11,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    color: colors["--muted"],
    marginBlock: 0,
  },
});
