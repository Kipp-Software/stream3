import {
  emptyActionHistory,
  recordActionEdit,
  moveActionHistory,
  sameActionDefinition,
  type ActionHistory,
  type HistoryEdit,
  type HistoryDirection,
} from "./draft-history";
import * as Schema from "effect/Schema";
import {
  AutomationRecoverySchema,
  type AutomationDefinition,
  type AutomationDraft,
  type AutomationSaved,
} from "@stream3/contracts";

export type ActionDraft = {
  definition: AutomationDefinition;
  revision: number;
  dirty: boolean;
  generation: number;
  sample?: string;
  argumentInputs?: Readonly<Record<string, string>>;
  baseline?: AutomationDefinition;
  history?: ActionHistory;
};
export type ActionDrafts = {
  clock?: number;
  selectedId: string | null;
  sessions: Record<string, ActionDraft>;
};
export const emptyActionDrafts: ActionDrafts = {
  selectedId: null,
  sessions: {},
};
const recoverySchema = Schema.Struct({
  clock: Schema.optional(
    Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  ),
  selectedId: Schema.NullOr(Schema.String),
  sessions: Schema.Record(
    Schema.String,
    Schema.Struct({
      definition: AutomationRecoverySchema,
      revision: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
      ),
      dirty: Schema.Boolean,
      sample: Schema.optional(Schema.String.check(Schema.isMaxLength(64000))),
      argumentInputs: Schema.optional(
        Schema.Record(
          Schema.String.check(Schema.isMaxLength(100)),
          Schema.String.check(Schema.isMaxLength(262144)),
        ).check(Schema.isMaxProperties(64)),
      ),
      generation: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
      ),
    }),
  ),
});

export function recoverActionDrafts(text: string | null): ActionDrafts {
  if (!text) return emptyActionDrafts;
  const value: unknown = JSON.parse(text);
  // Read the previous single-draft envelope with the permissive draft schema too.
  if (value && typeof value === "object" && "definition" in value) {
    const legacy = Schema.decodeUnknownSync(
      Schema.Struct({
        definition: AutomationRecoverySchema,
        revision: Schema.Number.check(
          Schema.isInt(),
          Schema.isGreaterThanOrEqualTo(0),
        ),
      }),
    )(value);
    return {
      selectedId: legacy.definition.id,
      sessions: {
        [legacy.definition.id]: { ...legacy, dirty: true, generation: 0 },
      },
    };
  }
  const recovered = Schema.decodeUnknownSync(recoverySchema)(value);
  if (Object.keys(recovered.sessions).length > 100)
    throw new Error("Too many recovered drafts");
  for (const [id, session] of Object.entries(recovered.sessions))
    if (session.definition.id !== id) throw new Error("Invalid draft identity");
  const selectedId =
    recovered.selectedId && recovered.sessions[recovered.selectedId]
      ? recovered.selectedId
      : (Object.keys(recovered.sessions)[0] ?? null);
  return {
    selectedId,
    sessions: recovered.sessions,
    ...(recovered.clock === undefined ? {} : { clock: recovered.clock }),
  };
}
export function serializeActionDrafts(state: ActionDrafts): string {
  return JSON.stringify({
    ...state,
    sessions: Object.fromEntries(
      Object.entries(state.sessions)
        .filter(
          ([, session]) =>
            session.dirty ||
            session.sample !== undefined ||
            session.argumentInputs !== undefined,
        )
        .map(([id, { history: _history, baseline: _baseline, ...session }]) => [
          id,
          session,
        ]),
    ),
  });
}
export function selectActionDraft(
  state: ActionDrafts,
  saved: AutomationDraft,
): ActionDrafts {
  const id = saved.definition.id;
  const previous = state.sessions[id];
  return {
    ...state,
    selectedId: id,
    sessions: {
      ...state.sessions,
      [id]: previous?.dirty
        ? {
            ...previous,
            ...(previous.revision > 0 &&
            previous.revision === saved.revision &&
            !previous.baseline
              ? { baseline: saved.definition }
              : {}),
            ...(previous.history
              ? { history: { ...previous.history, merge: undefined } }
              : {}),
          }
        : {
            ...state.sessions[id],
            definition: saved.definition,
            revision: saved.revision,
            dirty: false,
            generation: previous?.generation ?? 0,
            baseline: saved.definition,
            ...(previous?.revision === saved.revision && previous.history
              ? { history: { ...previous.history, merge: undefined } }
              : { history: emptyActionHistory }),
          },
    },
  };
}
export function editActionDraft(
  state: ActionDrafts,
  definition: AutomationDefinition,
  merge?: HistoryEdit,
): ActionDrafts {
  const previous = state.sessions[definition.id];
  if (previous && sameActionDefinition(previous.definition, definition))
    return state;
  const generation = nextGeneration(state);
  return {
    ...state,
    clock: generation,
    selectedId: definition.id,
    sessions: {
      ...state.sessions,
      [definition.id]: {
        ...previous,
        definition,
        revision: previous?.revision ?? 0,
        dirty:
          !previous?.baseline ||
          !sameActionDefinition(previous.baseline, definition),
        generation,
        ...(previous
          ? {
              history: recordActionEdit(
                previous.history ?? emptyActionHistory,
                previous.definition,
                merge,
              ),
            }
          : {}),
      },
    },
  };
}
export function acknowledgeActionSave(
  state: ActionDrafts,
  saved: AutomationDraft,
  generation: number,
): ActionDrafts {
  const current = state.sessions[saved.definition.id];
  if (!current) return state;
  return {
    ...state,
    sessions: {
      ...state.sessions,
      [saved.definition.id]: {
        ...current,
        revision: saved.revision,
        baseline: saved.definition,
        ...(current.history
          ? { history: { ...current.history, merge: undefined } }
          : {}),
        ...(current.generation === generation
          ? { definition: saved.definition, dirty: false }
          : {
              dirty: !sameActionDefinition(
                current.definition,
                saved.definition,
              ),
            }),
      },
    },
  };
}
export function discardActionDraft(
  state: ActionDrafts,
  id: string,
  saved?: AutomationDraft,
): ActionDrafts {
  const sessions = { ...state.sessions };
  delete sessions[id];
  const next = {
    ...state,
    selectedId: state.selectedId === id ? null : state.selectedId,
    sessions,
  };
  return saved ? selectActionDraft(next, saved) : next;
}

