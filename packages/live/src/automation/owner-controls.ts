import { randomUUID, createHash } from "node:crypto";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  canRunManuallyWithoutArguments,
  PluginOwnerChoicesSchema,
  communityFieldVisible,
  isOwnerSelection,
  validateCommunitySettings,
  type ApiInput,
  type ApiOutput,
  type AutomationFields,
  type AutomationRun,
  type AutomationRuntimeFields,
  type AutomationValue,
  type PluginOwnerControl,
  type PluginOwnerInput,
  type PluginSource,
} from "@stream3/contracts";
import { external, workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { communityPlugins } from "../plugins/schema.ts";
import { readAutomationCatalog } from "./catalog-reader.ts";
import type { EventResources } from "../event-resources.ts";
import type { ChatFeed } from "../chat/service.ts";
import { componentChatMessage } from "../chat/component.ts";
import type { AutomationValues } from "./values.ts";

type Target = ApiInput<"/api/automations/control-options">;
type Submission = NonNullable<ApiInput<"/api/automations/run">["ownerControl"]>;
type Evidence = NonNullable<AutomationRun["ownerControl"]>;
type Choices = ApiOutput<"/api/automations/control-options">["options"];
type Choice = Choices[string][number];
const changed = () =>
  new RequestError(
    "This control or action changed. Refresh the app and review it again.",
    409,
  );
function optionToken(value: string, label: string) {
  return createHash("sha256")
    .update(JSON.stringify([value, label]))
    .digest("hex");
}
function choices(value: AutomationValue, label: string): Choice[] {
  if (value == null) return [];
  if (!Schema.is(PluginOwnerChoicesSchema)(value))
    throw new RequestError(
      `Cannot load ${label}. Use up to 100 unique value and label pairs.`,
      422,
    );
  return value.map(({ value, label }) => ({
    value,
    label,
    token: optionToken(value, label),
  }));
}

type Table = NonNullable<
  Extract<PluginOwnerInput, { type: "dynamic" }>["table"]
>;
// Only the declared cells leave Live. Recheck the complete row, including
// non-displayed revision fields, at admission and again before execution.
function tableChoices(
  value: AutomationValue,
  table: Table,
  label: string,
): Choice[] {
  if (value == null) return [];
  const invalid = () =>
    new RequestError(
      `Cannot load ${label}. Use up to 500 rows with unique IDs and short scalar cells.`,
      422,
    );
  let rows: unknown = value;
  if (typeof rows === "string") {
    try {
      rows = JSON.parse(rows);
    } catch {
      throw invalid();
    }
  }
  if (!Array.isArray(rows) || rows.length > 500) throw invalid();
  const ids = new Set<string>();
  return rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw invalid();
    const id = Object.hasOwn(row, table.value) && row[table.value];
    if (typeof id !== "string" || !id.trim() || id.length > 200 || ids.has(id))
      throw invalid();
    ids.add(id);
    const cells = table.columns.map((column) => {
      const cell = row[column.key];
      if (
        !Object.hasOwn(row, column.key) ||
        !["string", "number", "boolean"].includes(typeof cell) ||
        String(cell).length > 200
      )
        throw invalid();
      return String(cell);
    });
    return {
      value: id,
      cells,
      label: cells.join(" · ").trim() || id,
      token: optionToken(id, JSON.stringify(row)),
    };
  });
}
function scalarInputs(control: PluginOwnerControl, fields: AutomationFields) {
  const fixed = control.fields ?? {};
  const inputs = control.inputs ?? [];
  const scalars = inputs.filter((field) => !isOwnerSelection(field));
  if (
    Object.entries(fixed).some(
      ([key, value]) => !Object.hasOwn(fields, key) || fields[key] !== value,
    ) ||
    Object.keys(fields).some(
      (key) =>
        !Object.hasOwn(fixed, key) &&
        !inputs.some((field) => field.key === key),
    )
  )
    throw new RequestError(
      "Only this control’s declared fields can be submitted.",
      422,
    );
  const values: Record<string, string | number | boolean> = {};
  for (const field of scalars) {
    if (Object.hasOwn(fields, field.key)) {
      const value = fields[field.key];
      if (value === null)
        throw new RequestError("Invalid value for " + field.label, 422);
      values[field.key] = value;
    }
  }
  try {
    validateCommunitySettings(scalars, values);
  } catch (error) {
    throw new RequestError(
      error instanceof Error ? error.message : "Check control inputs",
      422,
    );
  }
  for (const field of scalars)
    if (
      !communityFieldVisible(field, values) &&
      Object.hasOwn(values, field.key)
    )
      throw new RequestError("Do not submit hidden fields.", 422);
}

