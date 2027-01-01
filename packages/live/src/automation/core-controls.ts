import { createHash } from "node:crypto";
import { publishedTriggerId, timerClockId } from "./trigger-identity.ts";
import {
  resetViewerCounters,
  commandControl,
  commandById,
  cooldownScope,
  clearCooldowns,
} from "./command-controls.ts";
import { queueControls } from "./queue-controls.ts";
import { automationRunStore } from "./run-store.ts";
import { chatPermissionFailure } from "./chat-permissions.ts";
import { makeUserGroups } from "../user-groups.ts";
import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import type { EventResources } from "../event-resources.ts";
import type {
  AutomationRuntimeFields,
  CoreControlOperation,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  automationDefinitions,
  type automationEventIntents,
} from "../event-schema.ts";
import { publishCatalogChanges } from "../developer/catalog.ts";
import { automationClocks, automationRuns } from "./schema.ts";
import {
  coreControlOverrides,
  type CoreRuntimeOverride,
} from "./core-control-schema.ts";
import {
  applyCoreRuntimeOverride,
  unreviewedCommandPair,
} from "./core-control-projection.ts";
import { automationPlanEntries } from "./plan.ts";

const fields = (value: AutomationRuntimeFields) => value;
const transition = (
  before: boolean,
  state: "enabled" | "disabled" | "toggle",
) => (state === "toggle" ? !before : state === "enabled");
const error = (message: string) => new RequestError(message, 422);
export function automationCoreControls(
  orm: EventResources["orm"],
  wake: () => void,
  admitIntent?: (
    intent: typeof automationEventIntents.$inferSelect,
  ) => Workflow<string | null>,
  runs = automationRunStore({ orm }),
) {
  const queues = queueControls(orm, runs, admitIntent);
  const execute = (
    operation: CoreControlOperation | (() => Workflow<CoreControlOperation>),
    currentRunId: string,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      orm.transaction(() =>
        Effect.gen(function* () {
          yield* orm.$client.afterCommit(Effect.sync(wake));
          const op =
            typeof operation === "function" ? yield* operation() : operation;
          if (op.type === "group-clear") {
            const current = yield* orm
              .select({ json: automationRuns.json })
              .from(automationRuns)
              .where(eq(automationRuns.id, currentRunId))
              .get();
            const chain = current
              ? [
                  ...new Set([
                    ...(current.json.input.valueTriggerChain ?? []),
                    ...(current.json.ancestry ?? []),
                    current.json.automationId,
                  ]),
                ]
              : [];
            if (chain.length >= 64)
              throw error("Group event chain limit reached");
            return yield* makeUserGroups(orm).clear(
              op.group,
              () => true,
              chain,
            );
          }
          if ("queue" in op) return yield* queues.execute(op);
          if (op.type === "viewer-counters-reset")
            return yield* resetViewerCounters(orm, op);
          // Queries and counter/deadline changes need just one action.
          // Structural edits validate the resulting catalog as a whole.
          const id =
            op.type === "command-counter" ||
            op.type === "command-counter-reset" ||
            op.type === "command-cooldown" ||
            op.type === "command-get" ||
            op.type === "timer-get" ||
            op.type === "step-get" ||
            op.type === "action-get"
              ? op.actionId
              : undefined;
          const rows = yield* orm
            .select()
            .from(automationDefinitions)
            .where(
              id === undefined ? undefined : eq(automationDefinitions.id, id),
            );
          const overrides = yield* orm
            .select()
            .from(coreControlOverrides)
            .where(
              id === undefined
                ? undefined
                : eq(coreControlOverrides.actionId, id),
            );
          const byId = new Map(overrides.map((row) => [row.actionId, row]));
          const applicable = (
            row: typeof automationDefinitions.$inferSelect,
          ) => {
            const item = byId.get(row.id);
            return item?.revision === row.json.revision ? item : undefined;
          };
          const revisionOf = (row: typeof automationDefinitions.$inferSelect) =>
            applicable(row)?.json.version ?? row.json.revision;
          const effective = rows.map(
            (row: typeof automationDefinitions.$inferSelect) => ({
              ...row,
              json: applyCoreRuntimeOverride(row.json, applicable(row)),
            }),
          );
          const targets = effective.filter(
            (row: typeof automationDefinitions.$inferSelect) =>
              "actionId" in op
                ? row.id === op.actionId
                : "group" in op &&
                  (!op.group || row.json.definition.group === op.group),
          );
          const selection = (nextVersion?: number) => {
            const members = targets
              .map((row) => [row.id, nextVersion ?? revisionOf(row)] as const)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
            const family = op.type.startsWith("command-")
              ? "commands"
              : "actions";
            return createHash("sha256")
              .update(
                JSON.stringify([
                  family,
                  "group" in op ? op.group : null,
                  members,
                ]),
              )
              .digest("hex");
          };
          if (
            (op.type === "command-group-state" || op.type === "group-state") &&
            op.expectedSelection !== selection()
          )
            throw new RequestError(
              "Action group changed. Read the current membership and review the edit again.",
              409,
            );
          if (!targets.length && op.type !== "commands-get")
            throw error("No published actions match this selection");
          const triggerById = (id: string) =>
            targets[0].json.definition.triggers.find((t) => t.triggerId === id);
          const selectedStep =
            "stepId" in op
              ? targets[0].json.definition.steps.find(
                  (s) => s.stepId === op.stepId,
                )
              : undefined;
          if (
            "expectedRevision" in op &&
            revisionOf(targets[0]) !== op.expectedRevision
          )
            throw new RequestError(
              (op.type.startsWith("timer-")
                ? "Timer"
                : "stepId" in op
                  ? "Step"
                  : op.type === "action-state"
                    ? "Action"
                    : "Trigger") +
                " changed. Read the current state and review the edit again.",
              409,
            );
          if (
            op.type === "command-counter" ||
            op.type === "command-counter-reset" ||
            op.type === "command-cooldown"
          )
            return yield* commandControl(
              orm,
              targets[0].json.definition,
              op,
              revisionOf(targets[0]),
            );
          if (op.type === "step-get") {
            if (!selectedStep)
              throw error("Step ID is unavailable on the selected action");
            return fields({
              stepId: op.stepId,
              kind: selectedStep.type,
              revision: revisionOf(targets[0]),
              enabled: selectedStep.enabled !== false,
              weight:
                selectedStep.type === "choice" ? selectedStep.weight : null,
            });
          }
          if (op.type === "timer-get") {
            const target = targets[0];
            const trigger = triggerById(op.triggerId);
            if (trigger?.type !== "timer" && trigger?.type !== "cron")
              throw error("Select a timer or cron trigger");
            const last =
              trigger.type === "timer" && trigger.once
                ? yield* orm
                    .select()
                    .from(automationClocks)
                    .where(
                      eq(
                        automationClocks.id,
                        timerClockId(op.actionId, trigger),
                      ),
                    )
                    .get()
                : undefined;
            const finished = last?.time === -1;
            const actionEnabled =
              target.json.enabled && target.deployed !== null;
            const triggerEnabled = trigger.enabled !== false;
            return fields({
              kind: trigger.type,
              triggerId: op.triggerId,
              enabled: actionEnabled && triggerEnabled && !finished,
              actionEnabled,
              triggerEnabled,
              finished,
              revision:
                applicable(target)?.json.version ?? target.json.revision,
              seconds: trigger.type === "timer" ? trigger.seconds : null,
              maxSeconds:
                trigger.type === "timer" ? (trigger.maxSeconds ?? null) : null,
            });
          }
          if (op.type === "action-get")
            return fields({
              enabled: targets[0].json.enabled,
              revision: revisionOf(targets[0]),
            });
          if (op.type === "group-get")
            return fields({
              selection: selection(),
              enabled: targets.every(
                (row: typeof automationDefinitions.$inferSelect) =>
                  row.json.enabled,
              ),
              enabledCount: targets.filter(
                (row: typeof automationDefinitions.$inferSelect) =>
                  row.json.enabled,
              ).length,
              count: targets.length,
            });
          const caller =
            op.type === "commands-get" || op.type === "command-get"
              ? yield* orm
                  .select({ json: automationRuns.json })
                  .from(automationRuns)
                  .where(eq(automationRuns.id, currentRunId))
                  .get()
              : undefined;
          const commands = targets.flatMap(
            (row: typeof automationDefinitions.$inferSelect) =>
              row.json.definition.triggers.flatMap((trigger, index) =>
                trigger.type === "chat" &&
                (trigger.mode ?? "command") === "command"
                  ? [
                      {
                        actionId: row.id,
                        index,
                        triggerId: publishedTriggerId(trigger),
                        revision: revisionOf(row),
                        commands:
                          trigger.commandBindings?.filter(
                            (name) => name !== null,
                          ) ?? trigger.commands,
                        provider: trigger.provider,
                        permission: trigger.permission,
                        permittedForCaller:
                          chatPermissionFailure(
                            trigger,
                            caller?.json.input.userId ?? "",
                            caller?.json.input.fields.role,
                          ) === undefined,
                        enabled: row.json.enabled && trigger.enabled !== false,
                      },
                    ]
                  : [],
              ),
          );
          if (op.type === "commands-get") {
            return fields({
              commands: commands.slice(op.offset, op.offset + op.limit),
              total: commands.length,
              nextOffset:
                op.offset + op.limit < commands.length
                  ? op.offset + op.limit
                  : null,
            });
          }
          if (op.type === "command-group-get")
            return fields({
              selection: selection(),
              enabled:
                commands.length > 0 &&
                commands.every(
                  (command: { enabled: boolean }) => command.enabled,
                ),
              count: commands.length,
            });
          if (op.type === "command-get") {
            const command = commands.find(
              (command: { triggerId: string }) =>
                command.triggerId === op.triggerId,
            );
            if (!command) throw error("Select a chat command trigger");
            return fields({ ...command });
          }
          // Stage the whole selection. A group toggle can introduce a conflict
          // between two previously inactive commands in the same operation.
          const current = new Map(
            effective
              .filter((row) => row.deployed)
              .map((row) => [row.id, row.json]),
          );
          const staged = new Map(current);
          const updates: (typeof coreControlOverrides.$inferInsert)[] = [];
          const clock = yield* orm
            .select()
            .from(automationClocks)
            .where(eq(automationClocks.id, "revision"))
            .get();
          const version =
            Math.max(
              clock?.time ?? 0,
              ...targets.map((row) => row.json.revision),
            ) + 1;
          for (const row of targets) {
            if (!row.deployed)
              throw error(
                "Publish the selected action before changing its runtime state",
              );
            const previous = applicable(row);
            const next: CoreRuntimeOverride = previous
              ? structuredClone(previous.json)
              : {
                  steps: {},
                  triggers: {},
                  intervals: {},
                  durations: {},
                  version,
                };
            next.version = version;
            switch (op.type) {
              case "command-duration": {
                if (!commandById(row.json.definition, op.triggerId))
                  throw error("Select a chat command trigger");
                const durations = (next.durations[op.triggerId] ??= {});
                durations[op.scope] = op.seconds;
                if (!op.seconds)
                  yield* clearCooldowns(
                    orm,
                    cooldownScope(row.id, op.triggerId),
                    op.scope,
                  );
                break;
              }
              case "timer-interval": {
                const timer = triggerById(op.triggerId);
                if (timer?.type !== "timer")
                  throw error("Select an interval timer");
                next.intervals[op.triggerId] = op.seconds;
                const id = timerClockId(row.id, timer);
                const time = Date.now();
                yield* orm
                  .delete(automationClocks)
                  .where(eq(automationClocks.id, "next:" + id));
                yield* orm
                  .insert(automationClocks)
                  .values({ id, time })
                  .onConflictDoUpdate({
                    target: automationClocks.id,
                    set: { time },
                  });
                break;
              }
              case "action-state":
              case "group-state":
                next.enabled = transition(row.json.enabled, op.state);
                break;
              case "step-state":
              case "step-weight": {
                const step = selectedStep;
                if (!step) throw error("Select a published step");
                if (op.type === "step-weight" && step.type !== "choice")
                  throw error("Weights apply to random choice branches");
                next.steps[op.stepId] = {
                  ...next.steps[op.stepId],
                  ...(op.type === "step-weight"
                    ? { weight: op.weight }
                    : {
                        enabled: transition(step.enabled !== false, op.state),
                      }),
                };
                break;
              }
              case "command-group-state": {
                for (const trigger of row.json.definition.triggers)
                  if (
                    trigger.type === "chat" &&
                    (trigger.mode ?? "command") === "command"
                  )
                    next.triggers[publishedTriggerId(trigger)] = transition(
                      trigger.enabled !== false,
                      op.state,
                    );
                break;
              }
              case "command-state":
              case "timer-state":
              case "trigger-state": {
                const trigger = triggerById(op.triggerId);
                if (!trigger)
                  throw error(
                    "Trigger ID is unavailable on the selected action",
                  );
                if (
                  op.type === "command-state" &&
                  (trigger.type !== "chat" ||
                    (trigger.mode ?? "command") !== "command")
                )
                  throw error("Select a chat command trigger");
                if (
                  op.type === "timer-state" &&
                  trigger.type !== "timer" &&
                  trigger.type !== "cron"
                )
                  throw error("Select a timer or cron trigger");
                next.triggers[op.triggerId] = transition(
                  trigger.enabled !== false,
                  op.state,
                );
                break;
              }
            }
            const update = {
              actionId: row.id,
              revision: row.json.revision,
              json: next,
            };
            updates.push(update);
            staged.set(row.id, applyCoreRuntimeOverride(row.json, update));
          }
          if (
            op.type !== "step-state" &&
            op.type !== "step-weight" &&
            op.type !== "timer-state" &&
            op.type !== "timer-interval" &&
            op.type !== "command-duration" &&
            op.state !== "disabled"
          ) {
            const published = new Map(rows.map((row) => [row.id, row.json]));
            const conflict = unreviewedCommandPair(
              [...staged.values()],
              new Set(updates.map((item) => item.actionId)),
              published,
              current,
            );
            if (conflict)
              throw new RequestError(
                "Shared chat command " +
                  conflict.command +
                  ". Review the deployment in Studio and remap, disable or approve both commands before enabling them.",
                409,
              );
          }
          const definitions = new Map(
            [...staged].map(([id, item]) => [id, item.definition]),
          );
          // Compile before committing so structural markers and expansion limits remain valid.
          for (const definition of definitions.values())
            automationPlanEntries(definition, definitions);
          for (const update of updates) {
            yield* orm
              .insert(coreControlOverrides)
              .values(update)
              .onConflictDoUpdate({
                target: coreControlOverrides.actionId,
                set: { revision: update.revision, json: update.json },
              });
          }
          yield* orm
            .insert(automationClocks)
            .values({ id: "revision", time: version })
            .onConflictDoUpdate({
              target: automationClocks.id,
              set: { time: version },
            });
          yield* publishCatalogChanges(
            orm,
            version,
            updates.map(({ actionId }) => ({
              before: current.get(actionId),
              after: staged.get(actionId),
            })),
          );
          if ("expectedSelection" in op)
            return fields({
              selection: selection(version),
              affected: updates.length,
            });
          if ("stepId" in op || op.type === "action-state")
            return fields({ revision: version, affected: updates.length });
          return op.type === "timer-interval"
            ? fields({
                triggerId: op.triggerId,
                revision: version,
                seconds: op.seconds,
              })
            : "triggerId" in op
              ? fields({
                  triggerId: op.triggerId,
                  revision: version,
                  affected: updates.length,
                })
              : fields({ affected: updates.length });
        }),
      ),
    );
  return { execute, clearPending: queues.clearPending };
}
