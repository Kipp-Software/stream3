import { useClock } from "../../rendering/clock";
import { RunVariables } from "./RunVariables";
import { ShowModes } from "../editor/ShowModes";
import { automationForm } from "../form.styles";
import { memo, useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Zap,
  Pause,
  Play,
  Workflow,
  ChevronRight,
  Clock,
  FlaskConical,
  ArrowUpRight,
  ListOrdered,
  History,
  X,
} from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import {
  automationStepSummary,
  type ApiOutput,
  type AutomationRun,
  type AutomationRunSummary,
} from "@stream3/contracts";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { Button, IconButton } from "../../ui/Button";
import { DocumentSection } from "../../ui/DocumentPage";
import { NumberField } from "../../ui/NumberField";
import { Section } from "../../ui/Section";
import { Text } from "../../ui/Text";
import { colors, space } from "../../ui/tokens.stylex";
import { AutomationDiagnostics } from "./Diagnostics";
import { AutomationBadge } from "../appearance";

type State = ApiOutput<"/api/automations/list">;
const time = (at?: number) =>
  at === undefined ? "—" : new Date(at).toLocaleTimeString();
const duration = (ms: number) =>
  ms < 1000 ? `${Math.max(0, ms)} ms` : `${Math.round(ms / 1000)} sec`;
