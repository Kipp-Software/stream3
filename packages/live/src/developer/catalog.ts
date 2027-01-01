import { randomUUID } from "node:crypto";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { gt } from "drizzle-orm";
import * as Effect from "effect/Effect";
import type {
  AutomationSaved,
  CatalogAction,
  CatalogCommand,
  DeveloperEvent,
  DeveloperEventGrants,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import {
  publishedStepId,
  publishedTriggerId,
} from "../automation/trigger-identity.ts";
import { commandAt } from "../automation/command-controls.ts";
import { readAutomationCatalog } from "../automation/catalog-reader.ts";
import { developerGrants } from "./schema.ts";
import {
  appendDeveloperEvents,
  eventCursor,
  pruneDeveloperEvents,
} from "./events.ts";

type Db = EffectSQLiteNodeDatabase;
type Change = Extract<DeveloperEvent, { type: "catalog.changed" }>;
function commands(item: AutomationSaved | undefined): CatalogCommand[] {
  if (!item) return [];
  const { definition } = item;
  return definition.triggers.flatMap((_, index) => {
    const trigger = commandAt(definition, index);
    if (!trigger) return [];
    const id = publishedTriggerId(trigger);
    return [
      {
        id,
        index,
        provider: trigger.provider,
        names: (trigger.commandBindings ?? trigger.commands).filter(
          (name) => name !== null,
        ),
        enabled: item.enabled && trigger.enabled !== false,
      },
    ];
  });
}
function fieldType(
  value: unknown,
): CatalogAction["customEvents"][number]["fields"][number]["type"] {
  if (value === null) return "null";
  if (typeof value === "string" && !value.includes("{{")) return "string";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  return "scalar";
}
export const catalogSnapshot = (
  orm: Db,
  grants: DeveloperEventGrants,
  page?: { offset: number; revision: number },
) =>
  Effect.gen(function* () {
    const allowed = new Set(grants.catalogIds);
    if (!allowed.size)
      throw new RequestError("Select actions for discovery.", 403);
    const names = new Set(
      grants.automation?.flatMap((rule) =>
        rule.resource.type === "custom" ? [rule.resource.name] : [],
      ),
    );
    const catalog = yield* readAutomationCatalog(orm);
    if (page && page.revision !== catalog.revision)
      throw new RequestError(
        "Deployed actions changed. Read the catalog again.",
        409,
      );
    const rows = catalog.items
      .filter((saved) => allowed.has(saved.definition.id))
      .sort((a, b) => (a.definition.id < b.definition.id ? -1 : 1));
    const actions: CatalogAction[] = [];
    let bytes = 0;
    const offset = page?.offset ?? 0;
    for (const item of rows.slice(offset)) {
      const { definition, revision, enabled } = item;
      const action: CatalogAction = {
        id: definition.id,
        name: definition.name,
        revision,
        enabled,
        controlRevision: item.controlRevision ?? item.revision,
        steps: definition.steps.map((step, index) => ({
          id: publishedStepId(step),
          index,
          type: step.type,
          enabled: step.enabled !== false,
          weight: step.type === "choice" ? step.weight : null,
        })),
        triggers: definition.triggers.map((trigger, index) => ({
          id: publishedTriggerId(trigger),
          index,
          type: trigger.type,
          enabled: enabled && trigger.enabled !== false,
        })),
        commands: commands(item),
        customListeners: definition.triggers.flatMap((t) =>
          t.type === "event" && t.customEvent && names.has(t.customEvent.name)
            ? [
                {
                  triggerId: publishedTriggerId(t),
                  name: t.customEvent.name,
                  fields: t.customEvent.fields,
                  enabled: enabled && t.enabled !== false,
                },
              ]
            : [],
        ),
        customEvents: definition.steps.flatMap((step) => {
          if (step.type !== "core" || step.operation.type !== "emit-event")
            return [];
          const { contract, fields, share, name } = step.operation;
          if (!names.has(name) || !share) return [];
          return [
            {
              name,
              fields: share.map((key) => ({
                name: key,
                type:
                  contract && Object.hasOwn(contract, key)
                    ? contract[key]
                    : fieldType(fields[key]),
              })),
            },
          ];
        }),
      };
      bytes += Buffer.byteLength(JSON.stringify(action));
      if (actions.length && bytes > 512 * 1024) break;
      actions.push(action);
    }
    const state = yield* pruneDeveloperEvents(orm);
    const next = offset + actions.length;
    return {
      actions,
      revision: catalog.revision,
      cursor: eventCursor(state.epoch, state.head),
      nextOffset: next < rows.length ? next : null,
    };
  });

// Journal only identifiers. A companion must use a newly authorized snapshot
// for display values, even when resuming a previously granted cursor.
export const publishCatalogChanges = (
  orm: Db,
  revision: number,
  changes: readonly { before?: AutomationSaved; after?: AutomationSaved }[],
) =>
  Effect.gen(function* () {
    if (!changes.length) return;
    const now = Date.now();
    const grants = yield* orm
      .select({ events: developerGrants.events })
      .from(developerGrants)
      .where(gt(developerGrants.expiresAt, now));
    const observed = new Set(grants.flatMap((g) => g.events.catalogIds ?? []));
    if (!observed.size) return;
    const batch: { event: Change; test: false }[] = [];
    for (const { before, after } of changes) {
      const actionId = (after ?? before)?.definition.id;
      if (!actionId || !observed.has(actionId)) continue;
      const previous = new Map(commands(before).map((c) => [c.id, c]));
      const delta: Change["data"]["commands"] = [];
      for (const command of commands(after)) {
        const prior = previous.get(command.id);
        if (!prior || JSON.stringify(prior) !== JSON.stringify(command))
          delta.push({ id: command.id, change: prior ? "updated" : "created" });
        previous.delete(command.id);
      }
      for (const id of previous.keys()) delta.push({ id, change: "deleted" });
      batch.push({
        event: {
          id: randomUUID(),
          type: "catalog.changed",
          version: 1,
          occurredAt: now,
          data: {
            actionId,
            revision,
            change: !before ? "created" : !after ? "deleted" : "updated",
            commands: delta,
          },
        },
        test: false,
      });
    }
    if (batch.length) yield* appendDeveloperEvents(orm, batch);
  });
