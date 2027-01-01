import { useProduction } from "./useProduction";
import { OverlayControls } from "./OverlayControls";
import { GoLiveReview } from "./GoLiveReview";
import { ProductionWorkspace } from "./ProductionWorkspace";
import { LiveAutomations } from "./LiveAutomations";
import { StatusDot } from "../ui/StatusDot";
import { Button, IconButton } from "../ui/Button";
import { ProgramMonitor } from "./ProgramMonitor";
import { ConfirmDialog } from "../ui/Dialog";
import { Popover, PopoverTrigger, PopoverPanel } from "../ui/Popover";
import { Text } from "../ui/Text";
import {
  type Activity,
  connectedPlatforms,
  platformNames,
  type AccountConnection,
  type AccountProvider,
  type ObsOperation,
  type AutomationObsOperation,
  type ApiInput,
  type Snapshot,
} from "@stream3/contracts";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ChevronDown,
  Circle,
  Clock3,
  Eye,
  History,
  Pause,
  Play,
  Settings2,
  Square,
  X,
} from "lucide-react";
import { hostDesktop } from "../host-desktop";
import type { Stream3Client } from "@stream3/client";

import {
  accountBroadcastLabel,
  destinationSummary,
  BroadcastStatusLabel,
  ConnectingLabel,
} from "./BroadcastStatus";
import {
  StreamDetails,
  emptyStreamDetails,
  type StreamDetailsEditor,
} from "./StreamDetails";
import {
  reconcileStreamDetails,
  updateStreamDetails,
  type StreamDetailsEntries,
} from "./stream-details-state";
import { LiveChat } from "./LiveChat";
import { LiveAlerts } from "./LiveAlerts";
import {
  BroadcastDestinations,
  BroadcastProgramActions,
  type DestinationTarget,
} from "./BroadcastDestinations";
import { PlatformIcon, type Request } from "./shared";
import * as stylex from "@stylexjs/stylex";
import { colors, space, shape, type } from "../ui/tokens.stylex";
import { feedStyles } from "./feed.styles";
import { ListItemButton } from "../ui/ListItemButton";
const broadcastPrompts = {
  reconnect: {
    title: "Recover broadcast",
    description:
      "Retry the production engine in Capture & devices, then end the interrupted session.",
    confirmLabel: "Open Capture & devices",
  },
  recover: {
    title: "Recover broadcast",
    description:
      "End the interrupted session to restore broadcast settings. Check for any stream still running.",
    confirmLabel: "End session",
  },
  observed: {
    title: "Stop the active stream?",
    description: "This ends the active stream outside the managed broadcast.",
    confirmLabel: "Stop stream",
  },
  stop: {
    title: "End stream?",
    description: "This stops all destinations in this broadcast.",
    confirmLabel: "End all destinations",
  },
};

const duration = (ms?: number) => {
  if (ms === undefined) return "—";
  const seconds = Math.floor(ms / 1000);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
};
type LiveWorkspaceProps = {
  snapshot: Snapshot;
  client: Stream3Client | null;
  online: boolean;
  onConnections: (provider?: AccountProvider) => void;
  onConnectObs?: () => void;
  destinationRequest?: { target: DestinationTarget; onHandled: () => void };
  onAutomations: () => void;
  onCreateAlert?: (event: Activity) => void;
};

/** Draft ownership outlives the live view; its chat and polling do not. One
 * entry per provider bounds retention and isolates replacement accounts. */
export function LiveWorkspace({
  active,
  ...props
}: LiveWorkspaceProps & { active: boolean }) {
  const [details, setDetails] = useState<StreamDetailsEntries>({});
  const reconciled = reconcileStreamDetails(details, props.snapshot.accounts);
  if (reconciled !== details) setDetails(reconciled);
  const editor = (account: AccountConnection): StreamDetailsEditor => {
    const entry = reconciled[account.provider];
    return {
      state: entry?.state ?? emptyStreamDetails,
      update: (update) => {
        if (!entry) return;
        setDetails((current) =>
          updateStreamDetails(current, account.provider, entry, update),
        );
      },
    };
  };
  return active ? <LiveDashboard {...props} editor={editor} /> : null;
}

