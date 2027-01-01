import { TwitchPyramids } from "./TwitchPyramids";
import { TwitchNotificationMetadata } from "./TwitchNotificationMetadata";
import { TwitchSubCounter } from "./TwitchSubCounter";
import { YoutubeBroadcastMonitoring } from "./YoutubeBroadcastMonitoring";
import { YoutubeSubscriberObserver } from "./YoutubeSubscriberObserver";
import { UserHistory } from "./UserHistory";
import { RewardCounters } from "./RewardCounters";
import { RewardGroups } from "./RewardGroups";
import { TwitchRewardBaselines } from "./TwitchRewardBaselines";
import { TwitchModeratorRestorations } from "./TwitchModeratorRestorations";
import { ObsManagedImages } from "./ObsManagedImages";
import { FirstWordsHistory } from "./FirstWordsHistory";
import { KickModerationInbox } from "./KickModerationInbox";
import { TwitchUpcomingAds } from "./TwitchUpcomingAds";
import { TwitchOperationalIntake } from "./TwitchOperationalIntake";
import { useCaptureDevices } from "./CaptureDevices";
import { sourceInventoryCount } from "../live/model";
import { ObsAutomationIntake } from "./ObsAutomationIntake";
import { useLayoutEffect, useRef, useState, type ComponentType } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  ArrowLeft,
  ChevronRight,
  CircleAlert,
  Monitor,
  Check,
  PanelsTopLeft,
} from "lucide-react";
import {
  connectionPages,
  connectionTools,
  type ConnectionPage,
  type ConnectionTool,
} from "./destinations";
import QRCode from "qrcode";
import {
  overlayHasObsSources,
  canBroadcast,
  type AccountConnection,
  type ApiAction,
  type Snapshot,
} from "@stream3/contracts";
import { PlatformAccounts, PhoneRemote } from "./Connections";
import { SourceConnections } from "../editor/MetricsPanel";
import { ContentSection } from "../ui/ContentSection";
import { DeferredWorkspace } from "../ui/DeferredWorkspace";
import { ListItemButton } from "../ui/ListItemButton";
import { integrationStyles as layout } from "../ui/integration.styles";
import { Fieldset } from "../ui/Fieldset";
import { Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Text } from "../ui/Text";
import { Status } from "../ui/Status";
import { colors, space } from "../ui/tokens.stylex";
import { copyText } from "../clipboard";
import type { Stream3Client } from "@stream3/client";
import { NativeConnections } from "./NativeConnections";
import { useHostSelector, type useHostState } from "../state/useHostState";
import { selectHostMetrics } from "../state/host-projection";

export type ConnectionTarget = {
  id: ConnectionPage["id"];
  role?: "bot" | "channel";
  tool?: ConnectionTool["id"];
};

const toolViews: Record<
  ConnectionTool["id"],
  ComponentType<{
    client: Stream3Client;
    active: boolean;
    accounts: AccountConnection[];
  }>
> = {
  images: ObsManagedImages,
  "obs-intake": ObsAutomationIntake,
  intake: TwitchOperationalIntake,
  notifications: TwitchNotificationMetadata,
  ads: TwitchUpcomingAds,
  subcounter: TwitchSubCounter,
  pyramids: TwitchPyramids,
  baselines: TwitchRewardBaselines,
  "history-twitch": (props) => <UserHistory {...props} provider="twitch" />,
  restorations: TwitchModeratorRestorations,
  broadcast: YoutubeBroadcastMonitoring,
  subscribers: YoutubeSubscriberObserver,
  "history-youtube": (props) => <UserHistory {...props} provider="youtube" />,
  moderation: KickModerationInbox,
  "history-kick": (props) => <UserHistory {...props} provider="kick" />,
  counters: RewardCounters,
  groups: RewardGroups,
  firstwords: FirstWordsHistory,
};
const channelPages = connectionPages.filter(
  (page) => page.group === "Channels",
);
const nameOf = (id: ConnectionPage["id"]) =>
  connectionPages.find((page) => page.id === id)!.name;