/** Project local edits without pairing an old definition with a newer saved revision. */
export function actionDirectoryEntries(
  saved: readonly AutomationDraft[],
  live: readonly AutomationSaved[],
  drafts: ActionDrafts,
) {
  const savedIds = new Set(saved.map((item) => item.definition.id));
  const liveById = new Map(live.map((item) => [item.definition.id, item]));
  return [
    ...Object.values(drafts.sessions)
      .filter((item) => item.dirty && !savedIds.has(item.definition.id))
      .map((item) => ({
        ...item,
        displayName: item.definition.name.trim() || "Untitled action",
        enabled: false,
        liveDefinition: undefined as AutomationDefinition | undefined,
      })),
    ...saved.map((item) => {
      const session = drafts.sessions[item.definition.id];
      const owner = liveById.get(item.definition.id);
      return {
        ...(session?.dirty ? session : item),
        displayName:
          (session?.dirty && session.definition.name.trim()) ||
          item.definition.name.trim() ||
          "Untitled action",
        dirty: session?.dirty ?? false,
        enabled: owner?.enabled ?? false,
        liveDefinition: owner?.definition,
      };
    }),
  ];
}

/** Open the saved revision before editing from a directory instead of an existing editor. */
export function editDirectoryAction(
  state: ActionDrafts,
  definition: AutomationDefinition,
  saved: AutomationDraft | undefined,
): ActionDrafts {
  const current =
    saved && !state.sessions[definition.id]?.dirty
      ? selectActionDraft(state, saved)
      : state;
  return editActionDraft(current, definition);
}

/** History edits remain drafts; saved revision, and sample are independent. */
export function travelActionDraft(
  state: ActionDrafts,
  direction: HistoryDirection,
): ActionDrafts {
  const id = state.selectedId;
  if (!id) return state;
  const current = state.sessions[id];
  if (!current) return state;
  const moved = moveActionHistory(
    current.history ?? emptyActionHistory,
    current.definition,
    direction,
  );
  if (!moved) return state;
  const generation = nextGeneration(state);
  return {
    ...state,
    clock: generation,
    sessions: {
      ...state.sessions,
      [id]: {
        ...current,
        ...moved,
        generation,
        dirty:
          !current.baseline ||
          !sameActionDefinition(current.baseline, moved.definition),
      },
    },
  };
}

const nextGeneration = (state: ActionDrafts): number =>
  Math.max(
    state.clock ?? 0,
    ...Object.values(state.sessions).map((session) => session.generation),
  ) + 1;
