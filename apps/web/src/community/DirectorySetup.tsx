import {
  directoryAccess,
  type CommunityConfiguration,
  type ApiInput,
} from "@stream3/contracts";
import { CheckboxField } from "../ui/Checkbox";
import { Field, Input } from "../ui/Field";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { Fragment, useState } from "react";

export type FolderDraft = Record<
  string,
  { path: string; approved: boolean } | null
>;
export function folderChanges(draft: FolderDraft = {}) {
  const confirmed: Record<
    string,
    NonNullable<ApiInput<"/api/community-settings/save">["directories"]>[string]
  > = {};
  for (const [id, change] of Object.entries(draft)) {
    if (change === null) confirmed[id] = null;
    else if (change.path && change.approved)
      confirmed[id] = { path: change.path, approved: true };
    else return;
  }
  return confirmed;
}
export function DirectorySetup({
  configuration,
  draft,
  disabled,
  change,
}: {
  configuration: CommunityConfiguration;
  draft?: FolderDraft;
  disabled: boolean;
  change: (draft: FolderDraft) => void;
}) {
  const [pickError, setPickError] = useState("");
  if (!configuration.directories?.length) return null;
  return (
    <>
      <Text size="small" tone="muted">
        Optional local folders · Use a dedicated existing folder on the Live
        host. Only matching files at the top level are shared unless audio
        playback in subfolders is requested. Disconnecting leaves your files in
        place.
      </Text>
      {configuration.directories.map((directory) => {
        const { id, folder } = directory;
        const pending = draft?.[id];
        const path = pending?.path ?? "";
        const update = (next: FolderDraft[string]) =>
          change({ ...draft, [id]: next });
        const reset = () => {
          const next = { ...draft };
          delete next[id];
          change(next);
        };
        return (
          <Fragment key={id}>
            <Field
              label={directory.label}
              description={directoryAccess(directory)}
            >
              <Input
                placeholder="Absolute folder path"
                disabled={disabled}
                maxLength={1024}
                value={path}
                onChange={(event) => {
                  if (event.target.value)
                    update({ path: event.target.value, approved: false });
                  else reset();
                }}
              />
            </Field>
            {window.stream3?.chooseAppFolder && (
              <Button
                size="small"
                variant="quiet"
                disabled={disabled}
                onClick={async () => {
                  try {
                    setPickError("");
                    const chosen = await window.stream3?.chooseAppFolder?.();
                    if (chosen) update({ path: chosen, approved: false });
                  } catch {
                    setPickError(id);
                  }
                }}
              >
                Browse folders
              </Button>
            )}
            {pickError === id && (
              <Text size="small" tone="warning">
                Could not choose a folder. Enter the absolute path instead.
              </Text>
            )}
            {folder && (
              <Text size="small">
                {pending === null ? "Disconnects on save · " : "Connected · "}
                {folder}
              </Text>
            )}
            {path && (
              <CheckboxField
                label={
                  "Allow " +
                  directoryAccess(directory) +
                  " in " +
                  directory.label
                }
                checked={!!pending?.approved}
                disabled={disabled}
                onCheckedChange={(approved) => update({ path, approved })}
              />
            )}
            {folder && (
              <Button
                variant="quiet"
                size="small"
                disabled={disabled}
                onClick={pending === null ? reset : () => update(null)}
              >
                {pending === null ? "Keep folder" : "Disconnect folder"}
              </Button>
            )}
          </Fragment>
        );
      })}
    </>
  );
}
