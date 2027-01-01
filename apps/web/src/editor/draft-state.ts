import * as Schema from "effect/Schema";
import {
  checkField,
  fieldValue,
  FieldInputSchema,
  previewFields,
  restoreFieldInputs,
  type FieldInput,
} from "./field-input";
import {
  OverlaySchema,
  validateOverlay,
  layerLimits,
  type Overlay,
} from "@stream3/contracts";

export type DraftState = {
  key: string;
  base: Overlay | null;
  revision: number;
  draft: Overlay | null;
  past: Overlay[];
  future: Overlay[];
  gesture: { checkpoint: Overlay | null } | null;
  recovered: boolean;
  fields: FieldInput[];
  generation: number;
  quarantined: boolean;
};
export const emptyDraft = (
  key: string,
  base: Overlay | null,
  revision: number,
): DraftState => ({
  key,
  base,
  revision,
  draft: null,
  past: [],
  future: [],
  gesture: null,
  recovered: false,
  fields: [],
  generation: 0,
  quarantined: false,
});
export const sameDesign = (
  a: Overlay | null | undefined,
  b: Overlay | null | undefined,
) => JSON.stringify(a) === JSON.stringify(b);
export type DraftAction =
  | { type: "load"; state: DraftState }
  | { type: "source"; overlay: Overlay; revision: number }
  | { type: "edit"; overlay: Overlay }
  | { type: "field"; layerId: string; path: FieldInput["path"]; raw: string }
  | { type: "discard-field"; layerId: string }
  | { type: "finish-fields" }
  | { type: "undo" | "redo" | "begin" | "end" | "clear" }
  | {
      type: "acknowledge";
      key: string;
      overlay: Overlay;
      revision: number;
      editedFrom?: Overlay;
      generation?: number;
      replaceHistory?: boolean;
    }
  | { type: "rebase"; overlay: Overlay; revision: number };

/** Editing is a pure state transition. Gestures produce one history entry and
 * remote snapshots never overwrite unsaved work. */
