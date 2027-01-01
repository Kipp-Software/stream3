import * as stylex from "@stylexjs/stylex";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Bot,
  Cable,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Monitor,
  PanelsTopLeft,
  Pin,
  Plus,
  Radio,
  Settings2,
  Workflow,
  TvMinimalPlay,
} from "lucide-react";
import { platformNames, type Snapshot } from "@stream3/contracts";
import banner from "../../../../brand/ink/social/stream3-banner-1500x500-ink.svg";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { ListItemButton } from "../ui/ListItemButton";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/Menu";
import { PlatformIcon } from "../ui/PlatformIcon";
import { StepProgress } from "../ui/Progress";
import { Text } from "../ui/Text";
import { colors, space, shape, type } from "../ui/tokens.stylex";
import { useCaptureAccess } from "../connections/useCaptureAccess";
import type { Stream3Client } from "@stream3/client";
import type { ConnectionTarget } from "../connections/ConnectionsPage";
import type { DestinationTarget } from "../live/BroadcastDestinations";
import {
  accountStatus,
  providers,
  setupState,
  setupStorageKey,
  shouldGuideSetup,
  type SetupState,
} from "./setup";
import { WorkspaceChooser } from "./WorkspaceChooser";
import type { WorkspaceControls } from "./preferences";

type HomeProps = WorkspaceControls & {
  client?: Stream3Client | null;
  state: SetupState & Pick<Snapshot, "overlays" | "hostId">;
  online: boolean;
  busy: boolean;
  onConnect: (target: ConnectionTarget) => void;
  onLive: () => void;
  onAutomations: () => void;
  onDestinations: (target: DestinationTarget) => void;
  onOverlays: () => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
};

const firstSource =
  "Add a camera, screen, microphone or overlay. Allow access only to what you use.";
function CaptureSummary({ client }: { client: Stream3Client }) {
  const { access, error } = useCaptureAccess(client);
  if (error) return "Open Capture & devices to check permissions again.";
  if (!access) return firstSource;
  const blocked = (["screen", "camera", "microphone"] as const)
    .filter(
      (kind) => access[kind] === "denied" || access[kind] === "restricted",
    )
    .map((kind) => (kind === "screen" ? "screen capture" : kind));
  if (blocked.length) {
    return (
      <Text tone="warning">
        Access blocked for {new Intl.ListFormat("en").format(blocked)}. Check
        the devices you need.
      </Text>
    );
  }
  return firstSource;
}

