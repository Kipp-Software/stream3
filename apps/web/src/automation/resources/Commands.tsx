import { StatusRegion } from "../../ui/StatusRegion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Check,
  ChevronRight,
  Clock,
  FlaskConical,
  MessageSquare,
  Pencil,
  Plus,
  Shield,
  TriangleAlert,
  Workflow,
} from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput, AutomationDefinition } from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { Field, Input } from "../../ui/Field";
import { Listbox, ListboxItem } from "../../ui/Listbox";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { colors, space, type } from "../../ui/tokens.stylex";
import { AutomationBadge } from "../appearance";
import { automationForm } from "../form.styles";
import {
  commandRows,
  commandSample,
  filterCommands,
  newCommandAction,
  updateCommand,
  type CommandAction,
  type CommandRow,
  type CommandTrigger,
} from "./command-directory";

const platforms = [
  { value: "twitch", label: "Twitch" },
  { value: "youtube", label: "YouTube" },
  { value: "kick", label: "Kick" },
];
const permissions = [
  { value: "everyone", label: "Everyone" },
  { value: "subscriber", label: "Subscribers" },
  { value: "moderator", label: "Moderators" },
  { value: "broadcaster", label: "Broadcaster" },
];
export function AutomationCommands({
  actions,
  client,
  online,
  onChange,
  onEdit,
  onCreate,
  canCreate = true,
  active = true,
}: {
  canCreate?: boolean;
  active?: boolean;
  actions: readonly CommandAction[];
  client: Stream3Client;
  online: boolean;
  onChange: (definition: AutomationDefinition) => void;
  onEdit: (id: string, triggerIndex: number) => void;
  onCreate: (definition: AutomationDefinition) => void;
}) {
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("all");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const rows = useMemo(() => commandRows(actions), [actions]);
  const filtered = filterCommands(rows, query, provider, status);
  const row = rows.find((entry) => entry.key === selected);
  const selectedOption = useRef<HTMLElement>(null);
  const focusOnReveal = useRef(false);
  const selectionVisible = filtered.some((entry) => entry.key === selected);
  useLayoutEffect(() => {
    // Opening the inspector shortens the list. Keep the committed option
    // visible without taking arrow-key navigation away from the listbox.
    if (!selectionVisible) return;
    if (focusOnReveal.current) {
      focusOnReveal.current = false;
      selectedOption.current?.focus({ preventScroll: true });
    }
    selectedOption.current?.scrollIntoView({ block: "nearest" });
  }, [selected, selectionVisible]);
  return (
    <div {...stylex.props(styles.page)}>
      <div {...stylex.props(styles.toolbar, styles.filters)}>
        <Input
          aria-label="Search commands"
          placeholder="Search commands…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          xstyle={styles.search}
        />
        <Select
          xstyle={styles.filter}
          aria-label="Command platform"
          value={provider}
          options={[{ value: "all", label: "All platforms" }, ...platforms]}
          onValueChange={setProvider}
        />
        <Select
          xstyle={styles.filter}
          aria-label="Command status"
          value={status}
          options={[
            { value: "all", label: "All commands" },
            { value: "enabled", label: "Enabled" },
            { value: "disabled", label: "Disabled" },
            { value: "conflicts", label: "Alias overlaps" },
          ]}
          onValueChange={setStatus}
        />
        <Button
          size="small"
          disabled={!online || !canCreate}
          onClick={() => onCreate(newCommandAction(crypto.randomUUID()))}
        >
          <Plus size={14} />
          New command
        </Button>
      </div>
      <div {...stylex.props(styles.table)}>
        <div
          {...stylex.props(styles.columns, styles.heading)}
          aria-hidden="true"
        >
          <span>Command / aliases</span>
          <span>Platform</span>
          <span>Access</span>
          <span>Cooldown</span>
          <span>Action</span>
          <span>Action state</span>
          <span />
        </div>
        {filtered.length > 0 && (
          <Listbox
            label="Commands"
            value={selected}
            onValueChange={setSelected}
            xstyle={styles.list}
          >
            {filtered.map((entry) => (
              <ListboxItem
                key={entry.key}
                ref={selected === entry.key ? selectedOption : undefined}
                value={entry.key}
                label={entry.trigger.commands.join(", ") || "Add command"}
                xstyle={[styles.columns, styles.command]}
              >
                <span
                  {...stylex.props(styles.cell, styles.aliases)}
                  title={entry.trigger.commands.join(", ")}
                >
                  {selected === entry.key ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <MessageSquare size={14} aria-hidden="true" />
                  )}
                  <span {...stylex.props(styles.truncate)}>
                    {entry.trigger.commands.join(", ") || "Add command"}
                  </span>
                  {entry.conflicts.length > 0 && (
                    <TriangleAlert
                      size={14}
                      aria-label="Alias overlap"
                      {...stylex.props(styles.warning)}
                    />
                  )}
                </span>
                <span>
                  {
                    platforms.find(
                      (item) => item.value === entry.trigger.provider,
                    )?.label
                  }
                </span>
                <span {...stylex.props(styles.cell)}>
                  <Shield size={12} />
                  {
                    permissions.find(
                      (item) => item.value === entry.trigger.permission,
                    )?.label
                  }
                </span>
                <span
                  title="Action / per viewer cooldown"
                  {...stylex.props(styles.cell)}
                >
                  <Clock size={12} />
                  {entry.definition.cooldownSeconds}s /{" "}
                  {entry.definition.userCooldownSeconds}s
                </span>
                <span
                  {...stylex.props(styles.cell, styles.action)}
                  title={entry.definition.name}
                >
                  <Workflow size={12} />
                  <span {...stylex.props(styles.truncate)}>
                    {entry.definition.name || "Untitled action"}
                  </span>
                </span>
                <span {...stylex.props(styles.cell, styles.state)}>
                  <AutomationBadge
                    kind={{
                      entity: "definition",
                      type: entry.enabled ? "enabled" : "disabled",
                    }}
                  />
                  {entry.pendingDeployment && (
                    <Clock size={12} aria-label="Changes not yet live" />
                  )}
                  {entry.dirty && (
                    <Pencil size={12} aria-label="Unsaved changes" />
                  )}
                </span>
                <ChevronRight size={14} {...stylex.props(styles.chevron)} />
              </ListboxItem>
            ))}
          </Listbox>
        )}
        {!filtered.length && (
          <Text tone="muted" xstyle={styles.empty}>
            {rows.length ? "No matching commands" : "No commands yet"}
          </Text>
        )}
      </div>
      {row && (
        <CommandInspector
          key={row.key}
          reveal={
            selectionVisible
              ? undefined
              : () => {
                  focusOnReveal.current = true;
                  setQuery("");
                  setProvider("all");
                  setStatus("all");
                }
          }
          row={row}
          client={client}
          online={online && active}
          onChange={onChange}
          onEdit={onEdit}
        />
      )}
    </div>
  );
}
function CommandInspector({
  reveal,
  row,
  client,
  online,
  onChange,
  onEdit,
}: {
  reveal?: () => void;
  row: CommandRow;
  client: Stream3Client;
  online: boolean;
  onChange: (definition: AutomationDefinition) => void;
  onEdit: (id: string, triggerIndex: number) => void;
}) {
  const [message, setMessage] = useState(row.trigger.commands[0] ?? "");
  const [role, setRole] = useState<CommandTrigger["permission"]>("everyone");
  const [userId, setUserId] = useState("example-viewer");
  const [result, setResult] = useState<{
    key: string;
    value: ApiOutput<"/api/automation-drafts/simulate">;
  } | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  if (!online && pending) setPending(false);
  useEffect(() => {
    if (!online) {
      request.current?.abort();
    }
    return () => request.current?.abort();
  }, [online]);
  const change = (trigger: CommandTrigger) =>
    onChange(updateCommand(row, trigger));
  const signature = JSON.stringify([
    row.definition,
    row.revision,
    row.dirty,
    message,
    role,
    userId,
  ]);
  const currentResult = result?.key === signature ? result.value : null;
  const title = `${row.trigger.commands[0] || "Unnamed command"} / ${row.definition.name || "Untitled action"}`;
  return (
    <section aria-label="Command details" {...stylex.props(styles.inspector)}>
      <div {...stylex.props(styles.toolbar, styles.inspectorHeading)}>
        <Workflow size={14} />
        <Text title={title} xstyle={styles.truncate}>
          {title}
        </Text>
        <Button
          size="small"
          onClick={() => onEdit(row.definition.id, row.triggerIndex)}
        >
          <Pencil size={13} />
          {row.dirty ? "Review & save action" : "Edit action"}
        </Button>
      </div>
      <div {...stylex.props(styles.editor)}>
        {reveal && (
          <div {...stylex.props(styles.toolbar)}>
            <Text size="small" tone="muted">
              Selected command is outside the current filters.
            </Text>
            <Button size="small" onClick={reveal}>
              Reveal command
            </Button>
          </div>
        )}
        {row.pendingDeployment && (
          <Text size="small" tone="warning">
            Enabled action uses an earlier version.
          </Text>
        )}
        {row.conflicts.length > 0 && (
          <Text tone="warning" size="small" xstyle={styles.conflict}>
            <TriangleAlert size={13} {...stylex.props(styles.warning)} />
            <span>
              {row.conflicts.join(", ")} overlaps another trigger on{" "}
              {row.trigger.provider}. Both actions may run when enabled.
            </span>
          </Text>
        )}
        <div {...stylex.props(styles.fields)}>
          <Field
            label="Command & aliases"
            layout="row"
            xstyle={automationForm.field}
          >
            <Input
              value={row.trigger.commands.join(", ")}
              placeholder="!hello, !hi"
              onChange={(event) =>
                change({
                  ...row.trigger,
                  commands: event.target.value
                    .split(",")
                    .map((value) => value.trim()),
                })
              }
            />
          </Field>
          <Field label="Platform" layout="row" xstyle={automationForm.field}>
            <Select
              value={row.trigger.provider}
              options={platforms}
              onValueChange={(provider) =>
                change({
                  ...row.trigger,
                  provider: provider as CommandTrigger["provider"],
                })
              }
            />
          </Field>
          <Field label="Access" layout="row" xstyle={automationForm.field}>
            <Select
              value={row.trigger.permission}
              options={permissions}
              onValueChange={(permission) =>
                change({
                  ...row.trigger,
                  permission: permission as CommandTrigger["permission"],
                })
              }
            />
          </Field>
          <NumberField
            label="Action cooldown"
            value={row.definition.cooldownSeconds}
            min={0}
            max={86400}
            unit="sec"
            step={1}
            xstyle={automationForm.number}
            change={(cooldownSeconds) =>
              onChange({ ...row.definition, cooldownSeconds })
            }
          />
          <NumberField
            label="Viewer cooldown"
            value={row.definition.userCooldownSeconds}
            min={0}
            max={86400}
            unit="sec"
            step={1}
            xstyle={automationForm.number}
            change={(userCooldownSeconds) =>
              onChange({ ...row.definition, userCooldownSeconds })
            }
          />
        </div>
        <div {...stylex.props(styles.toolbar)}>
          <FlaskConical size={14} />
          <Text size="small">Check saved action</Text>
        </div>
        <div {...stylex.props(styles.toolbar)}>
          <Input
            aria-label="Sample command message"
            placeholder="!hello"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            xstyle={styles.search}
          />
          <Select
            xstyle={styles.filter}
            aria-label="Sample viewer role"
            value={role}
            options={permissions}
            onValueChange={(value) =>
              setRole(value as CommandTrigger["permission"])
            }
          />
          {(!!row.trigger.allowUsers?.length ||
            !!row.trigger.denyUsers?.length) && (
            <Field label="Test viewer ID" xstyle={styles.viewer}>
              <Input
                value={userId}
                onChange={(event) => setUserId(event.target.value)}
              />
            </Field>
          )}
          <Button
            loading={pending}
            size="small"
            disabled={
              !online ||
              row.dirty ||
              row.revision === 0 ||
              pending ||
              !message.trim()
            }
            onClick={() => {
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
                    id: row.definition.id,
                    expectedRevision: row.revision,
                    input: commandSample(
                      row.trigger.provider,
                      message,
                      role,
                      userId,
                    ),
                  },
                  { signal: controller.signal },
                )
                .then((value) => {
                  if (!controller.signal.aborted)
                    setResult({ key: signature, value });
                })
                .catch((cause: unknown) => {
                  if (!controller.signal.aborted)
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not check command",
                    );
                })
                .finally(() => {
                  if (!controller.signal.aborted) setPending(false);
                });
            }}
          >
            <FlaskConical size={13} />
            Check match
          </Button>
        </div>
        {row.dirty && (
          <Text size="small" tone="muted">
            Save action to test these edits.
          </Text>
        )}
        {error && (
          <Text tone="danger" role="alert">
            {error}
          </Text>
        )}
        {currentResult && (
          <StatusRegion xstyle={styles.toolbar}>
            <AutomationBadge
              kind={{
                entity: "decision",
                type: currentResult.matches ? "preview" : currentResult.reason,
              }}
            />
            <Text size="small">
              {currentResult.matches
                ? "Action matches"
                : "Action does not match"}
            </Text>
            <Text size="small" tone="muted">
              No action executed
            </Text>
          </StatusRegion>
        )}
      </div>
    </section>
  );
}
const styles = stylex.create({
  page: {
    containerType: "inline-size",
    containerName: "commands",
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    height: "100%",
    gap: space.md,
  },
  filters: { flexShrink: 0 },
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    flexWrap: "wrap",
  },
  search: { flex: "1 1 180px", width: "auto", minWidth: 140 },
  filter: { width: 145, flex: "0 0 145px" },
  viewer: { width: 150, flex: "0 1 150px" },
  table: { display: "flex", flexDirection: "column", minHeight: 0 },
  list: { overflowY: "auto", minHeight: 0, scrollbarWidth: "thin" },
  columns: {
    display: "grid",
    gridTemplateColumns:
      "minmax(160px, 1.5fr) 80px 110px 105px minmax(120px, 1fr) 100px 16px",
    gap: space.md,
    alignItems: "center",
    width: "100%",
    textAlign: "left",
    paddingInline: space.md,
    paddingBlock: space.md,
    boxSizing: "border-box",
    "@container commands (max-width: 820px)": {
      gridTemplateColumns:
        "minmax(50px, .65fr) minmax(80px, 1fr) minmax(96px, 1fr)",
      rowGap: space.xs,
    },
  },
  heading: {
    display: {
      default: "grid",
      "@container commands (max-width: 820px)": "none",
    },
    color: colors["--muted"],
    fontSize: type.label,
    flexShrink: 0,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  aliases: {
    "@container commands (max-width: 820px)": {
      gridColumn: "1 / 3",
      gridRow: "1",
    },
  },
  state: {
    "@container commands (max-width: 820px)": {
      gridColumn: "3",
      gridRow: "1",
      justifySelf: "end",
    },
  },
  action: {
    "@container commands (max-width: 820px)": {
      gridColumn: "1 / -1",
      gridRow: "2",
      color: colors["--text"],
    },
  },
  chevron: {
    "@container commands (max-width: 820px)": { display: "none" },
  },
  command: {
    borderRadius: 0,
    marginBlock: 0,
    minHeight: 38,
    fontSize: type.label,
    color: {
      default: colors["--muted"],
      ":is([data-selected])": colors["--text"],
    },
    backgroundColor: {
      default: "transparent",
      ":nth-child(even):not([data-selected], :hover)": colors["--panel"],
      ":hover": colors["--hover"],
      ":is([data-selected])": colors["--hover"],
    },
  },
  cell: { display: "flex", alignItems: "center", gap: space.xs, minWidth: 0 },
  truncate: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  warning: { color: colors["--warning"], flexShrink: 0 },
  empty: { paddingBlock: space.xl, paddingInline: space.md },
  inspector: {
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingBlock: space.md,
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    flexShrink: 0,
    maxHeight: "55%",
    boxSizing: "border-box",
    minHeight: 0,
  },
  inspectorHeading: { flexWrap: "nowrap", flexShrink: 0 },
  conflict: { display: "flex", alignItems: "baseline", gap: space.xs },
  editor: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minHeight: 0,
    overflowY: "auto",
    scrollbarWidth: "thin",
    overflowWrap: "anywhere",
  },
  fields: {
    display: "grid",
    gridTemplateColumns: {
      default: "repeat(2, minmax(0, 1fr))",
      "@container commands (max-width: 640px)": "minmax(0, 1fr)",
    },
    columnGap: space.xl,
    rowGap: space.xs,
  },
});