function LiveDashboard({
  editor,
  snapshot,
  client,
  online,
  onConnections,
  onConnectObs = () => onConnections(),
  destinationRequest,
  onCreateAlert,
  onAutomations,
}: LiveWorkspaceProps & {
  editor: (account: AccountConnection) => StreamDetailsEditor;
}) {
  const accounts = connectedPlatforms(snapshot.accounts);
  const [openProvider, setOpenProvider] = useState<AccountProvider | null>(
    null,
  );
  const obs = snapshot.obs;
  const broadcastRunning =
    obs.streaming || (snapshot.multistream?.session.state ?? "idle") !== "idle";
  const selectedDestinations =
    snapshot.multistream?.config.destinations.filter((item) => item.enabled) ??
    [];
  const broadcast = snapshot.multistream;
  const destinationStatuses = Object.values(
    broadcast?.destinations ?? {},
  ).filter((status) => status.state !== "idle");
  const sending = destinationStatuses.some(
    (status) => status.state === "sending",
  );
  const broadcastLabel =
    broadcast && broadcast.session.state !== "idle"
      ? {
          observed: "Stream active",
          starting: <ConnectingLabel />,
          stopping: "Ending…",
          failed: "Broadcast interrupted",
          active: sending ? (
            "Live"
          ) : destinationStatuses.some(
              (status) => status.state === "reconnecting",
            ) ? (
            <ConnectingLabel reconnecting />
          ) : destinationStatuses.some(
              (status) => status.state === "connecting",
            ) ? (
            <ConnectingLabel />
          ) : (
            "No destinations sending"
          ),
        }[broadcast.session.state]
      : obs.streaming
        ? "Live"
        : "Off air";
  const session = broadcast?.session;
  const observed =
    session?.state === "observed" ||
    (obs.streaming && (!session || session.state === "idle"));
  const observationHint = useId();
  const health = useRef<HTMLButtonElement>(null);
  const openDestinations = useRef<
    ((target?: DestinationTarget) => void) | null
  >(null);
  useEffect(() => {
    if (!destinationRequest) return;
    openDestinations.current?.(destinationRequest.target);
    destinationRequest.onHandled();
  }, [destinationRequest]);
  const createSource = useRef<(() => void) | null>(null);
  const stopActive = useRef<HTMLButtonElement>(null);
  const endButton = useRef<HTMLButtonElement>(null);
  const interrupted = broadcast?.session.state === "failed";
  const hasActiveStream = interrupted && obs.streaming;
  const waitingForStream =
    (observed || hasActiveStream) &&
    online &&
    obs.connected &&
    (!obs.streaming ||
      !!obs.error ||
      !(obs.streamSessionId || obs.streamObservationId));
  const ending = broadcast?.session.state === "stopping";
  const starting = broadcast?.session.state === "starting";
  const active = obs.streaming || broadcast?.session.state === "active";
  const [selectionPending, setSelectionPending] = useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  useProduction(client, online && !obs.connected, setError);
  const primaryAction = interrupted
    ? obs.connected
      ? "recover"
      : "reconnect"
    : observed
      ? "observed"
      : "stop";
  // A retained snapshot cannot authorize a stop after a loss of continuity.
  // Checking the session and observation prevents a recovery review from
  // stopping a different stream after reconnecting or restarting.
  const endTarget =
    online &&
    broadcastRunning &&
    !starting &&
    !ending &&
    // The broadcast worker can still stop its managed outputs while the
    // dashboard observer reconnects.
    (session?.state === "active" ||
      primaryAction === "reconnect" ||
      (obs.connected && !obs.error && (!observed || !waitingForStream)))
      ? JSON.stringify([
          snapshot.hostId,
          obs.connectionToken,
          obs.connected,
          !!obs.error,
          primaryAction,
          session?.state,
          broadcast?.attemptId,
          obs.streaming,
          obs.streamSessionId,
          obs.streamObservationId,
        ])
      : null;
  const [review, setReview] = useState<{
    target: string;
    action: keyof typeof broadcastPrompts;
  } | null>(null);
  const canStopActive =
    !!endTarget && hasActiveStream && obs.connected && !waitingForStream;
  const confirmEnd =
    !!review &&
    review.target === endTarget &&
    (review.action === primaryAction ||
      (review.action === "observed" && canStopActive));
  if (review && !confirmEnd) setReview(null);
  const action = review?.action ?? primaryAction;
  const outputsRunning = broadcastRunning || obs.recording || obs.replayActive;
  // Media commands recheck their own state. A failed program refresh must
  // not leave an active recording or replay buffer without a stop control.
  const mediaBlocked = !online || !obs.connected || !!pending;

  const request = useCallback<Request>(
    async (path, body, options) => {
      if (!client || !online)
        throw new Error("Waiting for the studio to reconnect.");
      return client.request(path, body, options);
    },
    [client, online],
  );
  async function command(
    operation:
      | Extract<AutomationObsOperation, { type: "record-pause" | "replay" }>
      | ObsOperation
      | Pick<
          Extract<ApiInput<"/api/multistream/command">, { action: "start" }>,
          "action" | "review"
        >
      | Pick<
          Extract<ApiInput<"/api/multistream/command">, { action: "stop" }>,
          "action" | "review"
        >,
  ) {
    if (pending) return false;
    setPending(
      !("type" in operation)
        ? "stream"
        : operation.type + ("name" in operation ? operation.name : ""),
    );
    setError("");
    try {
      const attempt = { id: crypto.randomUUID(), issuedAt: Date.now() };
      if (!("type" in operation))
        await request("/api/multistream/command", { ...attempt, ...operation });
      else if (operation.type === "record-pause" || operation.type === "replay")
        await request("/api/obs/media", { ...attempt, ...operation });
      else await request("/api/command", { ...attempt, ...operation });
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setPending("");
    }
  }
  const accountSummary = (account: AccountConnection) => (
    <ChannelSummary
      editor={editor(account)}
      key={`${account.provider}:${account.accountId}:${account.connectedAt}`}
      account={account}
      open={openProvider === account.provider}
      onOpenChange={(open) =>
        setOpenProvider((current) =>
          open
            ? account.provider
            : current === account.provider
              ? null
              : current,
        )
      }
      snapshot={snapshot}
      request={request}
      online={online}
      onConnections={() => onConnections(account.provider)}
    />
  );
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.toolbar)}>
        <Popover>
          <PopoverTrigger
            ref={health}
            render={
              <Button
                variant="quiet"
                size="small"
                xstyle={active && online ? styles.live : undefined}
              />
            }
          >
            <StatusDot
              tone={
                !online
                  ? "muted"
                  : interrupted
                    ? "warning"
                    : active
                      ? "danger"
                      : obs.connected
                        ? "ready"
                        : "muted"
              }
            />
            {!online
              ? "Studio offline"
              : !obs.connected && !interrupted
                ? obs.error || error
                  ? "Engine offline"
                  : "Engine starting"
                : broadcastLabel}
            <ChevronDown size={12} />
          </PopoverTrigger>
          <PopoverPanel title="Stream health" width={300}>
            <div {...stylex.props(styles.summary)}>
              {online && obs.connected ? (
                <>
                  <div {...stylex.props(styles.metric)}>
                    Frame rate <strong>{obs.fps.toFixed(1)} fps</strong>
                  </div>
                  <div {...stylex.props(styles.metric)}>
                    CPU <strong>{obs.cpu.toFixed(1)}%</strong>
                  </div>
                  {obs.streaming && (
                    <div {...stylex.props(styles.metric)}>
                      Dropped frames <strong>{obs.droppedFrames ?? "—"}</strong>
                    </div>
                  )}
                  <div {...stylex.props(styles.metric)}>
                    Recording{" "}
                    <strong>
                      {obs.recording
                        ? obs.recordingPaused
                          ? "Paused"
                          : "On"
                        : "Off"}
                    </strong>
                  </div>
                  <div {...stylex.props(styles.metric)}>
                    Replay buffer{" "}
                    <strong>{obs.replayActive ? "On" : "Off"}</strong>
                  </div>
                  {broadcast?.feeds.map((feed) => (
                    <Text key={feed.feed} size="small">
                      {feed.feed === "portrait" ? "Portrait" : "Landscape"} ·{" "}
                      {feed.width} × {feed.height} · {feed.fps} fps ·{" "}
                      {feed.encoder}
                    </Text>
                  ))}
                </>
              ) : online ? (
                <Button size="small" onClick={onConnectObs}>
                  Open Capture & devices
                </Button>
              ) : (
                "Waiting for studio…"
              )}
              {broadcast?.session.state === "failed" && (
                <Text size="small" tone="danger">
                  {broadcast.session.message}
                </Text>
              )}
            </div>
          </PopoverPanel>
        </Popover>
        {online && obs.connected && (
          <div {...stylex.props(styles.health)} aria-label="Broadcast health">
            {(obs.streaming ||
              snapshot.multistream?.session.state === "active") && (
              <span {...stylex.props(styles.timer)}>
                <Clock3 size={12} />
                {duration(
                  obs.streaming
                    ? obs.streamDurationMs
                    : snapshot.multistream?.session.state === "active"
                      ? snapshot.multistream.session.durationMs
                      : undefined,
                )}
              </span>
            )}
            <span>{obs.fps.toFixed(0)} fps</span>
            {waitingForStream ? (
              <Text
                id={observationHint}
                as="output"
                size="caption"
                tone="muted"
              >
                Checking stream…
              </Text>
            ) : (
              <>
                <span {...stylex.props(styles.secondaryHealth)}>
                  {obs.cpu.toFixed(1)}% CPU
                </span>
                {obs.streaming && (
                  <span
                    {...stylex.props(styles.secondaryHealth)}
                    title="Frames dropped by the encoder"
                  >
                    {obs.droppedFrames ?? "—"} dropped
                  </span>
                )}
              </>
            )}
          </div>
        )}
        {client && (
          <LiveAutomations
            key={snapshot.hostId}
            client={client}
            hostId={snapshot.hostId}
            online={online}
            onOpen={onAutomations}
          />
        )}
        <OverlayControls
          controls={snapshot.widgetControls ?? []}
          request={request}
          online={online}
        />
        <div {...stylex.props(styles.broadcastControls)}>
          <ReplayControls
            active={obs.replayActive}
            disabled={mediaBlocked}
            error={error}
            onAction={(action) => command({ type: "replay", action })}
          />
          {obs.recording && (
            <IconButton
              label={
                obs.recordingPaused ? "Resume recording" : "Pause recording"
              }
              disabled={mediaBlocked}
              onClick={() =>
                void command({
                  type: "record-pause",
                  paused: !obs.recordingPaused,
                })
              }
            >
              {obs.recordingPaused ? <Play size={13} /> : <Pause size={13} />}
            </IconButton>
          )}
          <Button
            type="button"
            size="small"
            xstyle={obs.recording && styles.live}
            disabled={mediaBlocked}
            onClick={() =>
              void command({ type: "record", value: !obs.recording })
            }
          >
            {obs.recording ? <Square size={12} /> : <Circle size={12} />}{" "}
            {obs.recording ? "Stop recording" : "Record"}
          </Button>
          {broadcastRunning ? (
            <Button
              ref={endButton}
              loading={pending === "stream"}
              size="small"
              variant="danger"
              aria-describedby={waitingForStream ? observationHint : undefined}
              disabled={endTarget === null || !!pending}
              onClick={() => {
                if (endTarget) {
                  setError("");
                  setReview({ target: endTarget, action: primaryAction });
                }
              }}
            >
              <Square size={12} /> {interrupted ? "Recovery" : "End stream"}
            </Button>
          ) : (
            <GoLiveReview
              key={JSON.stringify([
                snapshot.hostId,
                obs.connectionToken,
                broadcast?.attemptId,
                broadcast?.config.revision,
                online,
                obs.connected,
                !!obs.error,
              ])}
              fallbackFocus={health}
              onChoose={() => openDestinations.current?.()}
              destinations={selectedDestinations}
              accounts={snapshot.accounts ?? []}
              disabled={
                !online ||
                !obs.connected ||
                !!obs.error ||
                !broadcast ||
                !!pending ||
                selectionPending
              }
              pending={pending === "stream"}
              onStart={async () =>
                !!broadcast &&
                selectedDestinations.length > 0 &&
                command({
                  action: "start",
                  review: {
                    attemptId: broadcast.attemptId,
                    revision: broadcast.config.revision,
                  },
                })
              }
            />
          )}
          <IconButton
            type="button"
            variant="quiet"
            onClick={() => onConnections()}
            label="Open Connections"
          >
            <Settings2 size={15} />
          </IconButton>
        </div>
      </div>
      <EndStreamReview
        open={confirmEnd}
        action={action}
        recording={obs.recording}
        replay={obs.replayActive}
        error={error}
        busy={pending === "stream"}
        finalFocus={() =>
          action === "observed" &&
          stopActive.current &&
          !stopActive.current.disabled
            ? stopActive.current
            : endButton.current && !endButton.current.disabled
              ? endButton.current
              : health.current
        }
        onClose={() => setReview(null)}
        onConfirm={async () => {
          if (!confirmEnd) return;
          if (action === "reconnect") {
            setReview(null);
            onConnectObs();
            return;
          }
          const stopped =
            action === "observed"
              ? await command({
                  type: "stream",
                  value: false,
                  expectedStream: {
                    sessionId: obs.streamSessionId ?? null,
                    observationId: obs.streamObservationId,
                  },
                })
              : broadcast &&
                (session?.state === "active" || session?.state === "failed") &&
                (await command({
                  action: "stop",
                  review: {
                    attemptId: broadcast.attemptId,
                    state: session.state,
                    output:
                      !obs.connected || obs.error
                        ? { state: "unavailable" }
                        : obs.streaming
                          ? {
                              state: "active",
                              sessionId: obs.streamSessionId ?? null,
                            }
                          : { state: "idle" },
                  },
                }));
          if (stopped) setReview(null);
        }}
      />
      {online && obs.connected && obs.sceneSaveFailed && (
        <div {...stylex.props(styles.error)} role="alert">
          <Text size="small" tone="warning">
            Scene changes are unsaved. Check disk space and permissions. stream3
            will keep trying to save.
          </Text>
        </div>
      )}
      {interrupted && online && obs.connected && (
        <div {...stylex.props(styles.error)}>
          <Text as="output" size="small" tone="warning">
            {hasActiveStream
              ? "A stream is still active. Check it before recovery. Stop the stream if needed, then use Recovery to end the interrupted session."
              : "The broadcast was interrupted. Use Recovery to end the session before going live again."}
          </Text>
          {hasActiveStream && (
            <Button
              ref={stopActive}
              size="small"
              disabled={!canStopActive || !!pending}
              onClick={() => {
                if (canStopActive && endTarget) {
                  setError("");
                  setReview({ target: endTarget, action: "observed" });
                }
              }}
            >
              Stop active stream
            </Button>
          )}
        </div>
      )}
      {error && !confirmEnd && (
        <div {...stylex.props(styles.error)} role="alert">
          {error}
          <IconButton
            type="button"
            variant="quiet"
            label="Dismiss broadcast error"
            onClick={() => setError("")}
          >
            <X size={13} />
          </IconButton>
        </div>
      )}

      <div {...stylex.props(styles.area)}>
        <div {...stylex.props(styles.workspace)}>
          <section
            {...stylex.props(feedStyles.panel, styles.program)}
            aria-label="Broadcast controls"
          >
            <ProgramMonitor
              obs={obs}
              online={online}
              request={request}
              layout={broadcast?.config.vertical}
              targets={
                broadcast
                  ? destinationSummary(broadcast, snapshot.accounts ?? [])
                      .targets
                  : []
              }
              onConnectObs={onConnectObs}
              onCreateSource={
                client ? () => createSource.current?.() : undefined
              }
            >
              {snapshot.multistream && (
                <BroadcastProgramActions
                  browse={hostDesktop(client)?.chooseRecordingFolder}
                  outputsRunning={outputsRunning}
                  connected={obs.connected}
                  state={snapshot.multistream}
                  request={request}
                  online={online}
                  hostId={snapshot.hostId}
                />
              )}
            </ProgramMonitor>
            {snapshot.multistream ? (
              <BroadcastDestinations
                openRef={openDestinations}
                onSelectionPendingChange={setSelectionPending}
                onClose={() => setOpenProvider(null)}
                state={snapshot.multistream}
                accounts={snapshot.accounts ?? []}
                onConnections={onConnections}
                request={request}
                online={online}
                renderAccount={(provider) => {
                  const account = accounts.find(
                    (account) => account.provider === provider,
                  );
                  return account ? accountSummary(account) : null;
                }}
              >
                {accounts
                  .filter(
                    (account) =>
                      !snapshot.multistream!.config.destinations.some(
                        (destination) =>
                          destination.kind === "account" &&
                          destination.provider === account.provider,
                      ),
                  )
                  .map(accountSummary)}
              </BroadcastDestinations>
            ) : accounts.length ? (
              <div {...stylex.props(styles.accounts)}>
                {accounts.map(accountSummary)}
              </div>
            ) : null}
            {client && (
              <ProductionWorkspace
                createSourceRef={createSource}
                client={client}
                connected={online && obs.connected}
                outputsRunning={outputsRunning}
                sourceRevision={JSON.stringify([
                  obs.connectionToken,
                  obs.currentScene,
                  obs.sources,
                  obs.scenes,
                  obs.streaming,
                  obs.recording,
                  obs.replayActive,
                ])}
              >
                {obs.connected && obs.scenes.length ? (
                  <div {...stylex.props(styles.scenes)}>
                    {obs.scenes.map((scene, index) => (
                      <ListItemButton
                        type="button"
                        key={scene}
                        selected={scene === obs.currentScene}
                        aria-pressed={scene === obs.currentScene}
                        xstyle={styles.scene}
                        disabled={!online || !!pending}
                        onClick={() =>
                          void command({ type: "scene", name: scene })
                        }
                        title={<span title={scene}>{scene}</span>}
                        leading={
                          <span {...stylex.props(styles.sceneIndex)}>
                            {String(index + 1).padStart(2, "0")}
                          </span>
                        }
                        trailing={
                          scene === obs.currentScene ? (
                            <span {...stylex.props(styles.onAir)}>
                              {online &&
                              (obs.streaming ||
                                broadcast?.session.state === "active")
                                ? "On air"
                                : "Current"}
                            </span>
                          ) : (
                            <Play size={11} />
                          )
                        }
                      />
                    ))}
                  </div>
                ) : online && obs.connected ? (
                  <p {...stylex.props(styles.empty)}>
                    Use Manage scenes to create your first scene.
                  </p>
                ) : null}
              </ProductionWorkspace>
            )}
          </section>
          <LiveChat
            sources={snapshot.metrics?.sources ?? []}
            key={accounts.map((a) => `${a.provider}:${a.accountId}`).join(",")}
            accounts={accounts}
            client={client}
            online={online}
            request={request}
            onConnections={onConnections}
          />
          <LiveAlerts
            onCreateAlert={onCreateAlert}
            snapshot={snapshot}
            accounts={accounts}
            online={online}
            request={request}
          />
        </div>
      </div>
    </div>
  );
}
// Keep this owner mounted after the toolbar so its refs reflect the latest
// snapshot when Base UI restores focus on dismissal.
function EndStreamReview({
  open,
  action,
  recording,
  replay,
  ...props
}: {
  open: boolean;
  action: keyof typeof broadcastPrompts;
  recording: boolean;
  replay: boolean;
  busy: boolean;
  error: string;
  finalFocus: () => HTMLButtonElement | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  const prompt = broadcastPrompts[action];
  return (
    <ConfirmDialog
      {...props}
      title={prompt.title}
      description={
        prompt.description +
        (recording ? " Recording will continue." : "") +
        (replay ? " The replay buffer will keep running." : "")
      }
      confirmLabel={prompt.confirmLabel}
      variant={action === "reconnect" ? "primary" : "danger"}
    />
  );
}

function ReplayControls({
  active,
  disabled,
  error,
  onAction,
}: {
  active: boolean;
  disabled: boolean;
  error: string;
  onAction: (action: "start" | "stop" | "save") => Promise<boolean>;
}) {
  const [notice, setNotice] = useState<"requested" | "failed" | null>(null);
  const run = async (action: "start" | "stop" | "save") => {
    if (disabled) return;
    setNotice(null);
    const ok = await onAction(action);
    setNotice(!ok ? "failed" : action === "save" ? "requested" : null);
  };
  return (
    <Popover onOpenChange={() => setNotice(null)}>
      <PopoverTrigger render={<Button size="small" disabled={disabled} />}>
        {active ? <StatusDot tone="ready" /> : <History size={13} />} Replay{" "}
        <ChevronDown size={12} />
      </PopoverTrigger>
      <PopoverPanel title="Replay buffer" width={288}>
        <div {...stylex.props(styles.summary)}>
          <Text size="small" tone="muted">
            {active
              ? "Save recent video to the recording folder. Stopping discards any unsaved replay."
              : "Keep recent video in memory for quick clips. Change the duration and folder in Broadcast setup."}
          </Text>
          {active && (
            <Button
              variant="primary"
              size="small"
              disabled={disabled}
              onClick={() => void run("save")}
            >
              Save replay
            </Button>
          )}
          <Button
            size="small"
            disabled={disabled}
            onClick={() => void run(active ? "stop" : "start")}
          >
            {active ? "Stop replay buffer" : "Start replay buffer"}
          </Button>
          {notice === "failed" && error && (
            <Text as="p" tone="danger" role="alert">
              {error}
            </Text>
          )}
          {notice === "requested" && active && (
            <Text as="output" size="small">
              Save requested. Check your recording folder.
            </Text>
          )}
        </div>
      </PopoverPanel>
    </Popover>
  );
}

function reading(snapshot: Snapshot, provider: AccountProvider, key: string) {
  const value = snapshot.metrics?.metrics[`${provider}.${key}`];
  return value?.status === "fresh" ? value.value : undefined;
}
function ChannelSummary({
  editor,
  account,
  open,
  onOpenChange,
  snapshot,
  request,
  online,
  onConnections,
}: {
  editor: StreamDetailsEditor;
  account: AccountConnection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: Snapshot;
  request: Request;
  online: boolean;
  onConnections: () => void;
}) {
  const viewers = reading(snapshot, account.provider, "viewers");
  const live = reading(snapshot, account.provider, "is_live");
  const label = accountBroadcastLabel(account, snapshot.multistream, live);
  return (
    <div {...stylex.props(styles.account)}>
      <StreamDetails
        nested={!!snapshot.multistream}
        editor={editor}
        key={`${account.provider}:${account.accountId}:${account.connectedAt}`}
        open={open}
        onOpenChange={onOpenChange}
        account={account}
        title={reading(snapshot, account.provider, "title")}
        request={request}
        online={online}
        onConnections={onConnections}
      >
        <span {...stylex.props(styles.accountTop)}>
          <span {...stylex.props(styles.accountIcon)}>
            <PlatformIcon platform={account.provider} />
          </span>
          <strong
            {...stylex.props(styles.accountName)}
            title={account.displayName ?? platformNames[account.provider]}
          >
            {account.displayName ?? platformNames[account.provider]}
          </strong>
          <span
            {...stylex.props(
              styles.accountStatus,
              label === "Live" && styles.live,
            )}
          >
            <BroadcastStatusLabel label={label} />
          </span>
          <span
            {...stylex.props(styles.viewers)}
            title={`${platformNames[account.provider]} viewers`}
          >
            <Eye size={12} />
            {typeof viewers === "number" ? viewers.toLocaleString() : "—"}
          </span>
        </span>
      </StreamDetails>
    </div>
  );
}
const styles = stylex.create({
  root: {
    flex: 1,
    containerType: "inline-size",
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    paddingBlock: "0 10px",
    paddingInline: { default: space.xl, "@media (max-width: 980px)": space.lg },
    gap: space.md,
    overflowY: "auto",
    fontSize: type.body,
  },
  toolbar: {
    paddingInlineStart: space.md,
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
    gap: space.xs,
    minHeight: 40,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    position: { default: "relative", "@media (max-width: 980px)": "sticky" },
    top: 0,
    zIndex: 2,
    backgroundColor: colors["--bg"],
    flexWrap: "wrap",
    paddingBlock: { default: 0, "@media (max-width: 980px)": space.md },
  },
  live: { color: colors["--danger"] },
  health: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    color: colors["--muted"],
    fontSize: type.caption,
    paddingInlineStart: 0,
    fontVariantNumeric: "tabular-nums",
  },
  secondaryHealth: {
    display: { default: "inline", "@container (max-width: 905px)": "none" },
  },
  timer: { display: "flex", alignItems: "center", gap: space.xs },
  broadcastControls: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    marginInlineStart: "auto",
    flexShrink: 0,
  },
  error: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    paddingBlock: space.xs,
    paddingInline: space.md,
    backgroundColor: colors["--raised"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    fontSize: type.label,
  },
  accounts: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.md,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    paddingBottom: space.xs,
  },
  account: { flex: "1 1 160px", minWidth: 0, position: "relative" },
  accountTop: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    flexWrap: "nowrap",
    minWidth: 0,
  },
  accountIcon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 22,
    height: 20,
    flexShrink: 0,
  },
  accountName: {
    minWidth: 0,
    flex: 1,
    fontSize: type.body,
    fontWeight: 550,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  accountStatus: {
    flexShrink: 0,
    color: colors["--muted"],
    fontSize: type.caption,
  },
  viewers: {
    marginInlineStart: "auto",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    color: colors["--text"],
    fontSize: type.caption,
    fontVariantNumeric: "tabular-nums",
  },
  area: {
    containerType: "size",
    flex: 1,
    minWidth: 0,
    minHeight: 460,
  },
  workspace: {
    display: "grid",
    height: "100%",
    gridTemplateColumns:
      "minmax(390px, min(62%, 100% - 310px, calc((100cqh - 245px) * 2.34))) minmax(300px, 1fr)",
    gridTemplateRows: "minmax(0, 1fr) minmax(200px, 28%)",
    gap: space.md,
    "@container (max-width: 700px)": {
      height: "auto",
      gridTemplateColumns: "minmax(0,1fr)",
      gridTemplateRows: "max(530px, 82cqw) 430px 230px",
    },
  },
  program: {
    gridColumn: 1,
    gridRow: { default: "1 / 3", "@container (max-width: 700px)": "1" },
    containerType: "inline-size",
  },
  summary: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    paddingBlock: space.md,
    paddingInline: space.lg,
  },
  metric: {
    display: "flex",
    justifyContent: "space-between",
    gap: space.lg,
    fontVariantNumeric: "tabular-nums",
  },
  scenes: { paddingBlock: "0 4px", paddingInline: 0 },
  scene: { minHeight: 28, paddingBlock: space.xs, paddingInline: 0, gap: 2 },
  sceneIndex: {
    fontSize: type.caption,
    fontVariantNumeric: "tabular-nums",
    width: 24,
    textAlign: "center",
  },
  onAir: { color: colors["--accent"] },
  empty: {
    fontSize: type.label,
    color: colors["--muted"],
    marginBlock: 0,
    marginInline: 0,
    paddingBlock: "6px 16px",
    paddingInline: space.lg,
  },
});