const waiting = {
  child: "Waiting for child",
  signal: "Waiting for signal",
  paused: "Queue paused",
  "queue-busy": "Waiting for this queue",
  "workers-busy": "All workers busy",
  ready: "Ready to start",
};
export function AutomationMonitor({
  client,
  state,
  disabled,
  active,
  action,
  selected,
  onSelect: select,
}: {
  selected: string | null;
  onSelect: (id: string | null) => void;
  client: Stream3Client;
  state: State;
  disabled: boolean;
  active: boolean;
  action: (fn: () => Promise<void>) => Promise<void>;
}) {
  const now = useClock(active);
  const inspector = useRef<HTMLElement>(null);
  const [activityView, setActivityView] = useState<"history" | "diagnostics">(
    "history",
  );
  const [activePage, setActivePage] = useState(0);
  const [older, setOlder] =
    useState<ApiOutput<"/api/automations/history"> | null>(null);
  useEffect(() => {
    if (selected && window.matchMedia("(max-width: 850px)").matches)
      inspector.current?.scrollIntoView({ block: "start" });
  }, [selected]);
  const selectedSummary =
    state.runs.find((run) => run.id === selected) ??
    older?.runs.find((run) => run.id === selected);
  const selectedUpdate = selectedSummary
    ? `${selectedSummary.updatedAt}:${selectedSummary.status}:${selectedSummary.currentStep?.index}:${selectedSummary.currentStep?.status}:${selectedSummary.cancelRequested}`
    : "";
  const current = state.runs.filter(
    (r) =>
      r.status === "queued" || r.status === "running" || r.status === "waiting",
  );
  const history =
    older?.runs ??
    state.runs.filter(
      (r) =>
        r.status !== "queued" &&
        r.status !== "running" &&
        r.status !== "waiting",
    );
  const cursor = older ? older.next : state.historyCursor;
  const lastActivePage = Math.max(0, Math.ceil(current.length / 50) - 1);
  const visibleActivePage = Math.min(activePage, lastActivePage);
  const rows = (runs: readonly AutomationRunSummary[]) =>
    runs.map((run) => (
      <div
        key={run.id}
        {...stylex.props(styles.run, selected === run.id && styles.selected)}
      >
        <Button
          variant="quiet"
          size="small"
          aria-pressed={selected === run.id}
          xstyle={styles.runButton}
          onClick={() => select(run.id)}
        >
          <span {...stylex.props(styles.runContent)}>
            <span {...stylex.props(styles.row)}>
              <Workflow size={14} aria-hidden="true" />
              <Text>{run.name}</Text>
              <AutomationBadge kind={{ entity: "run", type: run.status }} />
            </span>
            <span {...stylex.props(styles.metadata)}>
              <span {...stylex.props(styles.detail)}>
                {run.dryRun ? (
                  <FlaskConical size={13} />
                ) : (
                  <ListOrdered size={13} />
                )}
                {run.dryRun ? "Preview" : run.queue}
              </span>
              <span {...stylex.props(styles.detail)}>
                <Clock size={13} />
                {time(run.createdAt)}
              </span>
              {run.waiting ? (
                <Text size="small" tone="warning">
                  {waiting[run.waiting]}
                </Text>
              ) : (
                <span {...stylex.props(styles.detail)}>
                  {run.currentStep
                    ? `Step ${run.currentStep.index + 1}/${run.stepCount}`
                    : `${run.stepCount} steps`}
                  {run.currentStep && (
                    <Text size="small" tone="muted">
                      {run.currentStep.type}
                    </Text>
                  )}
                </span>
              )}
            </span>
          </span>
          <ChevronRight size={14} aria-hidden="true" />
        </Button>
        {(run.status === "queued" ||
          run.status === "running" ||
          run.status === "waiting") && (
          <Button
            loading={run.cancelRequested}
            size="small"
            disabled={disabled || run.cancelRequested}
            onClick={() =>
              void action(async () => {
                await client.request("/api/automations/cancel", { id: run.id });
              })
            }
          >
            <X size={13} />
            Cancel
          </Button>
        )}
      </div>
    ));
  return (
    <>
      <ShowModes
        client={client}
        state={state.showModes}
        disabled={disabled || !active}
      />
      {state.intake.pending > 0 && (
        <Text as="output" size="small">
          {state.intake.pending} accepted event actions waiting for automation
          capacity. {state.intake.error}
        </Text>
      )}
      <section aria-label="Queues" {...stylex.props(styles.queueScroll)}>
        <div {...stylex.props(styles.queueTable)}>
          <div {...stylex.props(styles.queueHeader)}>
            <Button
              size="small"
              xstyle={styles.pauseAll}
              disabled={disabled || state.queues.every((q) => q.paused)}
              onClick={() =>
                void action(async () => {
                  await client.request("/api/automations/queue-control", {
                    type: "pause-all",
                    queues: state.queues,
                  });
                })
              }
            >
              <Pause size={13} />
              Pause all
            </Button>
          </div>
          {state.queues.map((q) => (
            <div key={q.name} {...stylex.props(styles.queue)}>
              <Text title={q.name} xstyle={styles.queueName}>
                {q.name}
              </Text>
              <AutomationBadge
                kind={{
                  entity: "queue",
                  type: q.paused
                    ? "paused"
                    : q.concurrency === 1
                      ? "sequential"
                      : "parallel",
                }}
              />
              <AutomationBadge
                kind={{ entity: "run", type: "running" }}
                count={q.running}
              />
              <AutomationBadge
                kind={{ entity: "run", type: "queued" }}
                count={q.pending}
              />
              <AutomationBadge
                kind={{ entity: "run", type: "waiting" }}
                count={q.waiting}
              />
              <NumberField
                xstyle={automationForm.number}
                label="Concurrency"
                name={`${q.name} concurrent runs`}
                unit=""
                value={q.concurrency}
                min={1}
                max={4}
                step={1}
                disabled={disabled}
                change={(concurrency) =>
                  void action(async () => {
                    await client.request("/api/automations/queue", {
                      name: q.name,
                      concurrency,
                      paused: q.paused,
                      revision: q.revision,
                    });
                  })
                }
              />
              <Button
                size="small"
                disabled={disabled}
                onClick={() =>
                  void action(async () => {
                    await client.request("/api/automations/queue", {
                      name: q.name,
                      concurrency: q.concurrency,
                      paused: !q.paused,
                      revision: q.revision,
                    });
                  })
                }
              >
                {q.paused ? <Play size={13} /> : <Pause size={13} />}
                {q.paused ? "Resume" : "Pause"}
              </Button>
              <Button
                size="small"
                variant="danger"
                xstyle={styles.cancelPending}
                disabled={disabled || !q.pending}
                title="Cancel pending runs only. Running actions continue."
                onClick={() =>
                  void action(async () => {
                    await client.request("/api/automations/queue-control", {
                      type: "cancel-pending",
                      queue: q,
                    });
                  })
                }
              >
                <X size={13} />
                Cancel pending ({q.pending})
              </Button>
              <span {...stylex.props(styles.detail)}>
                {q.oldestQueuedAt !== null && (
                  <>
                    <Clock size={13} />
                    Oldest {duration(now - q.oldestQueuedAt)}
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </section>
      <div {...stylex.props(styles.columns)}>
        <div {...stylex.props(styles.list)}>
          <DocumentSection compact title={`Active runs (${current.length})`}>
            {current.length ? (
              <>
                {rows(
                  current.slice(
                    visibleActivePage * 50,
                    (visibleActivePage + 1) * 50,
                  ),
                )}
                {current.length > 50 && (
                  <div {...stylex.props(styles.row)}>
                    <Button
                      size="small"
                      disabled={visibleActivePage === 0}
                      onClick={() => setActivePage(visibleActivePage - 1)}
                    >
                      Previous
                    </Button>
                    <Text size="small" tone="muted">
                      Page {visibleActivePage + 1} of {lastActivePage + 1}
                    </Text>
                    <Button
                      size="small"
                      disabled={visibleActivePage === lastActivePage}
                      onClick={() => setActivePage(visibleActivePage + 1)}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <Text tone="muted">No active runs.</Text>
            )}
          </DocumentSection>
          <div {...stylex.props(styles.activity)}>
            <SegmentedControl
              label="Run activity"
              value={activityView}
              onValueChange={setActivityView}
              options={[
                {
                  value: "history",
                  label: (
                    <>
                      <History size={14} />
                      History
                    </>
                  ),
                },
                {
                  value: "diagnostics",
                  label: (
                    <>
                      <Zap size={14} />
                      Trigger diagnostics
                    </>
                  ),
                },
              ]}
            />
            {activityView === "history" ? (
              <section aria-label="History" {...stylex.props(styles.stack)}>
                <div>
                  {history.length ? (
                    rows(history)
                  ) : (
                    <Text tone="muted">No completed runs yet.</Text>
                  )}
                </div>
                <div {...stylex.props(styles.row)}>
                  {older && (
                    <Button size="small" onClick={() => setOlder(null)}>
                      Latest
                    </Button>
                  )}
                  <Button
                    size="small"
                    disabled={disabled || !cursor}
                    onClick={() =>
                      void action(async () => {
                        if (cursor)
                          setOlder(
                            await client.request("/api/automations/history", {
                              before: cursor,
                            }),
                          );
                      })
                    }
                  >
                    <History size={13} />
                    Older runs
                  </Button>
                </div>
              </section>
            ) : (
              <AutomationDiagnostics
                client={client}
                active={active}
                names={
                  new Map(
                    state.definitions.map((item) => [
                      item.definition.id,
                      item.definition.name,
                    ]),
                  )
                }
                onSelect={select}
              />
            )}
          </div>
        </div>
        <aside
          ref={inspector}
          aria-label="Run inspector"
          {...stylex.props(styles.inspector)}
        >
          <div {...stylex.props(styles.row)}>
            <Text>Run inspector</Text>
            {selected && (
              <IconButton
                variant="quiet"
                label="Close run inspector"
                title="Close inspector"
                onClick={() => select(null)}
              >
                <X size={14} />
              </IconButton>
            )}
          </div>
          {selected ? (
            <SelectedRun
              key={selected}
              client={client}
              selected={selected}
              active={active}
              selectedUpdate={selectedUpdate}
              onInspect={select}
            />
          ) : (
            <Text tone="muted">Select a run.</Text>
          )}
        </aside>
      </div>
    </>
  );
}
function SelectedRun({
  client,
  selected,
  active,
  selectedUpdate,
  onInspect,
}: {
  client: Stream3Client;
  selected: string;
  active: boolean;
  selectedUpdate: string;
  onInspect: (id: string) => void;
}) {
  const [inspection, setInspection] = useState<
    | { status: "loading" }
    | { status: "failed"; error: string }
    | { status: "ready"; run: AutomationRun }
  >({ status: "loading" });
  const [inspectAttempt, setInspectAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/automations/inspect",
        { id: selected },
        { signal: controller.signal },
      )
      .then((run) => {
        if (!controller.signal.aborted) {
          setInspection({ status: "ready", run });
        }
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setInspection({
            status: "failed",
            error: e instanceof Error ? e.message : "Could not inspect run",
          });
      });
    return () => controller.abort();
  }, [client, selected, selectedUpdate, active, inspectAttempt]);
  switch (inspection.status) {
    case "loading":
      return (
        <Text as="output" tone="muted">
          Loading run…
        </Text>
      );
    case "failed":
      return (
        <>
          <Text role="alert" tone="danger">
            {inspection.error}
          </Text>
          <Button
            size="small"
            disabled={!active}
            onClick={() => {
              setInspection({ status: "loading" });
              setInspectAttempt((attempt) => attempt + 1);
            }}
          >
            Retry inspection
          </Button>
        </>
      );
    case "ready":
      return <RunInspection run={inspection.run} onInspect={onInspect} />;
  }
}
export const RunInspection = memo(function RunInspection({
  run,
  onInspect,
}: {
  run: AutomationRun;
  onInspect?: (id: string) => void;
}) {
  return (
    <div {...stylex.props(styles.stack)}>
      <Text>{run.name}</Text>
      <div {...stylex.props(styles.row)}>
        <AutomationBadge kind={{ entity: "run", type: run.status }} />
        <Text tone="muted" size="small">
          Revision {run.revision}
        </Text>
        <span {...stylex.props(styles.detail)}>
          <ListOrdered size={13} />
          {run.queue}
        </span>
        {run.dryRun && (
          <span {...stylex.props(styles.detail)}>
            <FlaskConical size={13} />
            Preview
          </span>
        )}
      </div>
      {run.parentRunId && onInspect && (
        <Button
          size="small"
          variant="quiet"
          onClick={() => onInspect(run.parentRunId!)}
        >
          <ArrowUpRight size={13} />
          Parent run
        </Button>
      )}
      {run.checkpoint && (
        <div {...stylex.props(styles.row)}>
          <Text size="small" tone="muted">
            Deadline {time(run.checkpoint.deadline)}
          </Text>
          {onInspect && "childRunId" in run.checkpoint && (
            <Button
              size="small"
              onClick={() => {
                if (run.checkpoint && "childRunId" in run.checkpoint)
                  onInspect(run.checkpoint.childRunId);
              }}
            >
              <ArrowUpRight size={13} />
              Open child run
            </Button>
          )}
        </div>
      )}
      <dl {...stylex.props(styles.facts)}>
        <dt>Queued</dt>
        <dd>{time(run.createdAt)}</dd>
        <dt>Started</dt>
        <dd>{time(run.startedAt)}</dd>
        <dt>Finished</dt>
        <dd>{time(run.finishedAt)}</dd>
        <dt>Queue wait</dt>
        <dd>
          {run.startedAt === undefined
            ? "—"
            : duration(run.startedAt - run.createdAt)}
        </dd>
        <dt>Duration</dt>
        <dd>
          {run.startedAt === undefined || run.finishedAt === undefined
            ? "—"
            : duration(run.finishedAt - run.startedAt)}
        </dd>
      </dl>
      {run.completionReason && (
        <Text size="small">
          {
            {
              finished: "All steps finished",
              stop: "Stopped explicitly by an action",
              condition: "Stopped because a condition did not match",
            }[run.completionReason]
          }
        </Text>
      )}
      {"error" in run && (
        <Text role="alert" tone="danger">
          {run.error}
        </Text>
      )}
      <RunVariables key={run.id} run={run} />
      <Section title="Trigger inputs" hint={run.input.type} open={false}>
        <div {...stylex.props(styles.row)}>
          <Text size="small" tone="muted">
            Source: {run.input.source}
          </Text>
          {run.input.event && (
            <Text size="small" tone="muted">
              Event: {run.input.event}
            </Text>
          )}
        </div>
        <pre {...stylex.props(styles.json)}>
          {JSON.stringify(run.input.fields, null, 2)}
        </pre>
      </Section>
      {run.steps.map((step, index) => {
        const log = run.log.find((l) => l.index === index);
        const source = run.sources?.[index];
        const branches = log?.output?.branches;
        const branchIds = Array.isArray(branches)
          ? branches.map((item) =>
              item && typeof item === "object" && !Array.isArray(item)
                ? item.runId
                : undefined,
            )
          : Array.isArray(log?.output?.runIds)
            ? log.output.runIds
            : [];
        return (
          <Section
            key={index}
            title={
              <>
                <span>{index + 1}. </span>
                <AutomationBadge kind={{ entity: "step", type: step.type }} />
              </>
            }
            hint={log?.status ?? "Not reached"}
            open={
              log?.status === "running" ||
              log?.status === "waiting" ||
              log?.status === "unknown" ||
              log?.status === "failed"
            }
          >
            {step.type === "enqueue" &&
              step.completion.type === "wait" &&
              step.completion.parallel &&
              onInspect &&
              !run.dryRun &&
              branchIds.map(
                (id, i) =>
                  typeof id === "string" && (
                    <Button
                      key={id}
                      size="small"
                      variant="quiet"
                      onClick={() => onInspect(id)}
                    >
                      <ArrowUpRight size={13} /> Open branch {i + 1}
                    </Button>
                  ),
              )}
            {step.type === "enqueue" &&
              typeof log?.output?.runId === "string" &&
              onInspect &&
              !run.dryRun && (
                <Button
                  size="small"
                  variant="quiet"
                  onClick={() => onInspect(log.output!.runId as string)}
                >
                  <ArrowUpRight size={13} />
                  Open child run
                </Button>
              )}
            {source && (
              <div {...stylex.props(styles.row)}>
                <Text tone="muted" size="small">
                  {source.name}
                </Text>
                <Text tone="muted" size="small">
                  Authored step {source.stepIndex + 1}
                </Text>
              </div>
            )}
            <Text size="small">{automationStepSummary(step)}</Text>
            {log?.level && (
              <Text
                size="small"
                tone={log.level === "warning" ? "warning" : "muted"}
              >
                {log.level === "warning"
                  ? "Warning"
                  : log.level === "debug"
                    ? "Debug"
                    : "Info"}
              </Text>
            )}
            {log?.message && log.message !== automationStepSummary(step) && (
              <Text size="small">{log.message}</Text>
            )}
            {log?.startedAt !== undefined && (
              <div {...stylex.props(styles.metadata)}>
                <span {...stylex.props(styles.detail)}>
                  <Clock size={13} />
                  Started {time(log.startedAt)}
                </span>
                {log.finishedAt !== undefined && (
                  <span>
                    Duration {duration(log.finishedAt - log.startedAt)}
                  </span>
                )}
              </div>
            )}
            {log && "after" in log && (
              <Text size="small">
                {JSON.stringify(log.before)} → {JSON.stringify(log.after)}
              </Text>
            )}
            <pre {...stylex.props(styles.json)}>
              {JSON.stringify(log?.resolved ?? step, null, 2)}
            </pre>
            {log?.selection_draw !== undefined && (
              <Text size="small">
                Pinned selection draw: {log.selection_draw}
              </Text>
            )}
            {log?.scriptCalls?.map((call) => (
              <div key={call.sequence}>
                <Text size="small">
                  Call {call.sequence}: {call.method} — {call.status}
                </Text>
                {call.error && (
                  <Text size="small" tone="danger">
                    {call.error}
                  </Text>
                )}
                <pre {...stylex.props(styles.json)}>
                  {JSON.stringify(
                    {
                      prepared: call.prepared,
                      progress: call.progress,
                      result: call.result,
                    },
                    null,
                    2,
                  )}
                </pre>
              </div>
            ))}
            {log?.prepared && (
              <>
                <Text size="small">
                  {"kind" in log.prepared &&
                  log.prepared.kind === "first-words-reset"
                    ? "Account history selected for reset"
                    : "Selected targets before changes"}
                </Text>
                <pre {...stylex.props(styles.json)}>
                  {JSON.stringify(log.prepared, null, 2)}
                </pre>
              </>
            )}
            {log?.progress && (
              <Text size="small">
                Acknowledged requests: {log.progress.acknowledged_count} of{" "}
                {log.progress.selected_count}. Rejected:{" "}
                {log.progress.rejected_count}. Unconfirmed:{" "}
                {log.progress.uncertain_count}. Not attempted:{" "}
                {log.progress.unattempted_count}.
              </Text>
            )}
            {log?.output && (
              <>
                <Text size="small">
                  {step.type === "log" ? "Trace fields" : "Returned fields"}
                </Text>
                <pre {...stylex.props(styles.json)}>
                  {JSON.stringify(log.output, null, 2)}
                </pre>
              </>
            )}
          </Section>
        );
      })}
    </div>
  );
});
const styles = stylex.create({
  runContent: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    flex: 1,
    minWidth: 0,
  },
  metadata: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.lg,
    color: colors["--muted"],
    fontSize: 11,
  },
  detail: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.xs,
    fontSize: 11,
    color: colors["--muted"],
  },
  row: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
  },
  activity: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    paddingBlock: space.lg,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  cancelPending: {
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
    opacity: { default: 1, ":disabled": 1 },
    color: {
      default: colors["--danger"],
      ":disabled": `color-mix(in srgb, ${colors["--danger"]} 65%, ${colors["--muted"]})`,
    },
    borderColor: `color-mix(in srgb, ${colors["--danger"]} 24%, transparent)`,
    backgroundColor: {
      default: `color-mix(in srgb, ${colors["--danger"]} 8%, transparent)`,
      ":hover:not(:disabled)": `color-mix(in srgb, ${colors["--danger"]} 16%, transparent)`,
    },
  },
  pauseAll: { gridColumn: "7", whiteSpace: "nowrap" },
  queueHeader: {
    display: "grid",
    gridColumn: "1 / -1",
    gridTemplateColumns: "subgrid",
    paddingInline: space.sm,
    paddingBottom: space.sm,
  },
  queueScroll: {
    overflowX: "auto",
    paddingBlock: space.xs,
    paddingInline: space.xs,
  },
  queueTable: {
    display: "grid",
    gridTemplateColumns:
      "minmax(100px, 1fr) max-content max-content max-content max-content 130px 88px max-content max-content",
    columnGap: space.md,
    minWidth: 860,
  },
  queueName: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  queue: {
    display: "grid",
    gridColumn: "1 / -1",
    gridTemplateColumns: "subgrid",
    alignItems: "center",
    paddingBlock: space.sm,
    paddingInline: space.sm,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    backgroundColor: {
      default: "transparent",
      ":nth-child(even)": colors["--raised"],
    },
  },
  columns: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(0, 1fr) minmax(240px, 0.8fr)",
      "@media (max-width: 850px)": "minmax(0, 1fr)",
    },
    gap: space.xl,
    alignItems: "start",
  },
  list: { minWidth: 0 },
  run: {
    display: "flex",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  runButton: {
    flex: 1,
    minWidth: 0,
    alignSelf: "stretch",
    justifyContent: "flex-start",
    flexWrap: "wrap",
    gap: space.sm,
    height: "auto",
    textAlign: "left",
    borderRadius: 0,
    paddingBlock: space.md,
    paddingInline: space.sm,
  },
  selected: { backgroundColor: colors["--hover"] },
  inspector: {
    minWidth: 0,
    gridRow: { default: "auto", "@media (max-width: 850px)": "1" },
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 6,
    paddingBlock: space.lg,
    paddingInline: space.lg,
    display: "flex",
    flexDirection: "column",
    gap: space.md,
  },
  stack: { display: "flex", flexDirection: "column", gap: space.md },
  facts: {
    display: "grid",
    gridTemplateColumns: "auto 1fr",
    gap: space.sm,
    marginBlock: 0,
    marginInline: 0,
    fontSize: 11,
  },
  json: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    fontSize: 11,
    marginBlock: 0,
    marginInline: 0,
    color: colors["--muted"],
  },
});
