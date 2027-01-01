import { StatusRegion } from "../ui/StatusRegion";
import { feedStyles } from "./feed.styles";
import * as stylex from "@stylexjs/stylex";
import { colors, space, type } from "../ui/tokens.stylex";
import { Popover, PopoverPanel, PopoverTrigger } from "../ui/Popover";
import { Fieldset } from "../ui/Fieldset";
import { Section } from "../ui/Section";
import { EmptyState } from "../ui/EmptyState";
import { CheckboxField } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { Field, Input } from "../ui/Field";
import { Button, IconButton } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import {
  type ApiInput,
  alertTestActivity,
  activityFields,
  activityOrigin,
  alertCatalog,
  hasSubscriptionTier,
  defaultAlertPlayback,
  platformNames,
  type AccountConnection,
  type Activity,
  type Snapshot,
  type AlertSettings,
  type AlertDefinition,
  type MetricValue,
} from "@stream3/contracts";
import { useLayoutEffect, useRef, useState, type Ref } from "react";
import {
  Bell,
  ChevronDown,
  CirclePause,
  CirclePlay,
  FlaskConical,
  Play,
  RotateCcw,
  Trash2,
  X,
  ListFilter,
  ListFilterPlus,
  Plus,
  ArrowDown,
} from "lucide-react";

