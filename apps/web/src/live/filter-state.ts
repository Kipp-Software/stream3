import type {
  FilterCommand,
  ObsInputSettings,
  SourceFilters,
} from "@stream3/contracts";
import { acknowledgeObsSettings } from "../editor/obs-settings";

export type FilterEditorState = {
  data: SourceFilters | null;
  drafts: Record<string, ObsInputSettings>;
  expanded: string | null;
  creation: { name: string; kind: string };
};
export const emptyFilterEditor: FilterEditorState = {
  data: null,
  drafts: {},
  expanded: null,
  creation: { name: "", kind: "" },
};
type Action =
  | { type: "received"; data: SourceFilters }
  | {
      type: "edited";
      name: string;
      key: string;
      value: string | number | boolean;
    }
  | { type: "expanded"; name: string | null }
  | { type: "creationEdited"; patch: Partial<FilterEditorState["creation"]> }
  | { type: "acknowledged"; command: FilterCommand };

/** Acknowledgements settle only the submitted values. Reads retain unfinished edits. */
export function filterEditorTransition(
  state: FilterEditorState,
  action: Action,
): FilterEditorState {
  switch (action.type) {
    case "received":
      return { ...state, data: action.data };
    case "edited":
      return {
        ...state,
        drafts: {
          ...state.drafts,
          [action.name]: {
            ...state.drafts[action.name],
            [action.key]: action.value,
          },
        },
      };
    case "expanded":
      return { ...state, expanded: action.name };
    case "creationEdited":
      return { ...state, creation: { ...state.creation, ...action.patch } };
    case "acknowledged":
      return acknowledgeFilterCommand(state, action.command);
  }
}

function acknowledgeFilterCommand(
  state: FilterEditorState,
  command: FilterCommand,
): FilterEditorState {
  switch (command.action) {
    case "update": {
      const drafts = { ...state.drafts };
      const remaining = acknowledgeObsSettings(
        drafts[command.name] ?? {},
        command.settings,
      );
      if (Object.keys(remaining).length) drafts[command.name] = remaining;
      else delete drafts[command.name];
      return {
        ...state,
        drafts,
        data: state.data && {
          ...state.data,
          filters: state.data.filters.map((filter) =>
            filter.name === command.name
              ? {
                  ...filter,
                  settings: { ...filter.settings, ...command.settings },
                }
              : filter,
          ),
        },
      };
    }
    case "remove": {
      const drafts = { ...state.drafts };
      delete drafts[command.name];
      return {
        ...state,
        drafts,
        expanded: state.expanded === command.name ? null : state.expanded,
        data: state.data && {
          ...state.data,
          filters: state.data.filters
            .filter((filter) => filter.name !== command.name)
            .map((filter, index) =>
              filter.index === index ? filter : { ...filter, index },
            ),
        },
      };
    }
    case "create":
      // Creation succeeded even if the subsequent inventory read fails.
      return {
        ...state,
        expanded: command.name,
        creation: { name: "", kind: "" },
      };
    case "enabled":
      return {
        ...state,
        data: state.data && {
          ...state.data,
          filters: state.data.filters.map((filter) =>
            filter.name === command.name
              ? { ...filter, enabled: command.enabled }
              : filter,
          ),
        },
      };
    case "move": {
      if (!state.data) return state;
      const filters = [...state.data.filters];
      const index = filters.findIndex((filter) => filter.name === command.name);
      if (index < 0) return state;
      const [filter] = filters.splice(index, 1);
      filters.splice(command.index, 0, filter);
      return {
        ...state,
        data: {
          ...state.data,
          filters: filters.map((filter, index) =>
            filter.index === index ? filter : { ...filter, index },
          ),
        },
      };
    }
  }
}
