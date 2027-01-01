import { boundInput } from "./BoundInput";
import {
  isAutomationMarkerType,
  type StepBinding,
  type CoreControlOperation,
  type AutomationSaved,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { automationForm } from "../form.styles";
function targets(
  operation: CoreControlOperation,
  item: AutomationSaved | undefined,
) {
  return (item?.definition.triggers ?? []).flatMap((t, index) => {
    if (!t.triggerId) return [];
    if (
      operation.type.startsWith("command-") &&
      (t.type !== "chat" || (t.mode ?? "command") !== "command")
    )
      return [];
    if (
      operation.type.startsWith("timer-") &&
      t.type !== "timer" &&
      (t.type !== "cron" || operation.type === "timer-interval")
    )
      return [];
    const name =
      t.type === "chat"
        ? [
            t.provider,
            ...(t.commandBindings ?? t.commands).filter(Boolean),
          ].join(" ")
        : t.type === "timer"
          ? "Timer · " + t.seconds + "s"
          : t.type === "cron"
            ? t.expression + " · " + t.timezone
            : t.type === "event"
              ? t.source + " · " + t.event
              : t.type;
    return [{ value: t.triggerId, label: index + 1 + " · " + name }];
  });
}
export function CoreControlEditor({
  bindings,
  operation,
  definitions,
  change,
}: {
  bindings?: readonly StepBinding[];
  operation: CoreControlOperation;
  definitions: readonly AutomationSaved[];
  change: (operation: CoreControlOperation) => void;
}) {
  const selected =
    "actionId" in operation
      ? definitions.find((item) => item.definition.id === operation.actionId)
      : undefined;
  const options = targets(operation, selected);
  const steps = (item: AutomationSaved | undefined) =>
    (item?.definition.steps ?? []).flatMap((step, index) =>
      step.stepId &&
      (operation.type !== "step-state" || !isAutomationMarkerType(step.type)) &&
      (operation.type !== "step-weight" || step.type === "choice")
        ? [
            {
              value: step.stepId,
              label:
                index +
                1 +
                " · " +
                step.type +
                ("output" in step && step.output ? " · " + step.output : ""),
            },
          ]
        : [],
    );
  const stepOptions = steps(selected);
  return (
    <>
      {"queue" in operation && (
        <Field label="Queue" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.queue}
            onChange={(event) =>
              change({ ...operation, queue: event.target.value })
            }
          />
        </Field>
      )}
      {operation.type === "queue-force-item" && (
        <Field
          label="Item ID"
          layout="row"
          xstyle={automationForm.field}
          description="Use the itemId from List pending queue items. A stale selection stops the run."
        >
          <Input
            value={operation.itemId}
            onChange={(event) =>
              change({ ...operation, itemId: event.target.value })
            }
          />
        </Field>
      )}
      {"actionId" in operation &&
        (boundInput(bindings, "actionId", "Action") ?? (
          <Field label="Action" layout="row" xstyle={automationForm.field}>
            <Select
              aria-label="Action"
              filterLabel="Filter actions"
              value={operation.actionId}
              options={[
                { value: "", label: "Choose an action" },
                ...(operation.actionId &&
                !definitions.some(
                  ({ definition }) => definition.id === operation.actionId,
                )
                  ? [
                      {
                        value: operation.actionId,
                        label: `Unavailable action (${operation.actionId})`,
                      },
                    ]
                  : []),
                ...definitions.map(({ definition }) => ({
                  value: definition.id,
                  label: definition.name,
                })),
              ]}
              onValueChange={(actionId) => {
                const next = definitions.find(
                  (item) => item.definition.id === actionId,
                );
                const expectedRevision =
                  next?.controlRevision ?? next?.revision ?? 1;
                if ("stepId" in operation) {
                  const available = steps(next);
                  const stepId =
                    available.length === 1 ? available[0].value : "";
                  return change(
                    "expectedRevision" in operation
                      ? { ...operation, actionId, stepId, expectedRevision }
                      : { ...operation, actionId, stepId },
                  );
                }
                if (!("triggerId" in operation))
                  return change(
                    operation.type === "action-state"
                      ? { ...operation, actionId, expectedRevision }
                      : { ...operation, actionId },
                  );
                const choices = targets(operation, next);
                const triggerId = choices.length === 1 ? choices[0].value : "";
                change(
                  "expectedRevision" in operation
                    ? {
                        ...operation,
                        actionId,
                        triggerId,
                        expectedRevision:
                          next?.controlRevision ?? next?.revision ?? 1,
                      }
                    : { ...operation, actionId, triggerId },
                );
              }}
            />
          </Field>
        ))}
      {"group" in operation && (
        <Field
          label={
            operation.type === "group-clear" ? "User group" : "Action group"
          }
          layout="row"
          xstyle={automationForm.field}
        >
          <Input
            value={operation.group}
            onChange={(event) =>
              change({ ...operation, group: event.target.value })
            }
          />
        </Field>
      )}
      {"offset" in operation && (
        <>
          <NumberField
            label="Offset"
            value={operation.offset}
            min={0}
            max={10000}
            step={1}
            unit=""
            change={(offset) => change({ ...operation, offset })}
          />
          <NumberField
            label="Page size"
            value={operation.limit}
            min={1}
            max={25}
            step={1}
            unit=""
            change={(limit) => change({ ...operation, limit })}
          />
        </>
      )}
      {"expectedSelection" in operation &&
        (boundInput(bindings, "expectedSelection", "Reviewed selection") ?? (
          <Field
            label="Reviewed selection"
            layout="row"
            xstyle={automationForm.field}
            description="Bind selection from the preceding group read in Use earlier results."
          >
            <Input
              value={
                operation.expectedSelection === "0".repeat(64)
                  ? ""
                  : operation.expectedSelection
              }
              onChange={(event) =>
                change({ ...operation, expectedSelection: event.target.value })
              }
            />
          </Field>
        ))}
      {"stepId" in operation &&
        (boundInput(bindings, "stepId", "Step") ?? (
          <Field
            label="Step"
            layout="row"
            xstyle={automationForm.field}
            description="This selection follows the step when it moves."
          >
            <Select
              aria-label="Step"
              value={operation.stepId}
              disabled={!selected}
              options={[
                {
                  value: "",
                  label:
                    operation.type === "step-weight"
                      ? "Choose a branch"
                      : "Choose a step",
                },
                ...(operation.stepId &&
                !stepOptions.some((o) => o.value === operation.stepId)
                  ? [
                      {
                        value: operation.stepId,
                        label: "Unavailable step (" + operation.stepId + ")",
                      },
                    ]
                  : []),
                ...stepOptions,
              ]}
              onValueChange={(stepId) =>
                change(
                  "expectedRevision" in operation
                    ? {
                        ...operation,
                        stepId,
                        expectedRevision:
                          selected?.controlRevision ?? selected?.revision ?? 1,
                      }
                    : { ...operation, stepId },
                )
              }
            />
          </Field>
        ))}
      {"triggerId" in operation &&
        (boundInput(bindings, "triggerId", "Trigger") ?? (
          <Field
            label="Trigger"
            layout="row"
            xstyle={automationForm.field}
            description="The selection follows this trigger when it moves."
          >
            <Select
              aria-label="Trigger"
              value={operation.triggerId}
              disabled={!selected}
              options={[
                { value: "", label: "Choose a trigger" },
                ...(operation.triggerId &&
                !options.some((o) => o.value === operation.triggerId)
                  ? [
                      {
                        value: operation.triggerId,
                        label:
                          "Unavailable trigger (" + operation.triggerId + ")",
                      },
                    ]
                  : []),
                ...options,
              ]}
              onValueChange={(triggerId) =>
                change(
                  "expectedRevision" in operation
                    ? {
                        ...operation,
                        triggerId,
                        expectedRevision:
                          selected?.controlRevision ?? selected?.revision ?? 1,
                      }
                    : { ...operation, triggerId },
                )
              }
            />
          </Field>
        ))}
      {"expectedRevision" in operation &&
        (boundInput(bindings, "expectedRevision", "Expected revision") ?? (
          <NumberField
            label="Expected revision"
            title="Choose Use earlier results to read a fresh revision before each edit."
            min={1}
            max={Number.MAX_SAFE_INTEGER}
            step={1}
            unit=""
            value={operation.expectedRevision}
            change={(expectedRevision) =>
              change({ ...operation, expectedRevision })
            }
          />
        ))}
      {operation.type === "timer-interval" && (
        <>
          {boundInput(bindings, "seconds", "Interval") ?? (
            <NumberField
              label="Interval"
              title="Restart this timer with a fixed interval"
              min={10}
              max={86400}
              step={1}
              unit="s"
              value={operation.seconds}
              change={(seconds) => change({ ...operation, seconds })}
            />
          )}
        </>
      )}
      {"target" in operation && (
        <CommandTarget
          operation={operation}
          change={change}
          bindings={bindings}
        />
      )}
      {operation.type === "command-duration" && (
        <>
          <Field
            label="Cooldown"
            layout="row"
            xstyle={automationForm.field}
            description="Only this command changes. Zero disables the cooldown and clears its clocks."
          >
            <Select
              value={operation.scope}
              options={[
                { value: "global", label: "Global" },
                { value: "users", label: "Per viewer" },
              ]}
              onValueChange={(scope) =>
                change({
                  ...operation,
                  scope: scope === "global" ? "global" : "users",
                })
              }
            />
          </Field>
          <NumberField
            label="Duration"
            min={0}
            max={86400}
            step={1}
            unit="s"
            value={operation.seconds}
            change={(seconds) => change({ ...operation, seconds })}
          />
        </>
      )}
      {operation.type === "command-cooldown" && (
        <>
          <Field
            label="Adjustment"
            layout="row"
            xstyle={automationForm.field}
            description="Affects active clocks for this command."
          >
            <Select
              value={operation.adjustment.type}
              options={[
                { value: "add", label: "Add time" },
                { value: "reset", label: "Restart duration" },
                { value: "remove", label: "Remove cooldown" },
              ]}
              onValueChange={(kind) =>
                change({
                  ...operation,
                  adjustment:
                    kind === "add"
                      ? { type: "add", seconds: 5 }
                      : { type: kind === "reset" ? "reset" : "remove" },
                })
              }
            />
          </Field>
          {operation.adjustment.type === "add" &&
            (boundInput(bindings, "adjustment.seconds", "Add time") ?? (
              <NumberField
                label="Add time"
                min={1}
                max={86400}
                step={1}
                unit="s"
                value={operation.adjustment.seconds}
                change={(seconds) =>
                  change({ ...operation, adjustment: { type: "add", seconds } })
                }
              />
            ))}
        </>
      )}
      {"weight" in operation &&
        (boundInput(bindings, "weight", "Weight") ?? (
          <NumberField
            xstyle={automationForm.number}
            label="Weight"
            value={operation.weight}
            min={1}
            max={1000}
            step={1}
            unit=""
            change={(weight) => change({ ...operation, weight })}
          />
        ))}
      {"state" in operation && (
        <Field label="State" layout="row" xstyle={automationForm.field}>
          <Select
            value={operation.state}
            options={[
              { value: "enabled", label: "Enabled" },
              { value: "disabled", label: "Disabled" },
              { value: "toggle", label: "Toggle" },
            ]}
            onValueChange={(state) =>
              change({
                ...operation,
                state: state as "enabled" | "disabled" | "toggle",
              })
            }
          />
        </Field>
      )}
      {operation.type === "queue-force" && (
        <Field label="Selection" layout="row" xstyle={automationForm.field}>
          <Select
            value={operation.selection}
            options={[
              { value: "next", label: "Next" },
              { value: "random", label: "Random" },
            ]}
            onValueChange={(selection) =>
              change({
                ...operation,
                selection: selection as "next" | "random",
              })
            }
          />
        </Field>
      )}
    </>
  );
}