import { activitySummary, publishedAlertMatches } from "./model";
import { PlatformIcon, time, type Request } from "./shared";
import { useChatScrollMotion } from "../rendering/chat-scroll";
import { AlertSampleValues } from "../alerts/AlertSampleValues";
import { AlertPicker } from "../alerts/AlertPicker";
type AlertCommand = ApiInput<"/api/live/alerts">;
const pageSize = 100;
const platforms = ["twitch", "youtube", "kick", "custom"] as const;
export function LiveAlerts({
  snapshot,
  accounts,
  online,
  request,
  onCreateAlert,
}: {
  snapshot: Pick<
    Snapshot,
    "activity" | "overlays" | "metrics" | "alertPlayback"
  >;
  accounts: AccountConnection[];
  online: boolean;
  request: Request;
  onCreateAlert?: (event: Activity) => void;
}) {
  const playback = snapshot.alertPlayback ?? defaultAlertPlayback;
  const [filter, setFilter] = useState("all"),
    [showTests, setShowTests] = useState(true),
    [origin, setOrigin] = useState("all"),
    [search, setSearch] = useState(""),
    [limit, setLimit] = useState(pageSize);
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const events = snapshot.activity.filter(
    (event) =>
      event.type !== "system" &&
      (filter === "all" || (event.platform ?? "custom") === filter) &&
      (showTests || !event.test) &&
      (origin === "all" || activityOrigin(event) === origin) &&
      `${event.name} ${event.detail} ${event.sourceId ?? ""} ${event.providerType ?? ""} ${event.type} ${event.message ?? ""}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  // Keep the loaded history in place while newer events arrive. Only events
  // ahead of the read position count as new, regardless of how many pages load.
  const [lastRead, setLastRead] = useState<string | null>(null);
  const following = lastRead === null;
  const readIndex = following
    ? 0
    : events.findIndex((event) => event.id === lastRead);
  const unread = readIndex < 0 ? events.length : readIndex;
  const shown = limit + unread;
  const visibleEvents = events.slice(0, shown).toReversed();
  const filtered =
    !!search || filter !== "all" || origin !== "all" || !showTests;
  const filterButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null),
    track = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLButtonElement>(null);
  const firstOlder = useRef<HTMLButtonElement>(null);
  const firstOlderId =
    limit > pageSize ? events[shown - pageSize]?.id : undefined;
  const hold = () => {
    if (following && events.length) setLastRead(events[0].id);
  };
  const resume = () => setLastRead(null);
  // Reveal the event just before the previous page, then let the shared
  // scroll motion capture that reading position for subsequent updates.
  useLayoutEffect(() => {
    if (limit === pageSize) return;
    firstOlder.current?.focus({ preventScroll: true });
    firstOlder.current?.scrollIntoView({ block: "start" });
  }, [limit]);
  useChatScrollMotion({
    viewport: scroll,
    track,
    messageIds: visibleEvents.map((event) => event.id).join("\n"),
    resetKey: `${filter}:${origin}:${showTests}:${search}:${limit}`,
    rowAttribute: "data-activity-event",
    following,
    scrollable: true,
  });
  async function action(
    body: AlertCommand,
    report: (message: string) => void = setError,
  ) {
    if (pending) return false;
    setPending(true);
    report("");
    try {
      await request("/api/live/alerts", body);
      return true;
    } catch (reason) {
      report((reason as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }
  const replay = (id: string) => {
    void action({ action: "replay", id });
  };
  const resetHistory = () => {
    setLimit(pageSize);
    resume();
  };
  const clearFilters = () => {
    setSearch("");
    setFilter("all");
    setOrigin("all");
    setShowTests(true);
    resetHistory();
  };
  return (
    <section
      {...stylex.props(feedStyles.panel)}
      aria-label="Alerts and activity"
    >
      <div {...stylex.props(feedStyles.heading, styles.heading)}>
        <Bell size={14} />
        <h2 {...stylex.props(feedStyles.title)}>Activity</h2>
        <span {...stylex.props(feedStyles.count)}>{events.length || ""}</span>
        <TestAlert
          snapshot={snapshot}
          accounts={accounts}
          online={online}
          pending={pending}
          action={action}
        />
        <Popover>
          <PopoverTrigger
            ref={filterButton}
            render={
              <Button
                variant="quiet"
                size="icon"
                xstyle={filtered && styles.filtered}
              />
            }
            aria-label="Filter activity"
            title={
              filtered
                ? "Activity filters active"
                : "Search and filter activity"
            }
          >
            {filtered ? <ListFilterPlus size={15} /> : <ListFilter size={15} />}
          </PopoverTrigger>
          <PopoverPanel
            title="Filter activity"
            width={320}
            initialFocus={searchInput}
          >
            <Fieldset compact xstyle={styles.editor}>
              <Input
                ref={searchInput}
                aria-label="Search alert history"
                placeholder="Person, event, or source…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  resetHistory();
                }}
              />
              <Field layout="row" label="Platform">
                <Select
                  value={filter}
                  onValueChange={(next) => {
                    setFilter(next);
                    resetHistory();
                  }}
                  options={[
                    { value: "all", label: "All platforms" },
                    ...platforms.map((platform) => ({
                      value: platform,
                      label:
                        platform === "custom"
                          ? "Custom"
                          : platformNames[platform],
                    })),
                  ]}
                />
              </Field>
              <Field layout="row" label="Origin">
                <Select
                  value={origin}
                  onValueChange={(next) => {
                    setOrigin(next);
                    resetHistory();
                  }}
                  options={[
                    { value: "all", label: "All origins" },
                    { value: "live", label: "Live" },
                    { value: "threshold", label: "Thresholds" },
                    { value: "test", label: "Tests" },
                    { value: "replay", label: "Replays" },
                  ]}
                />
              </Field>
              <div {...stylex.props(styles.actions)}>
                <CheckboxField
                  label="Include tests"
                  title="Include tests and replayed alerts"
                  checked={showTests}
                  onCheckedChange={(next) => {
                    setShowTests(next);
                    resetHistory();
                  }}
                />
                <Button
                  type="button"
                  variant="quiet"
                  size="small"
                  disabled={!filtered}
                  onClick={() => {
                    clearFilters();
                    searchInput.current?.focus();
                  }}
                >
                  Clear filters
                </Button>
              </div>
            </Fieldset>
          </PopoverPanel>
        </Popover>
        <IconButton
          type="button"
          variant="quiet"
          label={
            playback.paused ? "Resume overlay alerts" : "Pause overlay alerts"
          }
          disabled={!online || pending}
          onClick={() =>
            void action({ action: "pause", paused: !playback.paused })
          }
        >
          {playback.paused ? (
            <CirclePlay size={15} />
          ) : (
            <CirclePause size={15} />
          )}
        </IconButton>
        <IconButton
          type="button"
          variant="quiet"
          label="Stop and clear alerts"
          title="Stop and clear alerts. Activity history stays."
          disabled={!online || pending}
          onClick={() => void action({ action: "clear" })}
        >
          <Trash2 size={14} />
        </IconButton>
      </div>
      {error && (
        <div {...stylex.props(styles.error)} role="alert">
          <span {...stylex.props(styles.grow)}>{error}</span>
          <IconButton
            type="button"
            variant="quiet"
            label="Dismiss alert error"
            onClick={() => setError("")}
          >
            <X size={12} />
          </IconButton>
        </div>
      )}
      {(playback.pending > 0 ||
        playback.active.length > 0 ||
        playback.interrupted > 0) && (
        <StatusRegion xstyle={styles.paused}>
          {playback.active.length} playing · {playback.pending} queued
          {playback.interrupted > 0 &&
            ` · ${playback.interrupted} interrupted after restart`}
        </StatusRegion>
      )}
      {playback.rendererHealth &&
        (playback.rendererHealth.observers > 0 ||
          playback.rendererHealth.unobserved > 0 ||
          playback.rendererHealth.failed > 0 ||
          snapshot.overlays.some(
            (overlay) => overlay.publishedAlerts?.length,
          )) && (
          <div
            {...stylex.props(styles.paused)}
            title="Unconfirmed alerts have no recent playback report. Failures indicate media errors. The playback queue continues."
          >
            {playback.rendererHealth.observers}{" "}
            {playback.rendererHealth.observers === 1 ? "output" : "outputs"} ·{" "}
            {playback.rendererHealth.unobserved} unconfirmed ·{" "}
            {playback.rendererHealth.failed}{" "}
            {playback.rendererHealth.failed === 1 ? "failure" : "failures"}
          </div>
        )}
      {playback.error && (
        <div {...stylex.props(styles.error)} role="alert">
          Alert playback unavailable: {playback.error}
        </div>
      )}
      {playback.paused && (
        <StatusRegion xstyle={styles.paused}>
          <CirclePause size={12} />
          Overlay alerts paused
          <Button
            type="button"
            disabled={!online || pending}
            xstyle={styles.resume}
            onClick={() => void action({ action: "pause", paused: false })}
          >
            Resume
          </Button>
        </StatusRegion>
      )}
      <div
        ref={scroll}
        {...stylex.props(feedStyles.scroll)}
        onScroll={() => {
          const node = scroll.current;
          if (!node || !visibleEvents.length) return;
          const distance =
            node.scrollHeight - node.scrollTop - node.clientHeight;
          if (following && distance > 48) hold();
          else if (!following && distance < 2) resume();
        }}
      >
        <div
          {...stylex.props(
            feedStyles.content,
            !events.length && styles.emptyContent,
          )}
        >
          <div ref={track} {...stylex.props(feedStyles.track)}>
            {events.length > shown && (
              <Button
                variant="quiet"
                size="small"
                type="button"
                onClick={() => {
                  hold();
                  setLimit((limit) => limit + pageSize);
                }}
              >
                Show more activity
              </Button>
            )}
            {visibleEvents.map((event) => (
              <ActivityRow
                key={event.id}
                event={event}
                triggerRef={
                  event.id === firstOlderId
                    ? firstOlder
                    : event === events[0]
                      ? latest
                      : undefined
                }
                overlays={snapshot.overlays}
                sourceStatus={
                  snapshot.metrics?.sources.find(
                    (source) => source.id === event.sourceId,
                  )?.status
                }
                online={online}
                pending={pending}
                onReplay={replay}
                onExpand={hold}
                onCreateAlert={onCreateAlert}
              />
            ))}
            {!events.length && (
              <EmptyState
                icon={<Bell size={22} />}
                title={filtered ? "No matching activity" : "No activity yet"}
                action={
                  filtered && (
                    <Button
                      type="button"
                      size="small"
                      onClick={() => {
                        clearFilters();
                        filterButton.current?.focus();
                      }}
                    >
                      Clear filters
                    </Button>
                  )
                }
              >
                {filtered
                  ? "Try a different name, platform or event."
                  : online
                    ? "Follows, subscriptions and test alerts appear here."
                    : "Waiting for the studio to reconnect."}
              </EmptyState>
            )}
          </div>
        </div>
      </div>
      {!following && (
        <Button
          xstyle={feedStyles.jump}
          type="button"
          onClick={() => {
            latest.current?.focus({ preventScroll: true });
            resume();
          }}
        >
          <ArrowDown size={13} />
          {unread ? `${unread} new | ` : ""}Jump to latest
        </Button>
      )}
    </section>
  );
}

function TestAlert({
  snapshot,
  accounts,
  online,
  pending,
  action,
}: {
  snapshot: Pick<Snapshot, "overlays" | "metrics">;
  accounts: AccountConnection[];
  online: boolean;
  pending: boolean;
  action: (
    body: AlertCommand,
    report: (message: string) => void,
  ) => Promise<boolean>;
}) {
  const [error, setError] = useState("");
  const [showSampleValues, setShowSampleValues] = useState(false);
  const [testing, setTesting] = useState(false),
    [settings, setSettings] = useState<Partial<AlertSettings>>({
      platform: accounts[0]?.provider ?? "custom",
      event: accounts[0]?.provider === "youtube" ? "subscription" : "follow",
      tier: 1,
    });
  const [values, setValues] = useState<Record<string, MetricValue>>({}),
    [thresholdTarget, setThresholdTarget] = useState<{
      overlayId: string;
      layerId: string;
    } | null>(null);
  const triggers = testing ? alertCatalog(snapshot.metrics) : [];
  const thresholdDefinitions = testing
    ? snapshot.overlays.flatMap((overlay) =>
        (overlay.publishedAlerts ?? [])
          .filter((filter) => filter.threshold && filter.layerId)
          .map((filter) => ({
            definition: {
              ...triggers.find((item) => item.event === "threshold")!,
              key: `${overlay.id}:${filter.layerId}`,
              label: `${overlay.name} / ${filter.layerName ?? "Threshold"}`,
            },
            filter,
            overlayId: overlay.id,
            layerId: filter.layerId!,
          })),
      )
    : [];
  const catalog = [
    ...triggers.filter((item) => item.platform && item.event !== "all"),
    ...thresholdDefinitions.map((item) => item.definition),
  ];
  const definition = catalog.find(
    (item) =>
      item.event === settings.event &&
      item.platform === settings.platform &&
      item.sourceId === settings.sourceId &&
      item.eventType === settings.eventType,
  );
  let sample: Activity | undefined,
    sampleError = "";
  try {
    if (testing) sample = alertTestActivity(settings, values, snapshot.metrics);
  } catch (reason) {
    sampleError = (reason as Error).message;
  }
  const testMatches = sample
    ? publishedAlertMatches(snapshot, {
        ...sample,
        targetOverlayId: thresholdTarget?.overlayId,
        targetLayerId: thresholdTarget?.layerId,
      })
    : [];
  function select(definition: AlertDefinition) {
    const threshold = thresholdDefinitions.find(
      (item) => item.definition.key === definition.key,
    );
    setThresholdTarget(
      threshold
        ? { overlayId: threshold.overlayId, layerId: threshold.layerId }
        : null,
    );
    setSettings({
      event: definition.event,
      platform: definition.platform,
      sourceId: definition.sourceId,
      eventType: definition.eventType,
      threshold: threshold?.filter.threshold,
      tier: 1,
    });
    setValues({});
  }

  async function sendTest() {
    if (!testing || !online || pending || sampleError) return;
    const sent = await action(
      {
        action: "test",
        platform: settings.platform,
        type: settings.event,
        overlayId: thresholdTarget?.overlayId,
        layerId: thresholdTarget?.layerId,
        sourceId: settings.sourceId,
        eventType: settings.eventType,
        tier: hasSubscriptionTier({
          event: settings.event ?? "all",
          platform: settings.platform,
        })
          ? settings.tier
          : undefined,
        fields: values,
      },
      setError,
    );
    if (sent) setTesting(false);
  }

  return (
    <Popover
      open={testing}
      onOpenChange={(next) => {
        if (!pending) setTesting(next);
      }}
    >
      <PopoverTrigger
        render={<Button variant="quiet" size="small" />}
        title="Choose an alert event to test"
      >
        Test alert <ChevronDown size={12} />
      </PopoverTrigger>
      <PopoverPanel title="Test alert" width={380}>
        <div {...stylex.props(styles.testEditor)}>
          <Fieldset compact disabled={pending} xstyle={styles.editor}>
            <AlertPicker
              selectedKey={
                thresholdTarget
                  ? `${thresholdTarget.overlayId}:${thresholdTarget.layerId}`
                  : undefined
              }
              settings={settings}
              metrics={snapshot.metrics}
              catalog={catalog}
              disabled={pending}
              label="Test trigger"
              onChange={select}
            />
            {hasSubscriptionTier({
              event: settings.event ?? "all",
              platform: settings.platform,
            }) && (
              <Field label="Tier">
                <Select
                  aria-label="Test subscription tier"
                  value={settings.tier ?? 1}
                  onValueChange={(selectedValue) =>
                    setSettings({
                      ...settings,
                      tier: Number(selectedValue) as 1 | 2 | 3,
                    })
                  }
                  options={[
                    ...([1, 2, 3].map((tier) => ({
                      value: tier,
                      label: <>Tier {tier}</>,
                    })) ?? []),
                  ]}
                />
              </Field>
            )}

            <Section
              title="Sample values"
              expanded={showSampleValues}
              onExpandedChange={setShowSampleValues}
            >
              <AlertSampleValues
                settings={settings}
                fields={definition?.fields ?? []}
                metrics={snapshot.metrics}
                sample={sample}
                values={values}
                onChange={setValues}
              />
            </Section>
          </Fieldset>
          <div {...stylex.props(styles.testActions)}>
            {sampleError && (
              <Text role="alert" as="p" tone="danger">
                {sampleError}
              </Text>
            )}
            {!sampleError && (
              <Text
                as="p"
                size="small"
                tone={testMatches.length ? "warning" : "muted"}
              >
                {testMatches.length
                  ? `This test can appear on stream. It matches ${testMatches.length} published alert ${testMatches.length === 1 ? "layer" : "layers"}.`
                  : "Activity only. No published alert matches."}
              </Text>
            )}

            {!online && (
              <Text as="p" size="small" tone="muted">
                Reconnect to send a test.
              </Text>
            )}
            {error && (
              <Text as="p" role="alert" tone="danger">
                {error}
              </Text>
            )}
            <Button
              type="button"
              size="small"
              variant="primary"
              disabled={!online || !!sampleError}
              loading={pending}
              onClick={() => void sendTest()}
              title={
                testMatches.length
                  ? "Send to activity and matching published alert layers"
                  : "Send to activity only"
              }
            >
              <Play size={12} /> Send test
            </Button>
          </div>
        </div>
      </PopoverPanel>
    </Popover>
  );
}

// Collapsed activity has no editable state: build details only while expanded.
function ActivityRow({
  event,
  triggerRef,
  overlays,
  sourceStatus,
  online,
  pending,
  onReplay,
  onExpand,
  onCreateAlert,
}: {
  event: Activity;
  triggerRef?: Ref<HTMLButtonElement>;
  overlays: Snapshot["overlays"];
  sourceStatus?: string;
  online: boolean;
  pending: boolean;
  onReplay: (id: string) => void;
  onExpand: () => void;
  onCreateAlert?: (event: Activity) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const eventOrigin = activityOrigin(event);
  const matches = expanded ? publishedAlertMatches({ overlays }, event) : [];
  const fields = expanded ? activityFields(event) : {};
  return (
    <div data-activity-event={event.id}>
      <Section
        variant="item"
        triggerRef={triggerRef}
        open={false}
        expanded={expanded}
        onExpandedChange={(next) => {
          setExpanded(next);
          if (next) onExpand();
        }}
        icon={
          <span {...stylex.props(styles.icon)}>
            {event.platform && event.platform !== "custom" ? (
              <PlatformIcon platform={event.platform} size={13} />
            ) : (
              <Bell size={13} />
            )}
            {event.test && (
              <span
                {...stylex.props(styles.testIcon)}
                role="note"
                aria-label={
                  eventOrigin === "replay" ? "Replayed alert" : "Test alert"
                }
                title={
                  eventOrigin === "replay" ? "Replayed alert" : "Test alert"
                }
              >
                {eventOrigin === "replay" ? (
                  <RotateCcw size={11} />
                ) : (
                  <FlaskConical size={11} />
                )}
              </span>
            )}
          </span>
        }
        title={
          <>
            <span {...stylex.props(styles.person)}>
              <strong {...stylex.props(styles.name)}>{event.name}</strong>
              <time {...stylex.props(styles.time)} dateTime={event.createdAt}>
                {time(event.createdAt)}
              </time>
            </span>
            <span {...stylex.props(styles.summary)} title={event.detail}>
              {activitySummary(event).join(" ")}
            </span>
            {event.message && (
              <span {...stylex.props(styles.note)}>{event.message}</span>
            )}
          </>
        }
      >
        {expanded && (
          <div {...stylex.props(styles.details)}>
            <Text as="p" size="small" tone="muted">
              {eventOrigin === "replay"
                ? "Replay"
                : eventOrigin === "test"
                  ? "Test"
                  : eventOrigin === "threshold"
                    ? "Threshold"
                    : "Live event"}{" "}
              | {event.sourceId ?? event.platform ?? "Local"}
              {sourceStatus ? ` | ${sourceStatus}` : ""}
            </Text>
            {event.providerType && (
              <code {...stylex.props(styles.code)}>{event.providerType}</code>
            )}
            {event.originalEventId && (
              <Text as="p" size="small" tone="muted">
                Original event:{" "}
                <code {...stylex.props(styles.code)}>
                  {event.originalEventId}
                </code>
              </Text>
            )}
            <dl {...stylex.props(styles.fields)}>
              {Object.entries(fields)
                .filter(([name]) => name !== "message")
                .map(([name, value]) => (
                  <div key={name} {...stylex.props(styles.fieldRow)}>
                    <dt {...stylex.props(styles.fieldName)}>{name}</dt>
                    <dd {...stylex.props(styles.fieldValue)}>
                      {value === null || value === "" ? "—" : String(value)}
                    </dd>
                  </div>
                ))}
            </dl>
            <Text as="p" size="small" tone="muted">
              {matches.length
                ? `Matches ${matches.length} published ${matches.length === 1 ? "layer" : "layers"}: ${matches.map((match) => `${match.overlayName} / ${match.layerName}`).join(", ")}`
                : "No published alert layer matches this event."}
            </Text>
            <ActionGroup compact>
              <Button
                type="button"
                disabled={!online || pending || !matches.length}
                title={
                  matches.length
                    ? "Replay on matching published overlays"
                    : "No published alert layer matches this event"
                }
                onClick={() => onReplay(event.id)}
              >
                <RotateCcw size={12} />
                Replay
              </Button>
              {onCreateAlert && event.type !== "threshold" && (
                <Button
                  type="button"
                  disabled={!online}
                  onClick={() => onCreateAlert(event)}
                >
                  <Plus size={12} />
                  Create alert from event
                </Button>
              )}
            </ActionGroup>
          </div>
        )}
      </Section>
    </div>
  );
}

const styles = stylex.create({
  heading: { gap: space.xs, paddingInline: space.md },
  filtered: { color: colors["--accent"] },
  emptyContent: { justifyContent: "center" },
  error: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    paddingBlock: space.xs,
    paddingInline: space.lg,
    fontSize: type.label,
    color: colors["--danger"],
  },
  grow: { flex: 1 },
  paused: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    fontSize: type.label,
    backgroundColor: colors["--raised"],
    paddingBlock: space.xs,
    paddingInline: space.lg,
  },
  resume: { marginLeft: "auto" },

  icon: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: space.xs,
    paddingTop: 1,
  },
  testIcon: { display: "flex", opacity: 0.75 },
  person: { display: "flex", alignItems: "baseline", gap: space.md },
  name: {
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontSize: type.label,
    fontWeight: 550,
  },
  time: {
    marginLeft: "auto",
    fontSize: type.caption,
    color: colors["--muted"],
    flexShrink: 0,
  },
  summary: {
    display: "block",
    marginTop: 2,
    fontSize: type.label,
    lineHeight: 1.5,
    color: colors["--muted"],
    overflowWrap: "anywhere",
  },
  note: {
    display: "block",
    marginTop: space.xs,
    paddingLeft: space.md,
    borderLeftWidth: 2,
    borderLeftStyle: "solid",
    borderLeftColor: colors["--line"],
    color: colors["--text"],
    lineHeight: 1.5,
    fontSize: type.label,
    overflowWrap: "anywhere",
  },
  details: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minWidth: 0,
  },
  code: { overflowWrap: "anywhere", fontSize: type.caption },
  fields: { marginBlock: 0, marginInline: 0 },
  fieldRow: {
    display: "grid",
    gridTemplateColumns: "minmax(70px, 35%) minmax(0, 1fr)",
    gap: space.md,
    paddingBlock: 3,
  },
  fieldName: { color: colors["--muted"], overflowWrap: "anywhere" },
  fieldValue: {
    marginBlock: 0,
    marginInline: 0,
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
  },
  testEditor: {
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
  },
  editor: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: space.md,
    overflowY: "auto",
    minHeight: 0,
    minWidth: 0,
    paddingBlock: space.lg,
    paddingInline: space.lg,
    borderWidth: 0,
    marginInline: 0,
  },
  testActions: {
    flexShrink: 0,
    display: "grid",
    gap: space.md,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingBlock: space.md,
    paddingInline: space.lg,
  },
  actions: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    justifyContent: "space-between",
  },
});