export function Home(props: HomeProps) {
  const { preferences, onPreferences, onLive, onAutomations, onConnect } =
    props;
  const [editing, setEditing] = useState(false);
  const welcome = preferences === null;
  const choosing = welcome || editing;
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const focus = useRef<"heading" | "opener" | null>(null);
  useLayoutEffect(() => {
    if (focus.current === "heading") heading.current?.focus();
    if (focus.current === "opener") opener.current?.focus();
    focus.current = null;
  }, [choosing]);
  function closeChooser() {
    focus.current = welcome ? "heading" : "opener";
    setEditing(false);
  }
  const native = preferences?.includes("native")
    ? setupState(props.state)
    : null;
  const all = preferences?.length === 0;
  const automations = all || preferences?.includes("automations");
  return (
    <div {...stylex.props(styles.page)}>
      <div {...stylex.props(styles.document)}>
        {choosing ? (
          <>
            <header {...stylex.props(styles.cover)}>
              <div {...stylex.props(styles.motif)} aria-hidden="true">
                <img
                  src={banner}
                  alt=""
                  draggable={false}
                  {...stylex.props(styles.art)}
                />
              </div>
              <h1 ref={heading} tabIndex={-1} {...stylex.props(styles.heading)}>
                {welcome ? "Welcome to stream3" : "Workspace choices"}
              </h1>
            </header>
            <section
              aria-label="Personalize your workspace"
              {...stylex.props(styles.choices)}
            >
              <div>
                <h2 {...stylex.props(styles.subheading)}>
                  What would you like to do?
                </h2>
                <Text tone="muted">
                  Choose any combination to personalize Home and your sidebar.
                  You can change these choices in Settings.
                </Text>
              </div>
              <WorkspaceChooser
                preferences={preferences}
                welcome={welcome}
                onCancel={welcome ? undefined : closeChooser}
                onPreferences={(next) => {
                  if (!onPreferences(next)) return false;
                  closeChooser();
                  return true;
                }}
              />
            </section>
          </>
        ) : (
          <>
            <header {...stylex.props(styles.bar)}>
              <h1 ref={heading} tabIndex={-1} {...stylex.props(styles.heading)}>
                Home
              </h1>
              <ActionGroup>
                <Button
                  ref={opener}
                  variant="quiet"
                  onClick={() => {
                    focus.current = "heading";
                    setEditing(true);
                  }}
                >
                  <Settings2 size={15} /> Edit choices
                </Button>
                {(native || all) && (
                  <Button
                    variant={
                      all || (props.online && native?.completed === 2)
                        ? "primary"
                        : "secondary"
                    }
                    onClick={onLive}
                  >
                    <Radio size={15} /> Open Live
                  </Button>
                )}
              </ActionGroup>
            </header>
            {native && <NativeSetup {...props} summary={native} />}
            {(all || preferences.includes("obs-studio")) && (
              <Task
                title="OBS Studio"
                icon={<Cable size={19} />}
                detail={
                  all
                    ? "If you use OBS Studio, you can control it from automations."
                    : "Connect OBS Studio, then choose it in automation triggers and actions."
                }
              >
                <ActionGroup>
                  <Button
                    variant={all || native ? "secondary" : "primary"}
                    onClick={() => onConnect({ id: "obs-studio" })}
                  >
                    OBS Studio connections <ArrowRight size={14} />
                  </Button>
                  {!automations && (
                    <Button variant="secondary" onClick={onAutomations}>
                      Open automations <ArrowRight size={14} />
                    </Button>
                  )}
                </ActionGroup>
              </Task>
            )}
            {automations && (
              <Task
                title="Automations"
                icon={<Workflow size={19} />}
                detail="Start with a recipe or create an action and preview its steps."
              >
                <Button
                  variant={preferences.length === 1 ? "primary" : "secondary"}
                  onClick={onAutomations}
                >
                  Open automations <ArrowRight size={14} />
                </Button>
              </Task>
            )}
            {(all || preferences.includes("overlays")) && (
              <OverlayDesigns {...props} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function NativeSetup({
  summary,
  client,
  state,
  online,
  onConnect,
  onDestinations,
}: HomeProps & { summary: ReturnType<typeof setupState> }) {
  const {
    channels,
    connectedBots,
    bots,
    sourceCount,
    destinations,
    destinationComplete,
    completed,
    destinationIssue,
  } = summary;
  const overlayOnly =
    sourceCount > 0 && state.obs.overlaySources?.length === sourceCount;
  const managedDestinations =
    channels.length > 0 ||
    !!state.multistream?.config.destinations.length ||
    (state.multistream && state.multistream.session.state !== "idle");
  const storageKey = setupStorageKey(state.hostId);
  const [setup, setSetup] = useState(() =>
    shouldGuideSetup(storageKey, completed),
  );
  function showSetup(show: boolean) {
    localStorage.setItem(storageKey, show ? "show" : "done");
    setSetup(show);
  }
  const channelLabel = channels
    .map((item) => item.displayName || platformNames[item.provider])
    .join(", ");
  const botLabel = connectedBots
    .map((item) => item.displayName || platformNames[item.provider])
    .join(", ");
  const channelIssue = state.accounts?.find(
    (item) => item.status !== "disconnected",
  );
  const sharedChannelError =
    channelIssue?.status === "error" &&
    state.accounts?.length === providers.length &&
    state.accounts.every(
      (account) =>
        account.status === "error" && account.error === channelIssue.error,
    );
  const matchingBot = channels
    .map(({ provider }) => bots[provider])
    .find((bot) => bot && bot.status !== "disconnected");
  function accounts(role: "channel" | "bot", label: string) {
    return (
      <Menu>
        <MenuTrigger render={<Button variant="secondary" />}>
          {label} <ChevronDown size={14} />
        </MenuTrigger>
        <MenuPopup
          label={role === "bot" ? "Chat bot provider" : "Channel provider"}
          width={280}
        >
          {providers.map((id) => {
            const account =
              role === "bot"
                ? bots[id]
                : state.accounts?.find((item) => item.provider === id);
            return (
              <MenuItem key={id} onClick={() => onConnect({ id, role })}>
                <PlatformIcon decorative size={16} platform={id} />
                {platformNames[id]}
                <span {...stylex.props(styles.menuStatus)}>
                  {online ? accountStatus(account, role) : "Offline"}
                </span>
              </MenuItem>
            );
          })}
        </MenuPopup>
      </Menu>
    );
  }
  return (
    <section aria-label="Stream setup" {...stylex.props(styles.setup)}>
      {setup && (
        <header {...stylex.props(styles.guide)}>
          <h2 {...stylex.props(styles.subheading)}>Set up your stream</h2>
          <Text tone="muted">
            For recording alone, you can skip the broadcast destination.
          </Text>
          <output {...stylex.props(styles.progress)}>
            <StepProgress
              label="Stream setup"
              max={2}
              value={online ? completed : null}
              status={
                !online ? "Checking setup…" : completed + " of 2 steps complete"
              }
            />
          </output>
        </header>
      )}

      <Task
        title="Capture & devices"
        icon={<Monitor size={19} />}
        done={online && sourceCount > 0}
        detail={
          !online ? (
            "Checking sources…"
          ) : state.obs.error ? (
            "Open Capture & devices to check the production engine."
          ) : !state.obs.connected ? (
            "Open Live or set up sources to start the production engine."
          ) : state.obs.sourceCount === undefined ? (
            "Preparing your sources…"
          ) : overlayOnly ? (
            (sourceCount === 1
              ? "1 overlay added. "
              : sourceCount + " overlays added. ") +
            "A camera and microphone are optional."
          ) : sourceCount > 0 ? (
            (sourceCount === 1
              ? "1 source added. "
              : sourceCount + " sources added. ") +
            "Check the signal and scene visibility before going live."
          ) : client ? (
            <CaptureSummary client={client} key={state.obs.connectionToken} />
          ) : (
            firstSource
          )
        }
      >
        <Button
          variant={setup && online && !sourceCount ? "primary" : "secondary"}
          onClick={() => onConnect({ id: "obs" })}
        >
          {online && state.obs.error
            ? "Check engine"
            : !sourceCount
              ? "Set up sources"
              : overlayOnly
                ? "Review sources"
                : "Test devices"}{" "}
          <ArrowRight size={14} />
        </Button>
      </Task>
      <Task
        title="Broadcast destination"
        icon={<TvMinimalPlay size={19} />}
        done={online && destinationComplete}
        detail={
          !online
            ? "Checking destinations…"
            : destinationIssue ||
              (destinationComplete
                ? destinations.map((item) => item.name).join(", ") +
                  " · Review before going live."
                : channelLabel
                  ? "Select a destination in Live for " + channelLabel + "."
                  : managedDestinations
                    ? "Choose where you want to stream."
                    : sharedChannelError
                      ? "Channel sign-in needs attention. Choose a platform for details."
                      : channelIssue
                        ? platformNames[channelIssue.provider] +
                          " · " +
                          accountStatus(channelIssue, "channel")
                        : "Sign in with a streaming account or use a stream key.")
        }
      >
        <ActionGroup>
          {setup && !managedDestinations
            ? providers.map((id) => (
                <Button
                  key={id}
                  variant="secondary"
                  onClick={() => onConnect({ id, role: "channel" })}
                >
                  <PlatformIcon decorative platform={id} size={15} />{" "}
                  {platformNames[id]}
                </Button>
              ))
            : accounts(
                "channel",
                channels.length ? "Manage channels" : "Add channel",
              )}
          {state.multistream && (
            <Button
              variant={
                setup &&
                sourceCount > 0 &&
                managedDestinations &&
                !destinationComplete
                  ? "primary"
                  : "secondary"
              }
              disabled={!online}
              onClick={() =>
                onDestinations(managedDestinations ? "choose" : "manual")
              }
            >
              {destinationComplete
                ? "Review destinations"
                : managedDestinations
                  ? "Choose destinations"
                  : "Stream key"}
              <ArrowRight size={14} />
            </Button>
          )}
        </ActionGroup>
      </Task>
      <Task
        title="Chat bot"
        optional
        icon={<Bot size={19} />}
        done={online && connectedBots.length > 0}
        detail={
          !online
            ? "Checking chat bots…"
            : botLabel ||
              (matchingBot
                ? accountStatus(matchingBot, "bot")
                : "Send automated replies from a separate account.")
        }
      >
        {channels.length === 1 ? (
          <Button
            variant="secondary"
            onClick={() => onConnect({ id: channels[0].provider, role: "bot" })}
          >
            <PlatformIcon decorative platform={channels[0].provider} />
            {connectedBots.length ? "Manage bot" : "Add bot"}{" "}
            <ArrowRight size={14} />
          </Button>
        ) : (
          accounts("bot", connectedBots.length ? "Manage bots" : "Add bot")
        )}
      </Task>
      <div {...stylex.props(styles.actions)}>
        {setup ? (
          <Button size="small" variant="quiet" onClick={() => showSetup(false)}>
            {online && completed === 2 ? (
              <>
                <Check size={14} /> Finish setup
              </>
            ) : (
              "Skip setup"
            )}
          </Button>
        ) : (
          <Button size="small" variant="quiet" onClick={() => showSetup(true)}>
            Review setup
          </Button>
        )}
      </div>
    </section>
  );
}

function OverlayDesigns({
  state,
  online,
  busy,
  onOverlays,
  onOpen,
  onCreate,
  preferences,
}: HomeProps) {
  const designs = state.overlays
    .filter((item) => !item.trashed && !item.archived)
    .slice(0, 4);
  return (
    <section aria-label="Overlay designs" {...stylex.props(styles.designs)}>
      <div {...stylex.props(styles.bar)}>
        <h2 {...stylex.props(styles.subheading)}>Overlays</h2>
        <Button
          size="small"
          variant={preferences?.length === 1 ? "primary" : "secondary"}
          disabled={!online || busy}
          onClick={onCreate}
        >
          <Plus size={14} /> New overlay
        </Button>
      </div>
      {preferences?.includes("overlays") &&
      (!preferences.includes("native") ||
        preferences.includes("obs-studio")) ? (
        <Text as="p" tone="muted">
          For OBS Studio, publish your overlay and choose{" "}
          <strong>Use in OBS</strong> to copy the browser source URL.
        </Text>
      ) : !designs.length ? (
        <Text as="p" tone="muted">
          Design your graphics here and publish them when you’re ready.
        </Text>
      ) : null}
      {designs.map((item) => (
        <ListItemButton
          key={item.id}
          title={<span title={item.name}>{item.name}</span>}
          leading={
            item.pinned ? <Pin size={16} /> : <PanelsTopLeft size={16} />
          }
          trailing={
            <span {...stylex.props(styles.trailing)}>
              {item.publishedVersion
                ? `Published v${item.publishedVersion}`
                : "Unpublished"}{" "}
              <ChevronRight size={14} />
            </span>
          }
          onClick={() => onOpen(item.id)}
          disabled={!online || busy}
        />
      ))}
      <Button variant="quiet" size="small" onClick={onOverlays}>
        View all overlays <ArrowRight size={13} />
      </Button>
    </section>
  );
}

function Task({
  title,
  icon,
  done,
  optional,
  detail,
  children,
}: {
  title: string;
  icon: ReactNode;
  done?: boolean;
  optional?: boolean;
  detail: ReactNode;
  children: ReactNode;
}) {
  return (
    <div {...stylex.props(styles.task)}>
      <span {...stylex.props(styles.icon, done && styles.done)}>
        {done ? <CircleCheck size={19} aria-label="Complete" /> : icon}
      </span>
      <div {...stylex.props(styles.taskText)}>
        <h2 {...stylex.props(styles.taskTitle)}>
          {title}
          {optional && (
            <Text tone="muted" size="small">
              Optional
            </Text>
          )}
        </h2>
        <Text tone="muted">{detail}</Text>
      </div>
      <div {...stylex.props(styles.taskAction)}>{children}</div>
    </div>
  );
}

const styles = stylex.create({
  page: {
    overflowY: "auto",
    flex: 1,
    minHeight: 0,
    paddingInline: "clamp(20px, 5vw, 80px)",
    paddingBlock: "clamp(28px, 7vh, 74px) 36px",
  },
  document: {
    maxWidth: 800,
    marginInline: "auto",
    containerType: "inline-size",
  },
  cover: {
    position: "relative",
    isolation: "isolate",
    overflow: "hidden",
    borderRadius: shape.popup,
    backgroundColor: "#1b211c",
    color: "#f5f4ed",
    paddingInline: "clamp(20px, 4cqw, 36px)",
    paddingBlock: 30,
  },
  motif: {
    position: "absolute",
    zIndex: -1,
    top: 0,
    right: 0,
    height: "100%",
    aspectRatio: "1 / 1",
    overflow: "hidden",
    transform: "scaleX(-1)",
    display: { default: "block", "@container (max-width: 440px)": "none" },
  },
  art: { height: "100%", width: "auto", maxWidth: "none" },
  heading: {
    fontSize: 26,
    fontWeight: 610,
    lineHeight: 1.3,
    letterSpacing: -0.8,
  },
  progress: {
    display: "flex",
    alignItems: "center",
    gap: space.lg,
    marginTop: space.lg,
    fontSize: type.body,
  },
  bar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: space.md,
    gap: space.md,
    flexWrap: "wrap",
  },
  setup: { marginTop: space.lg },
  guide: {
    backgroundColor: colors["--raised"],
    borderRadius: shape.panel,
    paddingBlock: space.xl,
    paddingInline: space.section,
  },
  choices: {
    display: "flex",
    flexDirection: "column",
    marginTop: space.section,
    gap: space.lg,
  },
  designs: { marginTop: space.section },
  task: {
    display: "flex",
    alignItems: "center",
    gap: space.xl,
    paddingBlock: space.section,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    flexWrap: "wrap",
  },
  icon: {
    display: "grid",
    placeItems: "center",
    width: 38,
    height: 38,
    color: colors["--muted"],
    backgroundColor: colors["--raised"],
    borderRadius: shape.panel,
  },
  done: {
    color: colors["--success"],
    backgroundColor: `color-mix(in srgb, ${colors["--success"]} 9%, transparent)`,
  },
  taskText: { flex: "1 1 220px", minWidth: 0, overflowWrap: "anywhere" },
  taskTitle: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    fontWeight: 560,
    fontSize: type.title,
    marginBottom: 2,
  },
  taskAction: {
    "@container (max-width: 672px)": { width: "100%", paddingInlineStart: 54 },
  },
  menuStatus: {
    marginInlineStart: "auto",
    fontSize: type.label,
    color: colors["--muted"],
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    maxWidth: 150,
  },
  actions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: space.lg,
    marginBottom: space.lg,
  },
  subheading: {
    marginBottom: space.xs,
    fontSize: 16,
    fontWeight: 560,
    letterSpacing: -0.35,
  },
  trailing: {
    display: "inline-flex",
    gap: space.md,
    alignItems: "center",
    fontSize: type.label,
  },
});
