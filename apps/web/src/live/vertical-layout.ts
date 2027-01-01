import {
  VerticalLayoutSchema,
  VerticalRegionSchema,
  type LayoutRect,
  type VerticalLayout,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

// Incomplete text/numeric fields are valid drafts; the save boundary validates the final layout.
export const VerticalDraftSchema = Schema.Struct({
  ...VerticalLayoutSchema.fields,
  bitrate: Schema.Number,
  regions: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        ...VerticalRegionSchema.fields,
        name: Schema.String.check(Schema.isMaxLength(60)),
      }),
    ),
  ).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(4),
    Schema.makeFilter(
      (regions) =>
        new Set(regions.map((region) => region.id)).size === regions.length,
    ),
  ),
});

export const sameLayout = Schema.toEquivalence(VerticalDraftSchema);

export function boundedRect(rect: LayoutRect): LayoutRect {
  const width = Math.max(0.02, Math.min(1, rect.width));
  const height = Math.max(0.02, Math.min(1, rect.height));
  return {
    x: Math.max(0, Math.min(1 - width, rect.x)),
    y: Math.max(0, Math.min(1 - height, rect.y)),
    width,
    height,
  };
}
export type LayoutHistory = {
  present: VerticalLayout;
  past: VerticalLayout[];
  future: VerticalLayout[];
  gesture: VerticalLayout | null;
};
export function layoutHistory(layout: VerticalLayout): LayoutHistory {
  return { present: layout, past: [], future: [], gesture: null };
}
export type LayoutAction =
  | { type: "edit"; layout: VerticalLayout }
  | { type: "begin" | "end" | "undo" | "redo" }
  | { type: "reset"; layout: VerticalLayout };
export function layoutReducer(
  state: LayoutHistory,
  action: LayoutAction,
): LayoutHistory {
  switch (action.type) {
    case "reset":
      return layoutHistory(action.layout);
    case "begin":
      return { ...state, gesture: state.present };
    case "end":
      return state.gesture && !sameLayout(state.gesture, state.present)
        ? {
            ...state,
            past: [...state.past.slice(-49), state.gesture],
            gesture: null,
            future: [],
          }
        : { ...state, gesture: null };
    case "edit":
      return sameLayout(state.present, action.layout)
        ? state
        : {
            ...state,
            present: action.layout,
            past: state.gesture
              ? state.past
              : [...state.past.slice(-49), state.present],
            future: [],
          };
    case "undo":
      return state.past.length
        ? {
            present: state.past.at(-1)!,
            past: state.past.slice(0, -1),
            future: [state.present, ...state.future].slice(0, 50),
            gesture: null,
          }
        : state;
    case "redo":
      return state.future.length
        ? {
            present: state.future[0],
            past: [...state.past.slice(-49), state.present],
            future: state.future.slice(1),
            gesture: null,
          }
        : state;
  }
}
