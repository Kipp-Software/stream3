import * as stylex from "@stylexjs/stylex";
import { Camera, Mic, Monitor, Plus, RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useCaptureAccess } from "./useCaptureAccess";
import { hostDesktop } from "../host-desktop";
import type { Stream3Client } from "@stream3/client";
import type {
  CaptureAccess,
  CaptureDevice,
  ObsState,
  SourceLibrary,
} from "@stream3/contracts";
import { ObsSourceEditor } from "../editor/ObsSourceEditor";
import { useObsRefreshReader } from "../live/ObsRefresh";
import { SourceCheck } from "../live/SourceCheck";
import { useObsOperation } from "../live/useObsOperation";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { ContentSection } from "../ui/ContentSection";
import { Field } from "../ui/Field";
import { OperationError } from "../ui/OperationError";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";

const devices = [
  { kind: "screen", label: "Screen", icon: Monitor },
  { kind: "camera", label: "Camera", icon: Camera },
  { kind: "microphone", label: "Microphone", icon: Mic },
] as const;
const statusLabel = {
  granted: "Allowed",
  denied: "Blocked in system settings",
  restricted: "Restricted by this computer",
  undetermined: "Permission needed",
  unknown: "Check with a source",
} satisfies Record<CaptureAccess[CaptureDevice], string>;

type Source = SourceLibrary["sources"][number];
// Keep the dialog outside the connection fieldset. Losing Studio disables
// writes, but the user must still be able to keep or discard a local draft.
export function useCaptureDevices({
  client,
  active,
  obs,
  disabled,
  fresh = true,
}: {
  client: Stream3Client | null;
  active: boolean;
  obs: ObsState;
  disabled: boolean;
  fresh?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [editor, edit] = useState<"create" | Source>();
  const [selected, select] = useState("");
  const ready = active && fresh && obs.connected;
  const blocked = !ready || disabled;
  return {
    heading,
    panel: client && (
      <>
        <CaptureStatus
          client={client}
          active={active && fresh}
          obs={obs}
          disabled={disabled}
        />
        <SourceTests
          active={ready}
          client={client}
          disabled={blocked}
          token={obs.connectionToken}
          editing={!!editor}
          edit={edit}
          selected={selected}
          select={select}
        />
      </>
    ),
    dialog: client && editor && (
      <ObsSourceEditor
        client={client}
        sourceToEdit={editor === "create" ? undefined : editor}
        disabled={blocked}
        disabledReason={
          !fresh
            ? "Waiting for Studio to reconnect. You can keep or discard your edits."
            : undefined
        }
        finalFocus={blocked ? heading : undefined}
        onClose={() => edit(undefined)}
        onLibraryCreated={(item) => select(item.inputUuid)}
      />
    ),
  };
}

function CaptureStatus({
  client,
  active,
  obs,
  disabled,
}: {
  client: Stream3Client;
  active: boolean;
  obs: ObsState;
  disabled: boolean;
}) {
  const [error, setError] = useState("");
  const [retrying, retry] = useState(false);
  const trying = useRef(false);
  async function reconnect() {
    if (!active || disabled || trying.current) return;
    trying.current = true;
    retry(true);
    setError("");
    try {
      await client.request("/api/obs/reconnect", {});
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not start the production engine. Retry in a moment.",
      );
    } finally {
      trying.current = false;
      retry(false);
    }
  }
  const ready = active && obs.connected;
  if (ready && !obs.error && error) setError("");
  return (
    <>
      {active && !obs.connected && (
        <ContentSection title="Production engine">
          {error || obs.error ? (
            <OperationError message={error || obs.error!} />
          ) : (
            <Text tone="muted">
              Start the production engine to check capture permissions and test
              your devices.
            </Text>
          )}
          <Button
            variant="secondary"
            loading={retrying}
            disabled={disabled}
            onClick={() => void reconnect()}
          >
            <RefreshCw size={14} />{" "}
            {error || obs.error ? "Retry engine" : "Start engine"}
          </Button>
        </ContentSection>
      )}
      {ready && (error || obs.error) && (
        <OperationError
          message={error || obs.error!}
          disabled={disabled || retrying}
          retry={() => void reconnect()}
        />
      )}
      {ready && (
        <CapturePermissions
          key={obs.connectionToken}
          client={client}
          disabled={disabled}
        />
      )}
    </>
  );
}