/** Resolve advertised data in Live, never trust browser-supplied message contents or labels. */
export function ownerControls(
  orm: EventResources["orm"],
  values: Pick<AutomationValues, "readGlobal">,
  messages: ChatFeed["ownerMessages"] = () => [],
  readRewards?: (signal: AbortSignal) => Promise<{
    isCurrent: () => boolean;
    rewards: readonly {
      id: string;
      title: string;
      cost: number;
      enabled: boolean;
      paused: boolean;
      manageable: boolean | null;
    }[];
  }>,
) {
  type Offer = { id: string; title: string; cost: number };
  // Volatile selections expire across reconnects and restarts. No provider
  // requests run inside a database transaction or a guest's mutation lock.
  const offers = new Map<
    string,
    {
      isCurrent: () => boolean;
      expires: number;
      options: Choice[];
      rewards: Map<string, Offer>;
    }
  >();
  const rewardOptions = Effect.fn(function* (
    target: Target,
    reviewing: boolean,
  ) {
    const key = JSON.stringify([
      target.pluginId,
      target.pluginRevision,
      target.controlId,
      target.id,
      target.expectedRevision,
    ]);
    for (const [id, entry] of offers)
      if (entry.expires <= Date.now() || !entry.isCurrent()) offers.delete(id);
    if (reviewing) {
      if (!readRewards)
        throw new RequestError("Connect Twitch to select a reward.", 409);
      const { isCurrent, rewards } = yield* external(readRewards);
      if (!isCurrent()) throw changed();
      const available = new Map<string, Offer>();
      for (const { id, title, cost, enabled, paused, manageable } of rewards) {
        if (
          !enabled ||
          paused ||
          !manageable ||
          !id ||
          id.length > 500 ||
          !title ||
          title.length > 500 ||
          !Number.isSafeInteger(cost) ||
          cost < 1
        )
          continue;
        if (available.has(id))
          throw new RequestError(
            "Duplicate reward ID. Refresh Twitch rewards.",
            409,
          );
        available.set(id, { id, title, cost });
      }
      // A second open panel refreshing the same account must not revoke
      // an unchanged choice while its action is in the queue.
      const previous = offers.get(key);
      const unchanged =
        previous && previous.expires > Date.now() && previous.isCurrent();
      const options = Array.from(available.values(), (item) => {
        const label = item.title + " · " + item.cost + " points";
        const prior = unchanged
          ? previous.options.find(
              (entry) => entry.value === item.id && entry.label === label,
            )
          : undefined;
        return { value: item.id, label, token: prior?.token ?? randomUUID() };
      });
      offers.delete(key);
      if (offers.size >= 32) offers.delete(offers.keys().next().value!);
      offers.set(key, {
        expires: Date.now() + 120000,
        isCurrent,
        options,
        rewards: available,
      });
    }
    const entry = offers.get(key);
    if (!entry)
      throw new RequestError(
        "Reward selection expired. Refresh choices and review again.",
        409,
      );
    return entry;
  });

  const lookup = Effect.fn(function* (target: Target) {
    // Do not hydrate component HTML, media, script sources or run history for an option refresh.
    const row = yield* orm
      .select({
        controls: sql<
          string | null
        >`json_extract(${communityPlugins.json}, '$.manifest.controls')`,
        sources: sql<
          string | null
        >`json_extract(${communityPlugins.json}, '$.manifest.sources')`,
      })
      .from(communityPlugins)
      .where(
        and(
          eq(communityPlugins.id, target.pluginId),
          eq(communityPlugins.revision, target.pluginRevision),
          isNotNull(communityPlugins.json),
        ),
      )
      .get();
    if (!row?.controls) throw changed();
    const controls: PluginOwnerControl[] = JSON.parse(row.controls);
    const control = controls.find(
      (c) => c.id === target.controlId && c.actionId === target.id,
    );
    if (!control) throw changed();
    const action = (yield* readAutomationCatalog(orm)).items.find(
      (item) =>
        item.definition.id === target.id &&
        item.revision === target.expectedRevision,
    );
    if (!action?.enabled || !canRunManuallyWithoutArguments(action.definition))
      throw changed();
    const sources: PluginSource[] = JSON.parse(row.sources ?? "[]");
    return { control, sources };
  });

  const lists = Effect.fn(function* (target: Target, reviewing: boolean) {
    const { control, sources } = yield* lookup(target);
    const items: Record<string, Choice[]> = {};
    const choicesByKey = new Map<string, Choice[]>();
    for (const field of control.inputs ?? []) {
      if (field.type !== "dynamic") continue;
      const source = sources.find((s) => s.id === field.source);
      if (source?.kind !== "automation-state") throw changed();
      const cacheKey = JSON.stringify([source.key, field.table]);
      let list = choicesByKey.get(cacheKey);
      if (!list) {
        const value = yield* values.readGlobal(source.key);
        list = field.table
          ? tableChoices(value, field.table, field.label)
          : choices(value, field.label);
        choicesByKey.set(cacheKey, list);
      }
      items[field.key] = list;
    }
    const rewardFields =
      control.inputs?.filter((field) => field.type === "twitch-reward") ?? [];
    const catalog = rewardFields.length
      ? yield* rewardOptions(target, reviewing)
      : undefined;
    if (catalog)
      for (const field of rewardFields) items[field.key] = catalog.options;
    // Resolve chat after awaited reads so a deletion or account rotation is observed.
    const field = control.inputs?.find(
      (field) => field.type === "chat-message",
    );
    const feed = field
      ? messages().filter(
          ({ reference }) =>
            !field.provider || reference.provider === field.provider,
        )
      : [];
    if (field)
      items[field.key] = (reviewing ? feed.slice(-50) : feed)
        .reverse()
        .map(({ message, reference }) => ({
          value: reference.id,
          label: [
            reference.provider,
            message.author,
            message.fragments.map((f) => f.text).join(""),
          ]
            .join(" · ")
            .slice(0, 2500),
          token: reference.token,
        }));
    return { items, feed, control, catalog };
  });

  const resolve = Effect.fn(function* (
    target: Target,
    owner: Submission,
    input:
      | { admission: true; fields: AutomationFields }
      | { admission: false; fields: AutomationRuntimeFields },
  ) {
    const { fields } = input;
    const { items, feed, control, catalog } = yield* lists(target, false);
    if (!!control.confirm !== owner.confirmed)
      throw new RequestError("Review this control before confirming.", 422);
    if (Object.keys(owner.selections).length !== Object.keys(items).length)
      throw new RequestError("Refresh the selection before continuing.", 409);
    const submitted: Record<string, AutomationValue> = { ...fields };
    let message: Evidence["message"];
    for (const field of control.inputs ?? []) {
      if (!isOwnerSelection(field)) continue;
      const value = fields[field.key];
      const id =
        field.type !== "dynamic" &&
        value &&
        typeof value === "object" &&
        !Array.isArray(value)
          ? value.id
          : value;
      const match = items[field.key]?.find(
        (item) =>
          item.value === id && item.token === owner.selections[field.key],
      );
      if (!match)
        throw new RequestError(
          `${field.label} changed or is no longer available. Refresh and choose again.`,
          409,
        );
      if (field.type === "twitch-reward") {
        const reward = catalog?.rewards.get(match.value);
        if (!reward) throw changed();
        submitted[field.key] = { ...reward };
      }
      if (field.type === "chat-message") {
        const current = feed.find((item) => item.reference.id === id);
        if (!current) throw changed();
        message = current.reference;
        submitted[field.key] = {
          ...componentChatMessage(current.message),
          channelId: message.channelId,
          messageId: message.messageId,
          authorId: message.authorId,
        };
      }
    }
    if (input.admission) scalarInputs(control, input.fields);
    const evidence: Evidence = {
      pluginId: target.pluginId,
      pluginRevision: target.pluginRevision,
      controlId: target.controlId,
      confirmed: owner.confirmed,
      selections: owner.selections,
      ...(message ? { message } : {}),
    };
    return { fields: submitted, ownerControl: evidence };
  });
  return {
    lookup,
    options: (target: Target) =>
      workflow(
        lists(target, true).pipe(
          Effect.map(({ items }) => ({ options: items })),
        ),
      ),
    admit: (
      item: { id: string; expectedRevision: number },
      owner: Submission,
      fields: AutomationFields,
    ) =>
      workflow(
        resolve({ ...owner, ...item }, owner, { admission: true, fields }),
      ),
    assertCurrent: (run: AutomationRun) => {
      const owner = run.ownerControl;
      if (!owner) return Effect.void;
      return workflow(
        resolve(
          { ...owner, id: run.automationId, expectedRevision: run.revision },
          owner,
          { admission: false, fields: run.input.fields },
        ).pipe(Effect.asVoid),
      );
    },
  };
}
