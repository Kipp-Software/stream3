import {
  Braces,
  Save,
  Trash2,
  ChevronRight,
  Plus,
  RefreshCw,
  Copy,
} from "lucide-react";
import { AutomationBadge } from "../appearance";
import { sharingStyles } from "../sharing/sharing.styles";
import { automationForm } from "../form.styles";
import { useState, useEffect, useRef } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  equalAutomationValues,
  type AutomationRuntimeFields,
  type AccountProvider,
} from "@stream3/contracts";
import { Button, IconButton } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/Dialog";
import { Field, Input, Textarea } from "../../ui/Field";
import { SharingSection } from "../sharing/SharingWorkspace";
import { Text } from "../../ui/Text";
import { ProviderTabs } from "../../ui/ProviderTabs";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { Select } from "../../ui/Select";
import { space } from "../../ui/tokens.stylex";
import {
  displayStoredValue,
  createValueRequestFence,
  editValue,
  newValueEditor,
  parseValueEditor,
  type ValueEditor,
  type ValueKind,
} from "../editor/value-editor";

export function Values({
  client,
  disabled,
  embedded = false,
  active = true,
  providers = [],
}: {
  client: Stream3Client;
  disabled: boolean;
  embedded?: boolean;
  active?: boolean;
  providers?: readonly AccountProvider[];
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState("global");
  const [scopes, setScopes] = useState<
    readonly { scope: string; count: number }[]
  >([]);
  const [viewerId, setViewerId] = useState("");
  const [requestedProvider, setRequestedProvider] =
    useState<AccountProvider | null>(null);
  const viewerProvider =
    requestedProvider && providers.includes(requestedProvider)
      ? requestedProvider
      : providers[0];
  const [lifetime, setLifetime] = useState<"saved" | "temporary">("saved");
  const [values, setValues] = useState<AutomationRuntimeFields>({});
  const [loadedScope, setLoadedScope] = useState("");
  const [editor, setEditor] = useState<ValueEditor | null>(null);
  const [confirm, setConfirm] = useState(false);
  const finalFocus = useRef<HTMLElement>(null);
  const newValue = useRef<HTMLButtonElement>(null);
  const nextValue = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState("");
  const [reading, setReading] = useState(false);
  const [mutation, setMutation] = useState<"idle" | "pending">("idle");
  const [fence] = useState(createValueRequestFence);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [previousRequestInputs, setPreviousRequestInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousRequestInputs === null ||
    !Object.is(previousRequestInputs[0], client) ||
    !Object.is(previousRequestInputs[1], fence)
  ) {
    setPreviousRequestInputs([client, fence]);
    setEditor(null);
    setConfirm(false);
    setValues({});
    setLoadedScope("");
    setScopes([]);
    setReadError("");
    setScope("global");
    setError("");
    setMutation("idle");
    setNotice("");
  }
  useEffect(() => {
    fence.invalidate();

    return () => fence.invalidate();
  }, [client, fence]);
  const [previousRequestInputs1, setPreviousRequestInputs1] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousRequestInputs1 === null ||
    !Object.is(previousRequestInputs1[0], active) ||
    !Object.is(previousRequestInputs1[1], disabled) ||
    !Object.is(previousRequestInputs1[2], embedded) ||
    !Object.is(previousRequestInputs1[3], open) ||
    !Object.is(previousRequestInputs1[4], client) ||
    !Object.is(previousRequestInputs1[5], scope) ||
    !Object.is(previousRequestInputs1[6], refresh) ||
    !Object.is(previousRequestInputs1[7], mutation)
  ) {
    setPreviousRequestInputs1([
      active,
      disabled,
      embedded,
      open,
      client,
      scope,
      refresh,
      mutation,
    ]);
    setReading(
      active && !disabled && mutation !== "pending" && (embedded || open),
    );
  }
  useEffect(() => {
    if (!active || disabled || mutation === "pending" || (!embedded && !open))
      return;
    const controller = new AbortController();

    Promise.all([
      client.request(
        "/api/automations/values/list",
        { scope },
        { signal: controller.signal },
      ),
      client.request(
        "/api/automations/values/scopes",
        {},
        { signal: controller.signal },
      ),
    ])
      .then(([result, catalog]) => {
        if (controller.signal.aborted) return;
        setReadError("");
        setValues(result.values);
        setLoadedScope(scope);
        setScopes(catalog.scopes);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setReadError(
            error instanceof Error ? error.message : "Could not load values.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setReading(false);
      });
    return () => {
      controller.abort();
    };
  }, [active, disabled, embedded, open, client, scope, refresh, mutation]);
  const draft = editor && parseValueEditor(editor);
  const unchanged =
    editor?.baseline.exists &&
    draft?.type === "valid" &&
    equalAutomationValues(draft.value, editor.baseline.value);
  const stale =
    editor?.baseline.exists &&
    !equalAutomationValues(values[editor.key], editor.baseline.value);
  const available =
    active && !disabled && (embedded || open) && loadedScope === scope;
  if (confirm && (!available || stale)) setConfirm(false);
  async function change(remove = false) {
    if (!editor || !draft || !available || blocked || stale) return;
    if (remove ? !confirm || !editor.baseline.exists : unchanged) return;
    const parsed = remove
      ? { type: "valid" as const, value: editor.baseline.value }
      : draft;
    if (parsed.type === "invalid") {
      setError(parsed.message);
      return;
    }
    const current = fence.capture();
    setMutation("pending");
    setError("");
    try {
      const result = remove
        ? await client.request("/api/automations/values/remove", {
            scope,
            key: editor.key,
            expectedValue: editor.baseline.value,
          })
        : await client.request("/api/automations/values/set", {
            scope,
            key: editor.key,
            value: parsed.value,
            expectedExists: editor.baseline.exists,
            expectedValue: editor.baseline.value,
          });
      if (!current()) return;
      if (remove) {
        finalFocus.current =
          neighbor && Object.hasOwn(result.values, neighbor[0])
            ? nextValue.current
            : newValue.current;
        setConfirm(false);
      }
      setValues(result.values);
      setEditor(null);
      setNotice(remove ? "Value removed." : "Value saved.");
      setRefresh((n) => n + 1);
    } catch (error) {
      if (!current()) return;
      setError(
        error instanceof Error
          ? error.message
          : remove
            ? "Could not remove value."
            : "Could not save value.",
      );
    } finally {
      if (current()) setMutation("idle");
    }
  }
  const availableScopes = [
    ...new Set([
      "global",
      "temporary:global",
      ...scopes.map((item) => item.scope),
      scope,
    ]),
  ];
  const entries = Object.entries(values)
    .filter(([key, value]) =>
      `${key} ${displayStoredValue(value)}`
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
    )
    .sort(([a], [b]) => a.localeCompare(b));
  const busy = reading || mutation === "pending";
  const blocked = disabled || busy;
  // The mutation response already includes the new list. Keep it navigable
  // while refreshing the scope counts, and block writes until reading finishes.
  const cannotEdit = !available || mutation === "pending" || !!editor;
  const index = entries.findIndex(([key]) => key === editor?.key);
  const neighbor = entries[index + 1] ?? entries[index - 1];
  return (
    <SharingSection
      embedded={embedded}
      title={
        <span {...stylex.props(sharingStyles.heading)}>
          <Braces size={15} />
          Values
        </span>
      }
      expanded={open}
      onExpandedChange={setOpen}
    >
      <div {...stylex.props(styles.stack)}>
        <div {...stylex.props(sharingStyles.toolbar)}>
          <Select
            aria-label="Value scope"
            xstyle={sharingStyles.toolbarSelect}
            value={scope}
            disabled={blocked || !!editor}
            onValueChange={(next) => {
              setScope(next);
              setFilter("");
              setNotice("");
            }}
            options={availableScopes.map((value) => ({
              value,
              label:
                value === "global"
                  ? "Global / saved"
                  : value === "temporary:global"
                    ? "Global / temporary"
                    : value
                        .replace("temporary:", "Temporary / ")
                        .replace("viewer:", "Viewer / "),
            }))}
          />
          <IconButton
            variant="quiet"
            label="Refresh values"
            disabled={blocked}
            onClick={() => {
              setRefresh((n) => n + 1);
            }}
          >
            <RefreshCw size={14} />
          </IconButton>
          <Text size="small" tone="muted">
            {Object.keys(values).length} / 64
          </Text>
          <Button
            ref={newValue}
            size="small"
            disabled={cannotEdit}
            onClick={() => {
              setEditor(newValueEditor());
              setNotice("");
            }}
          >
            <Plus size={14} />
            New value
          </Button>
        </div>
        <Text size="small" tone="muted">
          {scope.startsWith("temporary:")
            ? "Temporary values reset when Live restarts."
            : "Saved values survive restarts."}{" "}
          Changes apply immediately.
        </Text>
        {!!providers.length && viewerProvider && (
          <div {...stylex.props(sharingStyles.group)}>
            <div {...stylex.props(sharingStyles.toolbar)}>
              <ProviderTabs
                providers={providers}
                value={viewerProvider}
                onValueChange={setRequestedProvider}
                disabled={blocked || !!editor}
                label="Viewer provider"
              />
              <SegmentedControl
                label="Value storage"
                value={lifetime}
                onValueChange={setLifetime}
                disabled={blocked || !!editor}
                options={[
                  { value: "saved", label: "Saved" },
                  { value: "temporary", label: "Temporary" },
                ]}
              />
            </div>
            <Field label="Viewer ID" layout="row" xstyle={automationForm.field}>
              <Input
                aria-label="Viewer ID"
                placeholder="Provider user ID"
                value={viewerId}
                maxLength={200}
                disabled={blocked || !!editor}
                onChange={(event) => setViewerId(event.target.value)}
              />
            </Field>
            <Button
              size="small"
              xstyle={sharingStyles.action}
              disabled={
                blocked || !!editor || !/^[^:]{1,200}$/.test(viewerId.trim())
              }
              onClick={() => {
                setScope(
                  `${lifetime === "temporary" ? "temporary:" : ""}viewer:${viewerProvider}:${viewerId.trim()}`,
                );
                setNotice("");
                setError("");
              }}
            >
              Open viewer values
            </Button>
          </div>
        )}

        <Input
          aria-label="Find a value"
          placeholder="Find a value…"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        {readError && (
          <Text role="alert" tone="danger">
            {readError}
          </Text>
        )}
        {(error || stale) && !confirm && (
          <Text role="alert" tone="danger">
            {error ||
              "The stored value changed. Use the latest value to replace your edits before continuing."}
          </Text>
        )}
        {notice && (
          <Text as="output" size="small" tone="muted">
            {notice}
          </Text>
        )}
        {editor && (
          <div {...stylex.props(sharingStyles.group)}>
            <Field label="Key" layout="row" xstyle={automationForm.field}>
              <Input
                value={editor.key}
                disabled={blocked || editor.baseline.exists}
                maxLength={60}
                onChange={(event) =>
                  setEditor({ ...editor, key: event.target.value })
                }
              />
            </Field>
            <Field label="Type" layout="row" xstyle={automationForm.field}>
              <Select
                value={editor.kind}
                disabled={blocked}
                onValueChange={(kind) =>
                  setEditor({
                    ...editor,
                    kind: kind as ValueKind,
                    text:
                      kind === "boolean"
                        ? "false"
                        : kind === "array"
                          ? "[]"
                          : kind === "object"
                            ? "{}"
                            : editor.text,
                  })
                }
                options={[
                  { value: "string", label: "Text" },
                  { value: "number", label: "Number" },
                  { value: "boolean", label: "Boolean" },
                  { value: "null", label: "Empty" },
                  { value: "array", label: "List (JSON)" },
                  { value: "object", label: "Object (JSON)" },
                ]}
              />
            </Field>
            {editor.kind !== "null" && (
              <Field label="Value" layout="row" xstyle={automationForm.field}>
                {editor.kind === "boolean" ? (
                  <Select
                    value={editor.text === "true" ? "true" : "false"}
                    disabled={blocked}
                    onValueChange={(text) => setEditor({ ...editor, text })}
                    options={[
                      { value: "false", label: "False" },
                      { value: "true", label: "True" },
                    ]}
                  />
                ) : editor.kind === "array" || editor.kind === "object" ? (
                  <Textarea
                    aria-label="JSON value"
                    value={editor.text}
                    maxLength={65536}
                    disabled={blocked}
                    onChange={(event) =>
                      setEditor({ ...editor, text: event.target.value })
                    }
                  />
                ) : (
                  <Input
                    value={editor.text}
                    maxLength={10000}
                    disabled={blocked}
                    onChange={(event) =>
                      setEditor({ ...editor, text: event.target.value })
                    }
                  />
                )}
              </Field>
            )}
            <div {...stylex.props(styles.row)}>
              <Button
                size="small"
                disabled={blocked || !editor.key || unchanged || stale}
                onClick={() => void change()}
              >
                <Save size={13} />
                Save value
              </Button>
              {editor.baseline.exists && (
                <Button
                  size="small"
                  disabled={blocked || stale}
                  onClick={(event) => {
                    finalFocus.current = event.currentTarget;
                    setError("");
                    setConfirm(true);
                  }}
                >
                  <Trash2 size={13} />
                  Remove value
                </Button>
              )}
              <Button
                size="small"
                variant="quiet"
                disabled={blocked}
                onClick={() => {
                  setEditor(null);
                  setError("");
                }}
              >
                Cancel
              </Button>
              {editor.baseline.exists && (
                <Button
                  size="small"
                  variant="quiet"
                  disabled={blocked}
                  onClick={() => {
                    setEditor(editValue(editor.key, values));
                    setError("");
                  }}
                >
                  Use latest value
                </Button>
              )}
            </div>
          </div>
        )}
        <div {...stylex.props(sharingStyles.list)} aria-busy={busy}>
          {entries.map(([key, value]) => (
            <div
              key={key}
              {...stylex.props(sharingStyles.entry, stylex.defaultMarker())}
            >
              <Button
                ref={neighbor?.[0] === key ? nextValue : undefined}
                size="small"
                variant="quiet"
                xstyle={sharingStyles.select}
                disabled={cannotEdit}
                onClick={() => {
                  setEditor(editValue(key, values));
                  setNotice("");
                }}
              >
                <span {...stylex.props(sharingStyles.content)}>
                  <span {...stylex.props(sharingStyles.heading)}>
                    <Text size="small" title={key} xstyle={sharingStyles.name}>
                      {key}
                    </Text>
                    <AutomationBadge
                      kind={{
                        entity: "value",
                        type:
                          value === null
                            ? "null"
                            : Array.isArray(value)
                              ? "array"
                              : typeof value === "object"
                                ? "object"
                                : (typeof value as
                                    | "string"
                                    | "number"
                                    | "boolean"),
                      }}
                    />
                  </span>
                  <Text size="small" tone="muted" xstyle={styles.wrap}>
                    {value === null ? "Empty" : displayStoredValue(value)}
                  </Text>
                </span>
                <ChevronRight size={14} />
              </Button>
              <IconButton
                variant="quiet"
                xstyle={sharingStyles.rowAction}
                label={`Copy ${key}`}
                title="Copy value"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(
                      value === null ? "null" : displayStoredValue(value),
                    )
                    .then(() => setNotice("Value copied."))
                    .catch(() => setError("Could not copy value."));
                }}
              >
                <Copy size={14} />
              </IconButton>
            </div>
          ))}
          {!entries.length && (
            <Text size="small" tone="muted">
              {busy
                ? "Loading values…"
                : filter
                  ? "No matching values."
                  : "No values in this scope yet."}
            </Text>
          )}
        </div>
        {confirm && editor && (
          <ConfirmDialog
            title={`Remove value “${editor.key}”?`}
            description={`This removes the stored value from ${scope} immediately. Automations will no longer find it.${unchanged ? "" : " Your unsaved edits will also be discarded."}`}
            confirmLabel="Remove value"
            busy={mutation === "pending"}
            disabled={reading}
            error={error}
            finalFocus={finalFocus}
            onClose={() => setConfirm(false)}
            onConfirm={() => void change(true)}
          />
        )}
      </div>
    </SharingSection>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.md },
  row: {
    display: "flex",
    gap: space.sm,
    alignItems: "center",
    flexWrap: "wrap",
  },
  wrap: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: 0,
  },
});
