import { useObsOperation } from "./useObsOperation";
import { useObsRefreshReader } from "./ObsRefresh";
import { Section } from "../ui/Section";
import * as stylex from "@stylexjs/stylex";
import { styles } from "./production.stylex";
import { Button } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { Fieldset } from "../ui/Fieldset";
import { Select } from "../ui/Select";
import { CheckboxField } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import { useEffect, useEffectEvent, useReducer, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { FilterCommand } from "@stream3/contracts";
import { ObsSourceEditorSurface } from "../editor/ObsSourceEditorSurface";
import { ObsSourceFields } from "../editor/ObsSourceFields";
import { emptyFilterEditor, filterEditorTransition } from "./filter-state";
type Props = {
  presentation?: "inline" | "dialog" | "embedded";
  disabled?: boolean;
  client: Stream3Client;
  source: { inputUuid: string; inputName: string };
  onClose: () => void;
};

export function SourceFiltersEditor(props: Props) {
  return <SourceFiltersSession key={props.source.inputUuid} {...props} />;
}

function SourceFiltersSession({
  client,
  source,
  onClose,
  presentation = "dialog",
  disabled = false,
}: Props) {
  const [
    {
      data,
      drafts,
      expanded,
      creation: { kind, name },
    },
    dispatch,
  ] = useReducer(filterEditorTransition, emptyFilterEditor);
  const [error, setError] = useState("");
  const scope = useObsOperation(client, setError);
  const { operation, refreshing } = scope;
  const busy = operation !== "idle" || refreshing;
  const unsaved = Object.values(drafts).some(
    (draft) => Object.keys(draft).length > 0,
  );
  async function read(signal: AbortSignal) {
    const data = await client.request(
      "/api/obs/source-filters",
      { inputUuid: source.inputUuid },
      { signal },
    );
    signal.throwIfAborted();
    dispatch({ type: "received", data });
    if (!unsaved) setError("");
  }
  function run(command: FilterCommand) {
    if (disabled) return Promise.resolve();
    return scope.run(
      command.action === "update" ? "settings" : "command",
      async (signal) => {
        setError("");
        await client.request("/api/obs/filter-command", command, { signal });
        signal.throwIfAborted();
        dispatch({ type: "acknowledged", command });
      },
      read,
    );
  }
  const saveNext = useEffectEvent(() => {
    const next = Object.entries(drafts).find(
      ([, settings]) => Object.keys(settings).length > 0,
    );
    if (next)
      void run({
        action: "update",
        inputUuid: source.inputUuid,
        name: next[0],
        settings: next[1],
      });
  });
  useEffect(() => {
    if (!unsaved || busy || disabled || error) return;
    const timer = setTimeout(saveNext, 200);
    return () => clearTimeout(timer);
  }, [drafts, unsaved, busy, disabled, error]);
  const refreshSource = useEffectEvent(() => scope.read(read));
  useEffect(() => {
    void refreshSource().catch(() => {});
  }, [client, source.inputUuid]);
  useObsRefreshReader((signal) => scope.read(read, signal));

  return (
    <ObsSourceEditorSurface
      presentation={presentation}
      dirty={
        !!(name || kind) ||
        Object.values(drafts).some((draft) => Object.keys(draft).length > 0)
      }
      title={`Filters · ${source.inputName}`}
      onClose={onClose}
      busy={busy || (unsaved && !error && !disabled)}
    >
      <Fieldset
        compact
        disabled={operation === "command" || refreshing || disabled || !data}
      >
        <div {...stylex.props(styles.filterStack)}>
          {data?.filters.map((filter, index) => (
            <div key={filter.name} {...stylex.props(styles.filterCard)}>
              <CheckboxField
                disabled={busy || unsaved}
                label={filter.name}
                checked={filter.enabled}
                onCheckedChange={(enabled) =>
                  void run({
                    action: "enabled",
                    inputUuid: source.inputUuid,
                    name: filter.name,
                    enabled,
                  })
                }
              />
              <Section
                animated
                title="Filter settings"
                hint={
                  Object.keys(drafts[filter.name] ?? {}).length
                    ? error
                      ? "Not saved"
                      : "Saving…"
                    : filter.kind.replace(/_filter.*$/, "").replaceAll("_", " ")
                }
                expanded={expanded === filter.name}
                onExpandedChange={(open) =>
                  dispatch({
                    type: "expanded",
                    name: open ? filter.name : null,
                  })
                }
              >
                {filter.configurable ? (
                  <ObsSourceFields
                    configuration={filter}
                    settings={drafts[filter.name] ?? {}}
                    update={(key, value) =>
                      dispatch({
                        type: "edited",
                        name: filter.name,
                        key,
                        value,
                      })
                    }
                  />
                ) : (
                  <Text as="p" tone="muted" size="small">
                    This filter has no editable settings. You can reorder or
                    disable it.
                  </Text>
                )}
                <div {...stylex.props(styles.row)}>
                  <Button
                    size="small"
                    disabled={busy || unsaved || index === 0}
                    onClick={() =>
                      void run({
                        action: "move",
                        inputUuid: source.inputUuid,
                        name: filter.name,
                        index: index - 1,
                      })
                    }
                  >
                    Up
                  </Button>
                  <Button
                    size="small"
                    disabled={
                      busy || unsaved || index === data.filters.length - 1
                    }
                    onClick={() =>
                      void run({
                        action: "move",
                        inputUuid: source.inputUuid,
                        name: filter.name,
                        index: index + 1,
                      })
                    }
                  >
                    Down
                  </Button>
                  <Button
                    size="small"
                    variant="danger"
                    disabled={busy || unsaved}
                    onClick={() =>
                      void run({
                        action: "remove",
                        inputUuid: source.inputUuid,
                        name: filter.name,
                      })
                    }
                  >
                    Remove
                  </Button>
                </div>
              </Section>
            </div>
          ))}
          {data?.filters.length === 0 && (
            <Text as="p" tone="muted">
              No filters on this source.
            </Text>
          )}
          <Field layout="row" label="Add filter">
            <Select
              value={kind}
              onValueChange={(kind) =>
                dispatch({ type: "creationEdited", patch: { kind } })
              }
              options={[
                { value: "", label: "Choose filter…" },
                ...(data?.available ?? []).map((f) => ({
                  value: f.kind,
                  label: f.label,
                })),
              ]}
            />
          </Field>
          <Field layout="row" label="Filter name">
            <Input
              value={name}
              maxLength={200}
              onChange={(e) =>
                dispatch({
                  type: "creationEdited",
                  patch: { name: e.target.value },
                })
              }
            />
          </Field>
          <Button
            size="small"
            disabled={busy || unsaved || !kind || !name.trim()}
            onClick={() =>
              void run({
                action: "create",
                inputUuid: source.inputUuid,
                kind,
                name: name.trim(),
              })
            }
          >
            Add filter
          </Button>
        </div>
      </Fieldset>
      {(unsaved || operation === "settings") && (
        <Text as="output" paragraph size="small" tone="muted">
          {error ? "Changes not saved." : "Saving…"}
        </Text>
      )}
      {error && unsaved && (
        <Button
          size="small"
          disabled={busy || disabled}
          onClick={() => setError("")}
        >
          Retry changes
        </Button>
      )}
      {!data && !error && <Text as="p">Loading filters…</Text>}
      {error && (
        <p role="alert" {...stylex.props(styles.error)}>
          {error}
        </p>
      )}
    </ObsSourceEditorSurface>
  );
}