export function draftReducer(
  state: DraftState,
  action: DraftAction,
): DraftState {
  const current = state.draft ?? state.base;
  switch (action.type) {
    case "load":
      return action.state;
    case "source":
      if (
        state.base?.id !== action.overlay.id ||
        action.revision < state.revision
      )
        return state;
      if (!state.fields.length && sameDesign(state.draft, action.overlay))
        return {
          ...state,
          draft: null,
          base: action.overlay,
          revision: action.revision,
          recovered: false,
        };
      if (sameDesign(state.base, action.overlay))
        return { ...state, revision: action.revision };
      return state.draft || state.fields.length
        ? state
        : {
            ...emptyDraft(state.key, action.overlay, action.revision),
            generation: state.generation,
          };
    case "field": {
      const layer = current?.layers.find(({ id }) => id === action.layerId);
      if (!layer) return state;
      const initial = fieldValue(layer, action.path);
      if (initial === undefined) return state;
      const previous = state.fields.find((item) => item.layerId === layer.id);
      const fields = state.fields.filter((item) => item.layerId !== layer.id);
      if (action.raw !== initial || previous?.target !== undefined) {
        fields.push(
          checkField({
            layerId: layer.id,
            path: action.path,
            raw: action.raw,
            baseRevision: previous?.baseRevision ?? state.revision,
            target: previous?.target,
          }),
        );
      }
      return { ...state, fields, generation: state.generation + 1 };
    }
    case "discard-field":
      return {
        ...state,
        generation: state.generation + 1,
        fields: state.fields.filter((item) => item.layerId !== action.layerId),
      };
    case "finish-fields": {
      if (!current) return state;
      const overlay = previewFields(current, state.fields);
      if (overlay === current) return state;
      const next = draftReducer(
        { ...state, fields: state.fields.filter((field) => field.diagnostic) },
        { type: "edit", overlay },
      );
      // A blur or Save commits the existing typing generation.
      return { ...next, generation: state.generation };
    }
    case "edit": {
      if (
        !current ||
        action.overlay.id !== current.id ||
        sameDesign(current, action.overlay)
      )
        return state;
      const record = state.gesture ? state.gesture.checkpoint : current;
      return {
        ...state,
        draft: action.overlay,
        generation: state.generation + 1,
        fields: state.fields.filter((input) => {
          const layer = action.overlay.layers.find(
            (item) => item.id === input.layerId,
          );
          return (
            !!layer &&
            !!input.diagnostic &&
            fieldValue(layer, input.path) !== undefined
          );
        }),
        past: record ? [...state.past.slice(-99), record] : state.past,
        future: [],
        gesture: state.gesture ? { checkpoint: null } : null,
      };
    }
    case "begin":
      if (state.fields.some((field) => !field.diagnostic) && current)
        return draftReducer(
          draftReducer(state, { type: "finish-fields" }),
          action,
        );
      return state.gesture || !current
        ? state
        : { ...state, gesture: { checkpoint: current } };
    case "end":
      return { ...state, gesture: null };
    case "undo": {
      const next = state.past.at(-1);
      return next && current
        ? {
            ...state,
            draft: next,
            generation: state.generation + 1,
            fields: state.fields.filter((field) =>
              next.layers.some((layer) => layer.id === field.layerId),
            ),
            gesture: null,
            past: state.past.slice(0, -1),
            future: [...state.future, current],
          }
        : state;
    }
    case "redo": {
      const next = state.future.at(-1);
      return next && current
        ? {
            ...state,
            draft: next,
            generation: state.generation + 1,
            fields: state.fields.filter((field) =>
              next.layers.some((layer) => layer.id === field.layerId),
            ),
            gesture: null,
            future: state.future.slice(0, -1),
            past: [...state.past, current],
          }
        : state;
    }
    case "clear":
      return emptyDraft(state.key, state.base, state.revision);
    case "acknowledge": {
      if (
        state.key !== action.key ||
        state.base?.id !== action.overlay.id ||
        action.revision < state.revision
      )
        return state;
      const submitted =
        action.generation === undefined ||
        action.generation === state.generation;
      if (submitted && action.replaceHistory)
        return {
          ...emptyDraft(state.key, action.overlay, action.revision),
          generation: state.generation,
        };
      // A CSS save can include a previously dirty visual draft. Only clear
      // that exact draft, and add its undo checkpoint once the write succeeds.
      const checkpoint =
        submitted &&
        action.editedFrom &&
        (!state.draft || sameDesign(state.draft, action.editedFrom))
          ? action.editedFrom
          : undefined;
      return {
        ...state,
        base: action.overlay,
        revision: action.revision,
        draft:
          submitted && (checkpoint || sameDesign(state.draft, action.overlay))
            ? null
            : state.draft,
        ...(checkpoint && !sameDesign(checkpoint, action.overlay)
          ? { past: [...state.past.slice(-99), checkpoint], future: [] }
          : {}),
        recovered: false,
      };
    }
    case "rebase":
      return {
        ...state,
        base: action.overlay,
        draft: current,
        revision: action.revision,
        generation: state.generation + 1,
        recovered: false,
      };
  }
}
const history = Schema.is(
  Schema.Array(Schema.Unknown).check(Schema.isMaxLength(20)),
);
const RecoverySchema = Schema.Struct({
  version: Schema.Literal(1),
  base: OverlaySchema,
  revision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  draft: OverlaySchema,
  fields: Schema.optional(
    Schema.Array(FieldInputSchema).check(Schema.isMaxLength(layerLimits.count)),
  ),
  past: Schema.optional(Schema.Unknown),
  future: Schema.optional(Schema.Unknown),
});
export function readDraftRecovery(
  key: string,
  raw: string | null,
  source: Overlay,
  revision: number,
) {
  if (!raw) return emptyDraft(key, source, revision);
  const saved = Schema.decodeUnknownSync(RecoverySchema)(JSON.parse(raw));
  if (saved.base.id !== source.id || saved.draft.id !== source.id)
    throw new Error("The saved recovery draft belongs to another design");
  const base = validateOverlay(saved.base);
  let quarantined = false;
  const recoverHistory = (items: unknown) => {
    if (!history(items)) {
      quarantined = true;
      return [];
    }
    return items.flatMap((item) => {
      try {
        const document = validateOverlay(item);
        if (document.id === source.id) return [document];
      } catch {
        // An invalid checkpoint cannot invalidate the working document.
      }
      quarantined = true;
      return [];
    });
  };
  const past = recoverHistory(saved.past);
  const future = recoverHistory(saved.future);
  const restored = restoreFieldInputs(
    saved.draft,
    past.at(-1) ?? base,
    saved.revision,
  );
  const draft = validateOverlay(restored.document);
  const fields = [...restored.fields];
  for (const input of saved.fields ?? []) {
    const layer = draft.layers.find((entry) => entry.id === input.layerId);
    if (
      !layer ||
      fieldValue(layer, input.path) === undefined ||
      fields.some((entry) => entry.layerId === input.layerId) ||
      (input.path === "expression" && input.raw.length > 500) ||
      (input.target !== undefined && input.path !== "expression")
    )
      throw new Error("Invalid unfinished field");
    fields.push(checkField(input));
  }
  return draftReducer(
    {
      ...emptyDraft(key, base, saved.revision),
      draft: fields.length && sameDesign(base, draft) ? null : draft,
      past,
      future,
      fields,
      quarantined,
      recovered: true,
    },
    { type: "source", overlay: source, revision },
  );
}
export function writeDraftRecovery(state: DraftState): string | null {
  if ((!state.draft && !state.fields.length) || !state.base) return null;
  let past = state.past.slice(-20),
    future = state.future.slice(-20);
  const serialize = () =>
    JSON.stringify({
      version: 1,
      base: state.base,
      revision: state.revision,
      draft: state.draft ?? state.base,
      fields: state.fields,
      past,
      future,
    });
  let value = serialize();
  while (value.length > 1500000 && (past.length || future.length)) {
    if (past.length >= future.length) past = past.slice(1);
    else future = future.slice(1);
    value = serialize();
  }
  return value;
}