function navigationStatus(page: ConnectionPage, state: Snapshot) {
  if (page.group === "Channels") {
    const channel = state.accounts?.find(
      (account) => account.provider === page.id,
    );
    const bot = state[`${page.id}Bot`];
    if (channel?.status === "authorizing" || bot?.status === "authorizing")
      return <Status>Signing in</Status>;
    if (
      (channel?.status === "connected" && !canBroadcast(channel)) ||
      [channel, bot].some(
        (item) =>
          item?.status === "error" ||
          item?.status === "auth-required" ||
          item?.eventError,
      )
    ) {
      return (
        <Status tone="danger">
          <CircleAlert size={13} aria-label="Needs attention" />
        </Status>
      );
    }
    if (channel?.status === "connected")
      return (
        <Status tone="success">
          <Check size={14} aria-label="Connected" />
        </Status>
      );
  }
  if (page.id === "obs" && (sourceInventoryCount(state.obs) ?? 0) > 0)
    return (
      <Status tone="success">
        <Check size={14} aria-label="Sources added" />
      </Status>
    );
  if (page.id === "remote" && state.remote.enabled && state.remote.entitled)
    return (
      <Status tone="success">
        <Check size={14} aria-label="Enabled" />
      </Status>
    );
}

export function ConnectionsPage({
  state,
  runtime,
  client,
  active,
  busy,
  fresh = true,
  initialPage = "obs",
  target,
  action,
  onOutput,
  onUseInObs,
  setError,
  setNotice,
}: {
  state: Snapshot;
  runtime: ReturnType<typeof useHostState>["runtime"];
  client: Stream3Client | null;
  active: boolean;
  busy: boolean;
  fresh?: boolean;
  initialPage?: ConnectionPage["id"];
  target?: ConnectionTarget | null;
  action: ApiAction;
  onOutput: (id: string) => void;
  onUseInObs: (id: string) => void;
  setError: (message: string) => void;
  setNotice: (message: string) => void;
}) {
  const [view, setView] = useState<ConnectionPage["id"] | ConnectionTool>(
    initialPage,
  );
  const selected = typeof view === "string" ? view : view.owner;
  const capture = useCaptureDevices({
    client,
    active: active && view === "obs",
    obs: state.obs,
    disabled: busy,
    fresh,
  });
  const service = connectionPages.some(
    (page) => page.group === "Services" && page.id === view,
  );
  const selectedTools = client
    ? connectionTools.filter((tool) => tool.owner === selected)
    : [];
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const words = term.split(/\s+/);
  const matches = (...names: string[]) => {
    const searchText = names.join(" ").toLowerCase();
    return words.every((word) => searchText.includes(word));
  };
  const pages = connectionPages.filter((page) =>
    matches(
      page.name,
      page.group,
      page.group === "Channels" ? "bot broadcast account" : "",
      page.id === "obs-studio" ? "external websocket automation" : "",
      page.id === "obs"
        ? "permissions production engine camera microphone screen"
        : "",
    ),
  );
  const results =
    client && term
      ? connectionTools.filter((tool) => matches(nameOf(tool.owner), tool.name))
      : [];
  const detail = useRef<HTMLFieldSetElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const restore = useRef<HTMLButtonElement | null>(null);
  const [appliedTarget, setAppliedTarget] = useState<typeof target>(null);
  if (active && target && target !== appliedTarget) {
    setAppliedTarget(target);
    const tool = connectionTools.find(
      (entry) => entry.id === target.tool && entry.owner === target.id,
    );
    setView(tool ?? target.id);
    setQuery("");
  }
  useLayoutEffect(() => {
    if (detail.current) detail.current.scrollTop = 0;
    if (typeof view !== "string") back.current?.focus();
    else restore.current?.focus();
    restore.current = null;
  }, [view]);
  useLayoutEffect(() => {
    if (!appliedTarget) return;
    opener.current = null;
    if (back.current) {
      back.current.focus();
      return;
    }
    const { id, role } = appliedTarget;
    const bot = role === "bot" && channelPages.some((page) => page.id === id);
    const heading = detail.current?.querySelector<HTMLElement>(
      `[data-connection-heading="${id}${bot ? "-bot" : ""}"]`,
    );
    heading?.focus();
  }, [appliedTarget]);
  function openTool(tool: ConnectionTool, button: HTMLButtonElement) {
    opener.current = button;
    if (view === tool) back.current?.focus();
    else setView(tool);
  }
  const [pairing, setPairing] = useState(false);
  const pairingInFlight = useRef(false);
  const [pair, setPair] = useState<{
    code: string;
    expires: number;
    url: string;
    qr: string;
  } | null>(null);
  async function createPair() {
    if (pairingInFlight.current) return;
    pairingInFlight.current = true;
    setPairing(true);
    try {
      const p = await action("Pairing", "/api/remote/pair", {});
      if (p) {
        const uri = `stream3://pair?url=${encodeURIComponent(p.url)}&code=${p.code}`;
        setPair({
          ...p,
          qr: await QRCode.toDataURL(uri, {
            width: 220,
            margin: 2,
            color: { dark: "#18181b", light: "#ffffff" },
          }),
        });
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not create pairing code",
      );
    } finally {
      pairingInFlight.current = false;
      setPairing(false);
    }
  }

  return (
    <div
      hidden={!active}
      {...stylex.props(documentStyles.page, !active && documentStyles.hidden)}
    >
      <header {...stylex.props(layout.header)}>
        <h1 {...stylex.props(layout.title)}>Connections</h1>
      </header>
      <div {...stylex.props(layout.body)}>
        <aside
          {...stylex.props(layout.library)}
          aria-label="Connection navigation"
        >
          <div {...stylex.props(layout.search)}>
            <Input
              aria-label="Search connections and tools"
              placeholder="Search connections and tools…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.stopPropagation();
                  setQuery("");
                }
              }}
            />
          </div>
          <div {...stylex.props(layout.list)}>
            {["Studio", "Channels", "Services", "Tools"].map((group) => {
              const entries = pages.filter((item) => item.group === group);
              return (
                entries.length > 0 && (
                  <div key={group} {...stylex.props(documentStyles.group)}>
                    <Text
                      size="small"
                      tone="muted"
                      xstyle={documentStyles.groupTitle}
                    >
                      {group}
                    </Text>
                    {entries.map((item) => (
                      <ListItemButton
                        key={item.id}
                        title={item.name}
                        aria-label={item.name}
                        leading={<item.icon size={16} aria-hidden="true" />}
                        trailing={fresh && navigationStatus(item, state)}
                        selected={selected === item.id}
                        aria-pressed={selected === item.id}
                        onClick={() => setView(item.id)}
                      />
                    ))}
                  </div>
                )
              );
            })}
            {results.length > 0 && (
              <div {...stylex.props(documentStyles.group)}>
                <Text
                  size="small"
                  tone="muted"
                  xstyle={documentStyles.groupTitle}
                >
                  Tool matches
                </Text>
                {results.map((tool) => (
                  <ListItemButton
                    key={tool.id}
                    title={tool.name}
                    description={nameOf(tool.owner)}
                    leading={<tool.icon size={16} aria-hidden="true" />}
                    selected={view === tool}
                    aria-pressed={view === tool}
                    onClick={(event) => openTool(tool, event.currentTarget)}
                  />
                ))}
              </div>
            )}
            {!pages.length && !results.length && (
              <Text as="output" tone="muted" xstyle={documentStyles.groupTitle}>
                No matches.
              </Text>
            )}
          </div>
        </aside>
        <Fieldset
          ref={detail}
          aria-label="Selected connection"
          disabled={!fresh}
          xstyle={[layout.detail, documentStyles.controls]}
        >
          {!fresh && (
            <Text as="output" paragraph tone="warning">
              Reconnecting to the host…
            </Text>
          )}
          <div {...stylex.props(layout.content)}>
            {channelPages.map(({ id }) => (
              <div key={id} hidden={view !== id}>
                <PlatformAccounts
                  provider={id}
                  accounts={state.accounts}
                  twitchBot={state.twitchBot}
                  kickBot={state.kickBot}
                  youtubeBot={state.youtubeBot}
                  run={action}
                  disabled={busy}
                />
              </div>
            ))}
            <div hidden={view !== "obs"}>
              <header {...stylex.props(layout.row)}>
                <h2
                  ref={capture.heading}
                  tabIndex={-1}
                  data-connection-heading="obs"
                  {...stylex.props(layout.title, layout.focusTarget)}
                >
                  Capture &amp; devices
                </h2>
                <Status
                  as="output"
                  tone={fresh && state.obs.connected ? "success" : "muted"}
                >
                  {fresh && state.obs.connected && (
                    <Check size={13} aria-hidden="true" />
                  )}
                  {fresh
                    ? state.obs.connected
                      ? "Engine running"
                      : state.obs.error
                        ? "Engine offline"
                        : "Engine idle"
                    : "Waiting for Studio…"}
                </Status>
              </header>
              {capture.panel}
              <ContentSection title="Overlay output">
                <Text tone="muted">{state.overlay.name}</Text>
                {state.output.published &&
                  overlayHasObsSources(state.output.published) && (
                    <Text tone="muted" size="small">
                      OBS receives graphics only. Built-in scenes can include
                      capture sources.
                    </Text>
                  )}
                <ActionGroup>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onUseInObs(state.overlay.id)}
                  >
                    <PanelsTopLeft size={14} aria-hidden="true" /> Use in OBS
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      onOutput(state.overlay.id);
                    }}
                  >
                    <Monitor size={14} aria-hidden="true" /> Built-in scene
                    output
                  </Button>
                </ActionGroup>
              </ContentSection>
            </div>
            <div hidden={view !== "remote"}>
              <PhoneRemote
                remote={state.remote}
                devices={state.devices}
                pair={pair}
                disabled={!!busy}
                run={action}
                pairing={pairing}
                onPair={createPair}
                onDismissPair={() => setPair(null)}
                onCopyPair={async () => {
                  if (!pair) return;
                  try {
                    await copyText(
                      `stream3://pair?url=${encodeURIComponent(pair.url)}&code=${pair.code}`,
                    );
                    setNotice("Pairing link copied");
                  } catch {
                    setError("Could not copy pairing link");
                  }
                }}
              />
            </div>
            <section
              hidden={view !== "sources"}
              tabIndex={-1}
              aria-label={nameOf("sources")}
              data-connection-heading="sources"
              {...stylex.props(layout.focusTarget)}
            >
              <ConnectedSourceConnections
                runtime={runtime}
                run={action}
                disabled={busy}
              />
            </section>
            {client && (
              <section
                hidden={!service}
                tabIndex={-1}
                aria-label={nameOf(selected)}
                data-connection-heading={service ? selected : undefined}
                {...stylex.props(layout.focusTarget)}
              >
                <NativeConnections
                  client={client}
                  active={active && fresh && service}
                  disabled={busy}
                  selected={selected}
                />
              </section>
            )}
            {selectedTools.length > 0 && (
              <section
                hidden={view !== selected}
                tabIndex={-1}
                aria-label={selected === "rewards" ? nameOf(selected) : "Tools"}
                data-connection-heading={
                  selected === "rewards" ? selected : undefined
                }
                {...stylex.props(layout.focusTarget)}
              >
                <ContentSection
                  title={selected === "rewards" ? nameOf(selected) : "Tools"}
                >
                  <div {...stylex.props(documentStyles.tools)}>
                    {selectedTools.map((tool) => (
                      <ListItemButton
                        key={tool.id}
                        data-connection-tool={tool.id}
                        title={tool.name}
                        leading={<tool.icon size={16} aria-hidden="true" />}
                        trailing={<ChevronRight size={14} aria-hidden="true" />}
                        onClick={(event) => openTool(tool, event.currentTarget)}
                      />
                    ))}
                  </div>
                </ContentSection>
              </section>
            )}
            {typeof view !== "string" && (
              <Button
                ref={back}
                variant="quiet"
                aria-label={`Back to ${nameOf(view.owner)}`}
                onClick={() => {
                  restore.current = opener.current?.isConnected
                    ? opener.current
                    : (detail.current?.querySelector<HTMLButtonElement>(
                        `[data-connection-tool="${view.id}"]`,
                      ) ?? null);
                  setView(view.owner);
                }}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                {nameOf(view.owner)}
              </Button>
            )}
            {!client &&
              (service || view === "rewards" || typeof view !== "string") && (
                <Text as="output" tone="muted">
                  Waiting for the host…
                </Text>
              )}
            {client &&
              connectionTools.map((tool) => {
                const ToolView = toolViews[tool.id];
                return (
                  <DeferredWorkspace key={tool.id} active={tool === view}>
                    <div hidden={view !== tool}>
                      <ContentSection title={tool.name}>
                        <ToolView
                          client={client}
                          accounts={state.accounts ?? []}
                          active={active && fresh && view === tool}
                        />
                      </ContentSection>
                    </div>
                  </DeferredWorkspace>
                );
              })}
          </div>
        </Fieldset>
      </div>
      {capture.dialog}
    </div>
  );
}

function ConnectedSourceConnections({
  runtime,
  run,
  disabled,
}: {
  runtime: ReturnType<typeof useHostState>["runtime"];
  run: ApiAction;
  disabled: boolean;
}) {
  const snapshot = useHostSelector(runtime, selectHostMetrics);
  return (
    <SourceConnections snapshot={snapshot} run={run} disabled={disabled} />
  );
}
const documentStyles = stylex.create({
  page: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  hidden: { display: "none" },
  controls: {
    borderWidth: 0,
    marginBlock: 0,
    marginInline: 0,
    minWidth: 0,
    paddingBlockStart: space.lg,
  },
  group: { marginBottom: space.lg },
  groupTitle: {
    display: "block",
    paddingInline: space.md,
    paddingBottom: space.xs,
    fontWeight: 500,
  },
  tools: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
    columnGap: space.section,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.sm,
  },
});
