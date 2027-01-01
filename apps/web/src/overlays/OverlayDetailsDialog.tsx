import * as stylex from "@stylexjs/stylex";
import { PanelSection } from "../ui/PanelSection";
import { space, type } from "../ui/tokens.stylex";
import { Checkbox } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import { ActionGroup } from "../ui/ActionGroup";
import { Dialog } from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { useState } from "react";
import type { ApiAction, OverlaySummary, Snapshot } from "@stream3/contracts";

export function OverlayDetailsDialog({
  overlay,
  state,
  action,
  onClose,
  onChanged,
  error,
}: {
  overlay: OverlaySummary;
  state: Snapshot;
  action: ApiAction;
  error: string;
  onClose: () => void;
  onChanged: (id?: string) => void;
}) {
  const [name, setName] = useState(overlay.name),
    [pending, setPending] = useState<string | null>(null);

  const sources = (state.obs.overlaySources ?? []).filter(
    (source) =>
      source.hostId === state.hostId && source.overlayId === overlay.id,
  );
  const run = async (key: string, operation: () => Promise<unknown>) => {
    setPending(key);
    try {
      await operation();
    } finally {
      setPending(null);
    }
  };
  const revision = { id: overlay.id, baseRevision: overlay.revision };
  return (
    <Dialog title="Manage overlay" onClose={onClose} busy={!!pending}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run("rename", async () => {
            if (
              await action("Renaming", "/api/overlay/rename", {
                ...revision,
                name,
              })
            )
              onChanged();
          });
        }}
      >
        <Field label="Overlay name">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            disabled={!!pending || overlay.archived || overlay.trashed}
          />
        </Field>
        {!overlay.archived && !overlay.trashed && (
          <ActionGroup align="end">
            <Button
              loading={pending === "rename"}
              type="submit"
              disabled={
                !!pending || !name.trim() || name.trim() === overlay.name
              }
            >
              Save name
            </Button>
          </ActionGroup>
        )}
      </form>
      <PanelSection>
        <Text size="small" tone="muted">
          Scene references
        </Text>
        <Text as="p" tone="muted" size="small">
          {!state.obs.connected
            ? "Retry the production engine to check for scene references before moving a published overlay to trash."
            : sources.length
              ? "This overlay is used by these sources:"
              : "No sources found in the current scenes."}
        </Text>
        {sources.length > 0 && (
          <ul {...stylex.props(styles.sources)}>
            {sources.map((source) => (
              <li key={source.inputName} {...stylex.props(styles.source)}>
                <strong {...stylex.props(styles.sourceName)}>
                  {source.inputName}
                </strong>
                <Text
                  as="small"
                  tone="muted"
                  size="small"
                  xstyle={styles.sourceDetail}
                >
                  {source.scenes.join(", ") || "Not placed in a scene"}
                </Text>
              </li>
            ))}
          </ul>
        )}
        <Text as="p" tone="muted" size="small">
          Archiving keeps published overlay URLs live.
        </Text>
      </PanelSection>
      {overlay.trashed ? (
        <PanelSection>
          <Text as="p" tone="muted" size="small">
            This overlay is in trash. Restore it as a draft, then publish when
            ready. Its assets, history, and Browser Source URL are preserved.
          </Text>
          <Button
            loading={pending === "restore"}
            type="button"
            variant="primary"
            disabled={!!pending}
            onClick={() =>
              void run("restore", async () => {
                if (
                  await action("Restoring", "/api/overlay/recover", revision)
                ) {
                  onChanged();
                  onClose();
                }
              })
            }
          >
            Restore as draft
          </Button>
        </PanelSection>
      ) : (
        <>
          <PanelSection>
            <ActionGroup>
              <Button
                loading={pending === "duplicate"}
                type="button"
                disabled={!!pending}
                onClick={() =>
                  void run("duplicate", async () => {
                    const result = await action(
                      "Creating copy",
                      "/api/overlay/duplicate",
                      {
                        ...revision,
                        name: `${overlay.name.slice(0, 85)} copy`,
                      },
                    );
                    if (result) {
                      onChanged(result.id);
                      onClose();
                    }
                  })
                }
              >
                {overlay.template ? "Create from template" : "Duplicate design"}
              </Button>
              <Button
                loading={pending === "archive"}
                type="button"
                disabled={!!pending}
                onClick={() =>
                  void run("archive", async () => {
                    if (
                      await action("Updating archive", "/api/overlay/archive", {
                        ...revision,
                        archived: !overlay.archived,
                      })
                    ) {
                      onChanged();
                      onClose();
                    }
                  })
                }
              >
                {overlay.archived ? "Restore from archive" : "Archive"}
              </Button>
            </ActionGroup>
            {!overlay.archived && (
              <label {...stylex.props(styles.template)}>
                <Checkbox
                  checked={overlay.template ?? false}
                  disabled={!!pending}
                  onCheckedChange={(nextChecked) =>
                    void run("template", () =>
                      action("Updating template", "/api/overlay/template", {
                        id: overlay.id,
                        template: nextChecked,
                      }),
                    )
                  }
                />{" "}
                Offer this design as a template
              </label>
            )}
            <Text as="p" tone="muted" size="small">
              Copies have their own assets and output URL. Publish each copy
              separately.
            </Text>
          </PanelSection>
          <PanelSection>
            <Button
              loading={pending === "trash"}
              type="button"
              variant="danger"
              disabled={
                !!pending ||
                (overlay.publishedVersion > 0 &&
                  (!state.obs.connected || sources.length > 0))
              }
              onClick={() =>
                void run("trash", async () => {
                  if (
                    await action(
                      "Moving to trash",
                      "/api/overlay/trash",
                      revision,
                    )
                  ) {
                    onChanged();
                    onClose();
                  }
                })
              }
            >
              Move to trash
            </Button>
            <Text as="p" tone="muted" size="small">
              Trash turns off this output. Remove its scene sources first, or
              archive to keep them live. You can restore the design later.
            </Text>
          </PanelSection>
        </>
      )}
      {error && (
        <Text as="p" tone="danger" size="small" role="alert">
          {error}
        </Text>
      )}
    </Dialog>
  );
}

const styles = stylex.create({
  template: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.lg,
    fontSize: type.body,
  },
  sources: {
    listStyle: "none",
    paddingBlock: 0,
    paddingInline: 0,
    marginBlock: space.md,
  },
  source: { marginBlock: space.md, overflowWrap: "anywhere" },
  sourceName: { fontSize: type.label, fontWeight: 500 },
  sourceDetail: { display: "block", marginTop: space.xs },
});
