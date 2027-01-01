import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Check, Pencil, Plus, Radio, Trash2 } from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import type {
  ApiOutput,
  AutomationShowModes,
  AutomationShowModeChange,
} from "@stream3/contracts";
import { Button, IconButton } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/Dialog";
import { Field, Input } from "../../ui/Field";
import { Fieldset } from "../../ui/Fieldset";
import { CheckboxField } from "../../ui/Checkbox";
import { Popover, PopoverPanel, PopoverTrigger } from "../../ui/Popover";
import { Section } from "../../ui/Section";
import { Text } from "../../ui/Text";
import { space, colors } from "../../ui/tokens.stylex";

type Mode = AutomationShowModes["modes"][number];
export function ShowModes({
  client,
  state,
  disabled,
}: {
  client: Stream3Client;
  state?: AutomationShowModes;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [latest, setLatest] = useState<AutomationShowModes>();
  const [catalog, setCatalog] =
    useState<ApiOutput<"/api/automations/show-modes">["actions"]>();
  const [editor, setEditor] = useState<{ mode: Mode; revision: number } | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [review, setReview] = useState<{
    mode: Mode;
    active: boolean;
    dirty: boolean;
    trigger: HTMLButtonElement;
  } | null>(null);
  const finalFocus = useRef<HTMLElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const saveButton = useRef<HTMLButtonElement>(null);
  const returnToMode = useRef<string | null>(null);
  const newMode = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const operation = useRef<AbortController | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (previousInputs === null || !Object.is(previousInputs[0], client)) {
    setPreviousInputs([client]);
    setLatest(undefined);
    setCatalog(undefined);
    setEditor(null);
    setError("");
    setPending(false);
    setReview(null);
  }
  useEffect(() => {
    return () => operation.current?.abort();
  }, [client]);
  if (disabled && pending) setPending(false);
  useEffect(() => {
    if (disabled) {
      operation.current?.abort();
    }
  }, [disabled]);
  const current =
    latest && (!state || latest.revision > state.revision) ? latest : state;
  const index =
    current?.modes.findIndex((mode) => mode.id === editor?.mode.id) ?? -1;
  const saved = current?.modes[index];
  const neighbor = current?.modes[index + 1] ?? current?.modes[index - 1];
  const unchanged =
    editor &&
    saved &&
    saved.name === editor.mode.name.trim() &&
    saved.actionIds.length === editor.mode.actionIds.length &&
    saved.actionIds.every((id) => editor.mode.actionIds.includes(id));
  const stale = editor && editor.revision !== current?.revision;
  if (review && (disabled || !open || (!pending && stale))) setReview(null);
  // Wait for the saved row to mount and the pending controls to re-enable.
  // Removal uses the confirmation's own finalFocus instead.
  useLayoutEffect(() => {
    const id = returnToMode.current;
    if (!id) return;
    returnToMode.current = null;
    if (!open || disabled || review) return;
    const target = editor
      ? saveButton.current
      : (editButtons.current.get(id) ?? newMode.current);
    target?.focus();
  }, [editor, pending, error, disabled, open, review]);
  useEffect(() => {
    if (!open || disabled) return;
    const abort = new AbortController();
    void client
      .request("/api/automations/show-modes", {}, { signal: abort.signal })
      .then((value) => {
        if (!abort.signal.aborted) {
          setLatest((current) =>
            !current || value.state.revision >= current.revision
              ? value.state
              : current,
          );
          setCatalog(value.actions);
        }
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load show modes",
          );
      });
    return () => abort.abort();
  }, [client, open, disabled]);
  const change = async (
    change: AutomationShowModeChange["change"],
    revision = current?.revision,
  ) => {
    if (disabled || pending || revision === undefined) return;
    if (
      change.type === "remove" &&
      (!review ||
        stale ||
        saved?.id !== change.id ||
        review.mode.id !== change.id)
    )
      return;
    const abort = new AbortController();
    operation.current = abort;
    setPending(true);
    setError("");
    try {
      const next = await client.request(
        "/api/automations/show-modes/change",
        { expectedRevision: revision, change },
        { signal: abort.signal },
      );
      if (!abort.signal.aborted) {
        setLatest(next);
        if (change.type === "remove") {
          finalFocus.current =
            (neighbor && editButtons.current.get(neighbor.id)) ??
            newMode.current;
          setReview(null);
        }
        if (change.type === "save" || change.type === "remove") setEditor(null);
      }
    } catch (cause) {
      if (!abort.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : "Could not change show mode",
        );
    } finally {
      if (!abort.signal.aborted) {
        if (change.type === "save") returnToMode.current = change.mode.id;
        setPending(false);
      }
    }
  };
  const activeId =
    current?.active.type === "mode" ? current.active.id : undefined;
  const active = current?.modes.find((mode) => mode.id === activeId);
  const filtered =
    catalog?.filter((action) =>
      `${action.name} ${action.group}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    ) ?? [];
  const groups = [...new Set(filtered.map((action) => action.group))];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button size="small" variant="quiet" />}
        disabled={disabled}
        aria-label={
          active ? `${active.name}, current audience mode` : undefined
        }
        title="Control audience interactions"
      >
        <Radio size={13} />
        {active ? active.name : "Audience mode"}
      </PopoverTrigger>
      <PopoverPanel title="Show modes" showHeader={false} width={380}>
        <div {...stylex.props(styles.body)}>
          <Text size="small" tone="muted">
            Suspend new chat and audience-event runs for selected actions.
            Accepted runs and manual controls continue.
          </Text>
          {(error || stale) && !review && (
            <Text role="alert" tone="danger" size="small">
              {error ||
                "Show modes changed. Reload the mode to replace your edits with its latest settings."}
            </Text>
          )}
          {!current && (
            <Text size="small" tone="muted">
              Loading show modes…
            </Text>
          )}
          {current && (
            <>
              <Button
                size="small"
                variant="quiet"
                xstyle={styles.name}
                disabled={pending || disabled || !!editor}
                onClick={() => void change({ type: "clear" })}
                aria-pressed={!activeId}
              >
                <Check
                  size={13}
                  {...stylex.props(!!activeId && styles.hiddenIcon)}
                />{" "}
                Normal / no audience restrictions
              </Button>
              {current.modes.map((mode) => (
                <div key={mode.id} {...stylex.props(styles.row)}>
                  <Button
                    size="small"
                    variant="quiet"
                    disabled={pending || disabled || !!editor}
                    aria-pressed={mode.id === activeId}
                    onClick={() =>
                      void change({ type: "activate", id: mode.id })
                    }
                    xstyle={styles.name}
                  >
                    <Check
                      size={13}
                      {...stylex.props(
                        mode.id !== activeId && styles.hiddenIcon,
                      )}
                    />
                    {mode.name}
                  </Button>
                  <Text size="caption" tone="muted">
                    {mode.actionIds.length} actions
                  </Text>
                  <IconButton
                    ref={(button) => {
                      if (button) editButtons.current.set(mode.id, button);
                      else editButtons.current.delete(mode.id);
                    }}
                    variant="quiet"
                    label={`Edit ${mode.name}`}
                    title="Edit show mode"
                    disabled={disabled || pending || !!editor}
                    onClick={() => {
                      setEditor({ mode, revision: current.revision });
                      setQuery("");
                      setError("");
                    }}
                  >
                    <Pencil size={12} />
                  </IconButton>
                </div>
              ))}
              <Button
                ref={newMode}
                hidden={!!editor}
                size="small"
                variant="quiet"
                disabled={disabled || pending || current.modes.length >= 32}
                onClick={() => {
                  setEditor({
                    mode: {
                      id: crypto.randomUUID(),
                      name: "",
                      actionIds: [],
                    },
                    revision: current.revision,
                  });
                  setQuery("");
                  setError("");
                }}
              >
                <Plus size={13} />
                New mode
              </Button>
            </>
          )}
          {editor && (
            <Fieldset disabled={disabled || pending} xstyle={styles.editor}>
              <Field label="Name">
                <Input
                  ref={nameInput}
                  placeholder="BRB"
                  maxLength={64}
                  value={editor.mode.name}
                  onChange={(e) =>
                    setEditor({
                      ...editor,
                      mode: { ...editor.mode, name: e.target.value },
                    })
                  }
                />
              </Field>
              <Text size="small">Suspend audience triggers for</Text>
              <Input
                aria-label="Find actions for show mode"
                placeholder="Find an action or group…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {!catalog ? (
                <Text size="small" tone="muted">
                  Loading actions…
                </Text>
              ) : !catalog.length ? (
                <Text size="small" tone="muted">
                  Save actions first, then select the interactions to suspend.
                </Text>
              ) : null}
              {groups.map((group) => {
                const actions = filtered.filter(
                  (action) => action.group === group,
                );
                const selected = actions.filter((action) =>
                  editor.mode.actionIds.includes(action.id),
                ).length;
                return (
                  <Section
                    key={group}
                    title={group || "Ungrouped"}
                    hint={String(actions.length)}
                  >
                    {editor.mode.id === activeId && (
                      <Text size="small" tone="muted">
                        This mode is active. Saving changes its audience
                        restrictions immediately.
                      </Text>
                    )}
                    <CheckboxField
                      label="Select these actions"
                      checked={selected === actions.length}
                      indeterminate={selected > 0 && selected < actions.length}
                      onCheckedChange={(checked) =>
                        setEditor({
                          ...editor,
                          mode: {
                            ...editor.mode,
                            actionIds: checked
                              ? [
                                  ...new Set([
                                    ...editor.mode.actionIds,
                                    ...actions.map((action) => action.id),
                                  ]),
                                ]
                              : editor.mode.actionIds.filter(
                                  (id) =>
                                    !actions.some((action) => action.id === id),
                                ),
                          },
                        })
                      }
                    />
                    {actions.map((action) => (
                      <CheckboxField
                        key={action.id}
                        label={action.name}
                        checked={editor.mode.actionIds.includes(action.id)}
                        onCheckedChange={(checked) =>
                          setEditor({
                            ...editor,
                            mode: {
                              ...editor.mode,
                              actionIds: checked
                                ? [...editor.mode.actionIds, action.id]
                                : editor.mode.actionIds.filter(
                                    (id) => id !== action.id,
                                  ),
                            },
                          })
                        }
                      />
                    ))}
                  </Section>
                );
              })}
              {editor.mode.actionIds
                .filter(
                  (id) =>
                    catalog && !catalog.some((action) => action.id === id),
                )
                .map((id) => (
                  <CheckboxField
                    key={id}
                    label={`Unavailable action / ${id}`}
                    checked
                    onCheckedChange={() =>
                      setEditor({
                        ...editor,
                        mode: {
                          ...editor.mode,
                          actionIds: editor.mode.actionIds.filter(
                            (value) => value !== id,
                          ),
                        },
                      })
                    }
                  />
                ))}
              <Text size="caption" tone="muted">
                Selections are explicit. New actions added to a group are not
                automatically suspended.
              </Text>
              {editor.mode.actionIds.length > 100 && (
                <Text role="alert" size="small" tone="danger">
                  Select at most 100 actions. Remove unavailable or unneeded
                  selections.
                </Text>
              )}
              <div {...stylex.props(styles.row)}>
                <Button
                  ref={saveButton}
                  size="small"
                  disabled={
                    !!stale ||
                    !!unchanged ||
                    !editor.mode.name.trim() ||
                    !editor.mode.actionIds.length ||
                    editor.mode.actionIds.length > 100
                  }
                  onClick={() =>
                    void change(
                      {
                        type: "save",
                        mode: { ...editor.mode, name: editor.mode.name.trim() },
                      },
                      editor.revision,
                    )
                  }
                >
                  Save mode
                </Button>
                <Button
                  size="small"
                  variant="quiet"
                  onClick={() => {
                    returnToMode.current = editor.mode.id;
                    setEditor(null);
                    setError("");
                  }}
                >
                  Cancel
                </Button>
                {(error || stale) && (
                  <Button
                    size="small"
                    variant="quiet"
                    title="Replace edits with the saved mode"
                    onClick={() => {
                      const abort = new AbortController();
                      operation.current = abort;
                      setPending(true);
                      void client
                        .request(
                          "/api/automations/show-modes",
                          {},
                          { signal: abort.signal },
                        )
                        .then((value) => {
                          if (abort.signal.aborted) return;
                          setLatest(value.state);
                          setCatalog(value.actions);
                          const saved = value.state.modes.find(
                            (mode) => mode.id === editor.mode.id,
                          );
                          setEditor({
                            mode: saved ?? editor.mode,
                            revision: value.state.revision,
                          });
                          setError("");
                        })
                        .catch((cause: unknown) => {
                          if (!abort.signal.aborted)
                            setError(
                              cause instanceof Error
                                ? cause.message
                                : "Could not reload mode",
                            );
                        })
                        .finally(() => {
                          if (!abort.signal.aborted) setPending(false);
                        });
                    }}
                  >
                    Reload mode
                  </Button>
                )}
                {saved && (
                  <IconButton
                    variant="quiet"
                    label="Delete show mode"
                    disabled={!!stale}
                    onClick={(event) => {
                      // A new revision disables or removes the delete button.
                      finalFocus.current = nameInput.current;
                      setError("");
                      setReview({
                        mode: saved,
                        active: saved.id === activeId,
                        dirty: !unchanged,
                        trigger: event.currentTarget,
                      });
                    }}
                  >
                    <Trash2 size={13} />
                  </IconButton>
                )}
              </div>
            </Fieldset>
          )}
        </div>
        {review && editor && (
          <ConfirmDialog
            title={`Delete show mode “${review.mode.name}”?`}
            description={`${
              review.active
                ? "This mode is active. Deleting it immediately returns to Normal. New chat and audience events can trigger the suspended actions again."
                : "This permanently removes the saved mode. Its actions are kept."
            }${review.dirty ? " Your unsaved edits will also be discarded." : ""}`}
            confirmLabel="Delete mode"
            busy={pending}
            finalFocus={finalFocus}
            error={error}
            onClose={() => {
              finalFocus.current = review.trigger;
              setReview(null);
            }}
            onConfirm={() =>
              void change(
                { type: "remove", id: review.mode.id },
                editor.revision,
              )
            }
          />
        )}
      </PopoverPanel>
    </Popover>
  );
}
const styles = stylex.create({
  body: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    paddingBlock: space.md,
    paddingInline: space.md,
    overflowY: "auto",
    minHeight: 0,
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    flexWrap: "wrap",
  },
  name: { flex: 1, minWidth: 0, justifyContent: "flex-start" },
  hiddenIcon: { opacity: 0 },
  editor: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    minWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingBlockStart: space.sm,
  },
});
