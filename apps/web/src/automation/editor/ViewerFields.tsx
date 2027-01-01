import { boundInput } from "./BoundInput";
import type { StepBinding } from "@stream3/contracts";
import {
  viewerPopulation,
  viewerPopulations,
  type DataCommand,
  type ViewerDelete,
  type ViewerQuery,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { CheckboxField } from "../../ui/Checkbox";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { RuntimeValueEditor } from "./RuntimeValueEditor";

type Batch = DataCommand<"viewer-batch">;
type Selection = Batch | ViewerQuery | ViewerDelete;
const labels: Record<Selection["population"], string> = {
  observed: "Observed on this account",
  "all-saved": "All saved on this platform",
  "all-temporary": "All temporary on this platform",
  "roster-saved": "Account roster · saved",
  "roster-temporary": "Account roster · temporary",
  "selected-saved": "Selected IDs · saved",
  "selected-temporary": "Selected IDs · temporary",
};
export function ViewerFields({
  bindings,
  op,
  change,
}: {
  bindings?: readonly StepBinding[];
  op: Selection;
  change: (next: Selection) => void;
}) {
  if (op.type === "viewer-batch" && op.mode === "erase-viewer")
    return (
      <>
        <Field label="Storage" layout="row">
          <Select
            value={op.population}
            options={[
              { value: "selected-saved", label: "Saved" },
              { value: "selected-temporary", label: "Temporary" },
            ]}
            onValueChange={(value) =>
              change({
                ...op,
                population:
                  value === "selected-saved"
                    ? "selected-saved"
                    : "selected-temporary",
              })
            }
          />
        </Field>
        {boundInput(bindings, "userIds", "Viewer ID") ?? (
          <Field label="Viewer ID" layout="row">
            <Input
              value={op.userIds[0]}
              maxLength={200}
              onChange={(event) =>
                change({ ...op, userIds: [event.target.value] })
              }
            />
          </Field>
        )}
        <Text size="small" tone="muted">
          This removes every key for this viewer in the selected storage.
        </Text>
      </>
    );
  const update = (
    population: Selection["population"],
    userIds?: readonly string[],
  ) => {
    const next = { population, userIds };
    if (op.type === "viewer-query")
      change({
        ...op,
        ...next,
        cursor: "",
        includeAliases: viewerPopulation(population).roster
          ? op.includeAliases
          : undefined,
        order:
          viewerPopulation(population).temporary && op.order === "changes"
            ? "id"
            : op.order,
      });
    else if (op.type === "viewer-delete")
      change({ ...op, ...next, preview: "" });
    else change({ ...op, ...next });
  };
  const { selected, includeMissing } = viewerPopulation(op.population);
  return (
    <>
      <Field label="Viewers" layout="row">
        <Select
          value={op.population}
          options={viewerPopulations.map((value) => ({
            value,
            label: labels[value],
          }))}
          onValueChange={(value) => {
            const population = viewerPopulations.find((p) => p === value);
            if (population)
              update(
                population,
                viewerPopulation(population).selected
                  ? (op.userIds ?? [""])
                  : undefined,
              );
          }}
        />
      </Field>
      {selected &&
        (boundInput(bindings, "userIds", "Viewer IDs, comma separated") ?? (
          <Field label="Viewer IDs, comma separated" layout="row">
            <Input
              value={op.userIds?.join(",") ?? ""}
              maxLength={20099}
              onChange={(event) =>
                update(
                  op.population,
                  event.target.value.split(",").map((id) => id.trim()),
                )
              }
            />
          </Field>
        ))}
      {includeMissing && (
        <Text size="small" tone="muted">
          Includes viewers without this key. Ranking only includes numbers.
        </Text>
      )}
    </>
  );
}
const commands: Record<Batch["command"], string> = {
  start: "Preview selection",
  run: "Run in Live",
  commit: "Commit preview in Live",
  status: "Inspect progress",
  cancel: "Cancel",
  advance: "Advance one page",
  resume: "Resume manually",
  discard: "Discard checkpoint",
};
const modes: Record<Batch["mode"], string> = {
  increment: "Increment or decrement",
  set: "Set value",
  clear: "Remove one key",
  "erase-viewer": "Erase one viewer’s keys",
};
export function ViewerBatchFields({
  bindings,
  op,
  change,
}: {
  bindings?: readonly StepBinding[];
  op: Batch;
  change: (next: Batch) => void;
}) {
  function modeChange(mode: string) {
    const base = {
      type: op.type,
      collection: op.collection,
      jobId: op.jobId,
      platform: op.platform,
      accountId: op.accountId,
      population: op.population,
      command: "start" as const,
      expectedRevision: 0,
      userIds: op.userIds,
      key: op.mode === "erase-viewer" ? "" : op.key,
    };
    switch (mode) {
      case "increment":
        change({ ...base, mode, amount: 1, createMissing: false });
        break;
      case "set":
        change({ ...base, mode, value: 0 });
        break;
      case "clear":
        change({ ...base, mode });
        break;
      case "erase-viewer":
        change({
          ...base,
          mode,
          population: viewerPopulation(op.population).temporary
            ? "selected-temporary"
            : "selected-saved",
          key: "*",
          userIds: [op.userIds?.length === 1 ? op.userIds[0] : ""],
        });
        break;
    }
  }
  return (
    <>
      <Field label="Command" layout="row">
        <Select
          value={op.command}
          options={Object.entries(commands).map(([value, label]) => ({
            value,
            label,
          }))}
          onValueChange={(value) => {
            const command = (Object.keys(commands) as Batch["command"][]).find(
              (name) => value === name,
            );
            if (!command) return;
            change({
              ...op,
              command,
              afterConflict: undefined,
              expectedRevision:
                command === "run" || command === "start" || command === "status"
                  ? 0
                  : op.expectedRevision || 1,
            });
          }}
        />
      </Field>
      <Field label="Change" layout="row">
        <Select
          value={op.mode}
          options={Object.entries(modes).map(([value, label]) => ({
            value,
            label,
          }))}
          onValueChange={modeChange}
        />
      </Field>
      <ViewerFields
        bindings={bindings}
        op={op}
        change={(next) => {
          if (next.type === "viewer-batch") change(next);
        }}
      />
      {op.mode !== "erase-viewer" && (
        <Field label="Exact key" layout="row">
          <Input
            value={op.key}
            maxLength={100}
            onChange={(event) => change({ ...op, key: event.target.value })}
          />
        </Field>
      )}
      {op.mode === "increment" && (
        <>
          {boundInput(bindings, "amount", "Amount") ?? (
            <NumberField
              unit=""
              label="Amount"
              value={op.amount}
              min={Number.MIN_SAFE_INTEGER}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              change={(amount) => change({ ...op, amount })}
            />
          )}
          <CheckboxField
            label="Start missing values at zero"
            checked={op.createMissing}
            onCheckedChange={(createMissing) =>
              change({ ...op, createMissing })
            }
          />
          <Text size="small" tone="muted">
            Use a negative amount to subtract. Existing non-numeric values are
            reported as conflicts.
          </Text>
        </>
      )}
      {op.mode === "set" && (
        <Field label="Value">
          <RuntimeValueEditor
            value={op.value}
            change={(value) => change({ ...op, value })}
          />
        </Field>
      )}
      {(op.command === "commit" || op.command === "run") &&
        viewerPopulation(op.population).temporary && (
          <Text size="small" tone="muted">
            Temporary jobs expire when Live restarts.
          </Text>
        )}
      {op.command === "commit" && (
        <Text size="small" tone="muted">
          Live advances the reviewed selection in the background. Concurrent
          edits become conflicts.
        </Text>
      )}
      {op.command === "start" ? (
        <Text size="small" tone="muted">
          Preview freezes the selection without writing values. Review the total
          and capacity, then commit this revision in Live.
        </Text>
      ) : op.command === "run" ? (
        <Text size="small" tone="muted">
          Live processes all pages in the background. Use the same batch ID and
          settings to inspect progress or cancel.
        </Text>
      ) : op.command === "status" ? (
        <>
          <CheckboxField
            label="List all conflicts"
            checked={op.afterConflict !== undefined}
            onCheckedChange={(checked) =>
              change({ ...op, afterConflict: checked ? "" : undefined })
            }
          />
          {op.afterConflict !== undefined && (
            <Field label="After conflict" layout="row">
              <Input
                maxLength={200}
                value={op.afterConflict}
                onChange={(e) =>
                  change({ ...op, afterConflict: e.target.value })
                }
              />
            </Field>
          )}
        </>
      ) : (
        (boundInput(bindings, "expectedRevision", "Expected revision") ?? (
          <NumberField
            unit=""
            label="Expected revision"
            value={op.expectedRevision}
            min={1}
            max={Number.MAX_SAFE_INTEGER}
            step={1}
            change={(expectedRevision) => change({ ...op, expectedRevision })}
          />
        ))
      )}
    </>
  );
}