type TargetOperation = Extract<CoreControlOperation, { target: unknown }>;
type Viewer = Extract<TargetOperation["target"], { type: "user" }>;
function CommandTarget({
  bindings,
  operation,
  change,
}: {
  operation: TargetOperation;
  bindings?: readonly StepBinding[];
  change: (next: CoreControlOperation) => void;
}) {
  const target = operation.target;
  const changeViewer = (viewer: Viewer) =>
    change({ ...operation, target: viewer });
  return (
    <>
      {operation.type !== "viewer-counters-reset" && (
        <Field label="Target" layout="row" xstyle={automationForm.field}>
          <Select
            value={target.type}
            options={[
              { value: "global", label: "Global" },
              { value: "user", label: "One viewer" },
              ...(operation.type === "command-counter"
                ? []
                : [{ value: "users", label: "All viewers" }]),
            ]}
            onValueChange={(type) => {
              if (type === "user")
                changeViewer({ type, provider: "twitch", userId: "" });
              else if (type === "global")
                change({ ...operation, target: { type } });
              else if (operation.type !== "command-counter")
                change({ ...operation, target: { type: "users" } });
            }}
          />
        </Field>
      )}
      {target.type === "user" && (
        <>
          <Field label="Platform" layout="row" xstyle={automationForm.field}>
            <Select
              value={target.provider}
              options={[
                { value: "twitch", label: "Twitch" },
                { value: "kick", label: "Kick" },
                { value: "youtube", label: "YouTube" },
              ]}
              onValueChange={(provider) => {
                if (
                  provider === "twitch" ||
                  provider === "kick" ||
                  provider === "youtube"
                )
                  changeViewer({ ...target, provider });
              }}
            />
          </Field>
          {boundInput(bindings, "target.userId", "Viewer ID") ?? (
            <Field
              label="Viewer ID"
              layout="row"
              xstyle={automationForm.field}
              description={
                operation.type === "viewer-counters-reset"
                  ? "Resets this viewer’s counts across all commands."
                  : undefined
              }
            >
              <Input
                value={target.userId}
                onChange={(event) =>
                  changeViewer({ ...target, userId: event.target.value })
                }
              />
            </Field>
          )}
        </>
      )}
    </>
  );
}
