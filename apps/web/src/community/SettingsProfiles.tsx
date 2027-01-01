import { useRef, useState } from "react";
import {
  exportSettingsProfile,
  importSettingsProfile,
  settingsProfileBytes,
  type CommunityConfiguration,
  type CommunitySettingValues,
} from "@stream3/contracts";
import { ActionGroup } from "../ui/ActionGroup";
import { Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { OperationError } from "../ui/OperationError";

type ImportState =
  | { type: "idle" }
  | { type: "reading" }
  | { type: "error"; message: string }
  | { type: "ready"; profile: ReturnType<typeof importSettingsProfile> };
export function SettingsProfiles({
  configuration,
  disabled,
  load,
}: {
  configuration: CommunityConfiguration;
  disabled: boolean;
  load: (values: CommunitySettingValues) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<ImportState>({ type: "idle" });
  const locked = disabled || state.type === "reading";
  function download() {
    const url = URL.createObjectURL(
      new Blob([exportSettingsProfile(configuration)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = configuration.appId + ".settings.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function read(file: File) {
    setState({ type: "reading" });
    try {
      if (file.size > settingsProfileBytes) throw Error();
      const profile = importSettingsProfile(configuration, await file.text());
      setState({ type: "ready", profile });
    } catch {
      setState({
        type: "error",
        message:
          "Choose a valid JSON profile for this app and settings version, up to 34 KiB. Check the field names and values.",
      });
    }
  }
  return (
    <>
      <ActionGroup>
        <Input
          type="file"
          ref={picker}
          hidden
          aria-label="Settings profile"
          accept=".json,application/json"
          disabled={locked}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file && !locked) void read(file);
          }}
        />
        <Button
          size="small"
          disabled={locked}
          loading={state.type === "reading"}
          onClick={() => picker.current?.click()}
        >
          Import profile
        </Button>
        <Button size="small" variant="quiet" onClick={download}>
          Export saved profile
        </Button>
      </ActionGroup>
      <Text tone="muted" size="small">
        Profiles include saved page values. Permissions and connections stay
        here. Check for private text before sharing.
      </Text>
      {state.type === "error" && <OperationError message={state.message} />}
      {state.type === "ready" && (
        <ActionGroup>
          <Text size="small">
            {state.profile.changes.length
              ? "Changes · " + state.profile.changes.join(", ")
              : "Matches saved settings."}
          </Text>
          {!!state.profile.changes.length && (
            <Button
              size="small"
              disabled={locked}
              onClick={() => {
                load(state.profile.values);
                setState({ type: "idle" });
              }}
            >
              Load into draft
            </Button>
          )}
          <Button
            size="small"
            variant="quiet"
            onClick={() => setState({ type: "idle" })}
          >
            Cancel import
          </Button>
        </ActionGroup>
      )}
    </>
  );
}