function CapturePermissions({
  client,
  disabled,
}: {
  client: Stream3Client;
  disabled: boolean;
}) {
  const { access, awaiting, error, busy, refresh, request, open } =
    useCaptureAccess(client);
  const settings = hostDesktop(client)?.openCaptureSettings;
  return (
    <ContentSection
      title="Permissions"
      actions={
        <Button
          size="small"
          variant="quiet"
          disabled={busy || disabled}
          onClick={refresh}
        >
          <RefreshCw size={13} /> Check again
        </Button>
      }
    >
      <Text tone="muted">
        Allow only what you plan to use. You can add sources and check the
        signal without going live.
      </Text>
      {error && (
        <OperationError
          message={error}
          disabled={disabled || busy}
          retry={refresh}
        />
      )}
      {access ? (
        <div>
          {devices.map(({ kind, label, icon: Icon }) => {
            const status = access[kind];
            const showSettings =
              settings &&
              access.platform !== "linux" &&
              (status === "denied" ||
                (status === "unknown" &&
                  access.platform === "windows" &&
                  kind !== "screen"));
            return (
              <div key={kind} {...stylex.props(styles.row)}>
                <Icon size={16} aria-hidden="true" />
                <strong {...stylex.props(styles.label)}>{label}</strong>
                <Text
                  size="small"
                  tone={
                    status === "denied" || status === "restricted"
                      ? "warning"
                      : "muted"
                  }
                >
                  {statusLabel[status]}
                </Text>
                {status === "undetermined" && (
                  <Button
                    size="small"
                    variant="secondary"
                    aria-label={`Request ${label.toLowerCase()} access`}
                    disabled={disabled || busy}
                    onClick={() => request(kind)}
                  >
                    Request access
                  </Button>
                )}
                {showSettings && (
                  <Button
                    size="small"
                    variant="secondary"
                    aria-label={`Open ${label.toLowerCase()} settings`}
                    disabled={disabled || busy}
                    onClick={() => open(() => settings(kind))}
                  >
                    Open settings
                  </Button>
                )}
              </div>
            );
          })}
          {awaiting && (
            <Text as="output" paragraph>
              Respond to the {awaiting} prompt on the computer running stream3,
              then choose Check again.
            </Text>
          )}
          {access.platform === "windows" &&
            (access.camera !== "granted" ||
              access.microphone !== "granted") && (
              <Text as="p" size="small" tone="muted">
                If a camera or microphone has no signal, allow desktop apps to
                use it in Windows privacy settings.
              </Text>
            )}
          {access.platform === "linux" && (
            <Text as="p" size="small" tone="muted">
              Choose a screen or window in the system picker when setting up a
              PipeWire source.
            </Text>
          )}
          {access.platform === "macos" &&
            devices.some(({ kind }) => access[kind] === "denied") && (
              <Text as="p" size="small" tone="muted">
                In System Settings → Privacy &amp; Security, allow stream3 or
                stream3 Capture. If macOS asks for a restart, end the broadcast
                and stop recording and replay. Choose Shut down stream3… from
                the desktop menu, then reopen stream3. Quit Studio keeps Live
                running.
              </Text>
            )}
        </div>
      ) : (
        !error && <Text as="output">Checking capture permissions…</Text>
      )}
    </ContentSection>
  );
}

function SourceTests({
  active,
  client,
  disabled,
  token,
  editing,
  edit,
  selected,
  select,
}: {
  client: Stream3Client;
  disabled: boolean;
  token: ObsState["connectionToken"];
  active: boolean;
  editing: boolean;
  edit: (source: "create" | Source) => void;
  selected: string;
  select: (uuid: string) => void;
}) {
  const [library, setLibrary] = useState<SourceLibrary>();
  const [error, setError] = useState("");
  const scope = useObsOperation(client, setError);
  async function read(signal: AbortSignal) {
    const result = await client.request("/api/obs/library", {}, { signal });
    signal.throwIfAborted();
    setLibrary(result);
    setError("");
  }
  const refresh = (signal?: AbortSignal) =>
    active ? scope.read(read, signal) : Promise.resolve();
  const load = useEffectEvent(refresh);
  useEffect(() => {
    if (!active || editing) return;
    const abort = new AbortController();
    void load(abort.signal).catch(() => {});
    return () => abort.abort();
  }, [active, client, token, editing]);
  useObsRefreshReader((signal) => refresh(signal));
  const source = library?.sources.find((item) => item.inputUuid === selected);
  const busy = scope.refreshing || disabled;
  if (!active && !editing) return null;
  return (
    <ContentSection
      title="Test a source"
      actions={
        <Button
          size="small"
          variant="secondary"
          disabled={disabled}
          onClick={() => edit("create")}
        >
          <Plus size={14} /> Add source
        </Button>
      }
    >
      {error && (
        <OperationError
          message={error}
          disabled={busy}
          retry={() => void refresh().catch(() => {})}
        />
      )}
      {library?.sources.length ? (
        <>
          <Field label="Source to test">
            <Select
              value={source?.inputUuid ?? ""}
              disabled={busy}
              filterLabel={
                library.sources.length > 8 ? "Filter sources" : undefined
              }
              options={[
                { value: "", label: "Choose a source…" },
                ...library.sources.map((item) => ({
                  value: item.inputUuid,
                  label: item.inputName,
                })),
              ]}
              onValueChange={select}
            />
          </Field>
          {selected && !source && !busy && (
            <Text tone="warning">
              That source is unavailable. Choose another source.
            </Text>
          )}
          {source && !editing && !error && (
            <>
              <ActionGroup>
                {source.configurable && (
                  <Button
                    disabled={busy}
                    size="small"
                    onClick={() => edit(source)}
                  >
                    Configure source
                  </Button>
                )}
                {!source.placements.some((placement) => placement.enabled) && (
                  <Text size="small" tone="muted">
                    {source.placements.length
                      ? "Hidden. Enable it in Live → Sources when ready."
                      : "Choose a scene in Live → Sources when ready."}
                  </Text>
                )}
              </ActionGroup>
              <SourceCheck
                key={JSON.stringify([token, source.inputUuid])}
                source={source}
                client={client}
                disabled={busy}
              />
            </>
          )}
        </>
      ) : library ? (
        <Text tone="muted">
          Add a camera, microphone or display to check your setup. New sources
          start hidden.
        </Text>
      ) : (
        !error && <Text as="output">Loading sources…</Text>
      )}
    </ContentSection>
  );
}
const styles = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
    paddingBlock: space.sm,
    minHeight: 42,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  label: { flex: 1, minWidth: 100, fontWeight: 500 },
});
