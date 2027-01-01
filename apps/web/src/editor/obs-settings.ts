import type {
  ObsInputSettings,
  ObsSourceConfiguration,
  ObsSourceField,
} from "@stream3/contracts";

/** OBS can change the available settings when a device or mode changes. */
export function pendingObsControl(
  fields: readonly ObsSourceField[],
  settings: ObsInputSettings,
) {
  return fields.find(
    (field) => field.refreshOnChange && settings[field.key] !== undefined,
  );
}

/** Remove only values acknowledged by OBS; retain edits made during the request. */
export function acknowledgeObsSettings(
  current: ObsInputSettings,
  sent: ObsInputSettings,
): ObsInputSettings {
  return Object.fromEntries(
    Object.entries(current).filter(([key, value]) => value !== sent[key]),
  );
}

export type SourceSettingsState = {
  configuration: ObsSourceConfiguration | null;
  settings: ObsInputSettings;
};
export type SourceSettingsAction =
  | {
      type: "received";
      configuration: NonNullable<SourceSettingsState["configuration"]>;
    }
  | { type: "edited"; key: string; value: string | number | boolean }
  | { type: "acknowledged"; settings: ObsInputSettings };

/** Observed settings and remaining edits move together on acknowledgement. */
export function sourceSettingsTransition(
  state: SourceSettingsState,
  action: SourceSettingsAction,
): SourceSettingsState {
  switch (action.type) {
    case "received":
      return { ...state, configuration: action.configuration };
    case "edited":
      return {
        ...state,
        settings: { ...state.settings, [action.key]: action.value },
      };
    case "acknowledged": {
      // A failed post-save refresh must not bring back the previous choices.
      const changedControl = pendingObsControl(
        state.configuration?.fields ?? [],
        action.settings,
      );
      return {
        configuration: changedControl
          ? null
          : state.configuration && {
              ...state.configuration,
              settings: { ...state.configuration.settings, ...action.settings },
            },
        settings: acknowledgeObsSettings(state.settings, action.settings),
      };
    }
  }
}
