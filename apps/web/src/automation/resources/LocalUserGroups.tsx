import { useLayoutEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  localUserGroupNameError,
  type LocalUserGroup,
  type LocalUserGroupList,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/Dialog";
import { Text } from "../../ui/Text";
import { automationForm } from "../form.styles";
import { focusStyles } from "../../ui/focus.styles";
import { colors, space } from "../../ui/tokens.stylex";
export function LocalUserGroups({
  client,
  active,
  online,
}: {
  client: Stream3Client;
  active: boolean;
  online: boolean;
}) {
  const [list, setList] = useState<LocalUserGroupList | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<LocalUserGroup | null>(null),
    [name, setName] = useState(""),
    [confirm, setConfirm] = useState<LocalUserGroup | null>(null);
  const generation = useRef(0),
    pending = useRef<AbortController | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], online) ||
    !Object.is(previousInputs[3], refresh)
  ) {
    setPreviousInputs([client, active, online, refresh]);
    setBusy(false);
    setList(null);
    setError("");
    setConfirm(null);
  }
  useLayoutEffect(() => {
    const scope = ++generation.current;
    const controller = new AbortController();
    pending.current?.abort();

    if (active && online)
      void client
        .request("/api/user-groups/list", {}, { signal: controller.signal })
        .then(
          (value) => {
            if (scope === generation.current && !controller.signal.aborted)
              setList(value);
          },
          (failure) => {
            if (scope === generation.current && !controller.signal.aborted)
              setError(
                failure instanceof Error
                  ? failure.message
                  : "Groups are unavailable.",
              );
          },
        );
    return () => {
      generation.current = generation.current + 1;
      controller.abort();
      pending.current?.abort();
    };
  }, [client, active, online, refresh]);
  const mutate = async (action: () => Promise<unknown>, after: () => void) => {
    const scope = generation.current;
    setBusy(true);
    setError("");
    try {
      await action();
      if (scope !== generation.current) return;
      after();
      setRefresh((v) => v + 1);
    } catch (failure) {
      if (scope === generation.current)
        setError(
          failure instanceof Error
            ? failure.message
            : "The group could not be changed. Refresh and try again.",
        );
    } finally {
      if (scope === generation.current) setBusy(false);
    }
  };
  const save = () => {
    const controller = new AbortController();
    pending.current = controller;
    void mutate(
      () =>
        client.request(
          "/api/user-groups/save",
          {
            id: crypto.randomUUID(),
            issuedAt: Date.now(),
            save: {
              expected: selected
                ? { groupId: selected.id, revision: selected.revision }
                : null,
              name,
            },
          },
          { signal: controller.signal },
        ),
      () => {
        setName("");
        setSelected(null);
      },
    );
  };
  const nameInput = useRef<HTMLInputElement>(null);
  const finalFocus = useRef<HTMLElement>(null);
  const dirty = name !== (selected?.name ?? "");
  const canRemove = (group: LocalUserGroup) =>
    active && online && !busy && !(dirty && selected?.id === group.id);
  const remove = (group: LocalUserGroup) => {
    if (!canRemove(group) || !list?.records.includes(group)) return;
    const controller = new AbortController();
    pending.current = controller;
    void mutate(
      () =>
        client.request(
          "/api/user-groups/delete",
          {
            id: crypto.randomUUID(),
            issuedAt: Date.now(),
            delete: {
              groupId: group.id,
              expectedRevision: group.revision,
              confirmed: true,
            },
          },
          { signal: controller.signal },
        ),
      () => {
        finalFocus.current = nameInput.current;
        setConfirm(null);
        if (selected?.id === group.id) {
          setSelected(null);
          setName("");
        }
      },
    );
  };
  useLayoutEffect(() => {
    if (selected) {
      nameInput.current?.scrollIntoView({ block: "nearest" });
      nameInput.current?.focus();
    }
  }, [selected]);
  const currentSelection = list?.records.find(
    (group) => group.id === selected?.id,
  );
  const stale =
    !!selected && !!list && currentSelection?.revision !== selected.revision;
  const nameError = localUserGroupNameError(name);
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.editor)}>
        <div {...stylex.props(styles.toolbar)}>
          <Text>Local user groups</Text>
          <Button
            onClick={() => setRefresh((v) => v + 1)}
            disabled={busy || !online}
          >
            Refresh
          </Button>
        </div>
        <Text size="small" tone="muted">
          Groups belong to this installation and can be managed without a
          connected streaming account. Actions use exact, case-sensitive names.
          Renaming does not update saved actions.
        </Text>
        {list && (
          <Text size="small" tone="muted">
            {list.records.length} of {list.limit} groups / {list.memberCount} of{" "}
            {list.memberLimit} memberships
          </Text>
        )}
        {!online && (
          <Text tone="muted">Connect to the local host to manage groups.</Text>
        )}
        {active && online && !list && !error && (
          <Text tone="muted">Loading groups…</Text>
        )}
        {error && !confirm && (
          <Text role="alert" tone="danger">
            {error}
          </Text>
        )}
        {list?.records.length === 0 && (
          <Text tone="muted">
            No user groups yet. Create one before using group actions.
          </Text>
        )}
        {confirm && (
          <ConfirmDialog
            title={`Delete group “${confirm.name}”?`}
            description="This permanently deletes the group and all its memberships. Saved actions that refer to the group will keep its name."
            confirmLabel="Delete group"
            busy={busy}
            disabled={!canRemove(confirm)}
            error={error}
            finalFocus={finalFocus}
            onClose={() => {
              setConfirm(null);
              setError("");
            }}
            onConfirm={() => remove(confirm)}
          />
        )}
        <Field
          label={selected ? "Rename group" : "New group"}
          layout="row"
          xstyle={automationForm.field}
        >
          <Input
            ref={nameInput}
            value={name}
            maxLength={100}
            disabled={busy || !online}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        {name !== "" && nameError && (
          <Text tone="warning" size="small">
            {nameError}
          </Text>
        )}
        {stale && (
          <Text tone="warning" size="small">
            {currentSelection
              ? "This group changed. Keep your entered name and use the current revision to retry."
              : "This group was deleted. Your entered name is retained; cancel the rename to create another group."}
          </Text>
        )}
        {stale && currentSelection && (
          <Button disabled={busy} onClick={() => setSelected(currentSelection)}>
            Use current revision
          </Button>
        )}
        <div {...stylex.props(styles.toolbar)}>
          <Button
            disabled={
              busy ||
              !list ||
              !!nameError ||
              name.trim() === selected?.name ||
              stale ||
              (!selected && list.records.length >= list.limit)
            }
            onClick={save}
          >
            {busy ? "Saving…" : selected ? "Save name" : "Create group"}
          </Button>
          {(selected || dirty) && (
            <Button
              disabled={busy}
              onClick={() => {
                setSelected(null);
                setName("");
              }}
            >
              {selected ? "Cancel rename" : "Cancel"}
            </Button>
          )}
        </div>
      </div>
      {!!list?.records.length && (
        <section
          aria-label="Local user groups"
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A draft can disable row actions. Keep the list keyboard-scrollable.
          tabIndex={0}
          {...stylex.props(styles.scroll, focusStyles.visible)}
        >
          <ul {...stylex.props(styles.list)}>
            {list.records.map((group) => (
              <li key={group.id} {...stylex.props(styles.row)}>
                <div {...stylex.props(styles.identity)}>
                  <Text title={group.name}>{group.name}</Text>
                  <Text size="small" tone="muted">
                    {group.memberCount} members
                  </Text>
                </div>
                <Button
                  disabled={busy || dirty || selected?.id === group.id}
                  onClick={() => {
                    setSelected(group);
                    setName(group.name);
                    setConfirm(null);
                  }}
                >
                  Rename
                </Button>
                <Button
                  disabled={!canRemove(group)}
                  onClick={(event) => {
                    finalFocus.current = event.currentTarget;
                    setError("");
                    setConfirm(group);
                  }}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
const styles = stylex.create({
  root: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  editor: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    minHeight: 0,
    overflowY: "auto",
    minWidth: 0,
  },
  scroll: { flex: "1 0 72px", minHeight: 0, overflowY: "auto" },
  list: { marginBlock: 0, marginInline: 0, paddingInline: 0 },
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    flexWrap: "wrap",
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    paddingBlock: space.xs,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  identity: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
});
