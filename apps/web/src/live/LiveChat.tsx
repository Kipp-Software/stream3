import { focusStyles } from "../ui/focus.styles";
import { StatusRegion } from "../ui/StatusRegion";
import { ChatConnections } from "./ChatConnections";
import { chatChannel, emptyChatState } from "./chat-health";
import * as stylex from "@stylexjs/stylex";
import { feedStyles } from "./feed.styles";
import {
  colors,
  space,
  shape,
  type,
  chatText,
  compactControl,
} from "../ui/tokens.stylex";
import { EmptyState } from "../ui/EmptyState";
import { ConfirmDialog } from "../ui/Dialog";
import { Select } from "../ui/Select";
import {
  Menu,
  MenuTrigger,
  createMenuHandle,
  type MenuHandle,
  PointMenu,
  MenuPopup,
  MenuText,
  Submenu,
  SubmenuTrigger,
  MenuItem,
  MenuCheckboxItem,
  MenuRadioGroup,
  MenuLabel,
  MenuSeparator,
  MenuDescription,
} from "../ui/Menu";
import { Input, Textarea } from "../ui/Field";
import { Button, IconButton } from "../ui/Button";
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUpRight,
  Check,
  CirclePause,
  CirclePlay,
  Clock3,
  MessageSquare,
  MoreHorizontal,
  Palette,
  RotateCcw,
  ChevronRight,
  Search,
  Send,
  Shield,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import {
  chatAnimations,
  chatAnimationBudget,
  emoteProviders,
  liveCapabilities,
  platformNames,
  type AccountConnection,
  type AccountProvider,
  type ChatMessage,
  type ChatMode,
  type LiveCommand,
  type Snapshot,
} from "@stream3/contracts";
import { AuthorBadge, ChatMessageContent } from "../ui/ChatContent";
import { useChatFeed } from "../rendering/chat-feed";
import { useChatScrollMotion } from "../rendering/chat-scroll";
import { LiveChatActions } from "./LiveChatActions";

import { chatTargetError, sendChatSelection } from "./chat-send";
import { PlatformIcon, time, type Request } from "./shared";

type RestoreFocus = () => HTMLElement | null;
type ModerationPrompt = {
  command:
    | Extract<LiveCommand, { action: "ban" }>
    | Omit<Extract<LiveCommand, { action: "clear" }>, "accountId">;
  accountId: string;
  connectedAt: AccountConnection["connectedAt"];
  title: string;
  finalFocus: RestoreFocus;
};

// Menus close before review. A prompt belongs to one uninterrupted account
// connection, even if the same account reconnects with the same permissions.
export function useModerationReview(
  accounts: AccountConnection[],
  online: boolean,
) {
  const [moderation, setModeration] = useState<ModerationPrompt | null>(null);
  const requestConfirmation = (
    command: ModerationPrompt["command"],
    title: string,
    finalFocus: RestoreFocus,
  ) => {
    const owner = accounts.find((item) => item.provider === command.provider);
    if (owner?.accountId)
      setModeration({
        command,
        title,
        accountId: owner.accountId,
        connectedAt: owner.connectedAt,
        finalFocus,
      });
  };
  if (moderation) {
    const owner = accounts.find(
      (item) =>
        item.provider === moderation.command.provider &&
        item.accountId === moderation.accountId &&
        item.connectedAt === moderation.connectedAt,
    );
    if (
      !online ||
      !owner ||
      !liveCapabilities(owner)[moderation.command.action] ||
      (owner.provider === "youtube" && owner.events === "waiting")
    )
      setModeration(null);
  }
  return {
    moderation,
    requestConfirmation,
    closeConfirmation: () => setModeration(null),
  };
}

export type MessageTrigger = { message: ChatMessage; align: "start" | "end" };
export function LiveChat({
  sources,
  accounts,
  client,
  online,
  request,
  onConnections,
}: {
  sources: NonNullable<Snapshot["metrics"]>["sources"];
  accounts: AccountConnection[];
  client: Stream3Client | null;
  online: boolean;
  request: Request;
  onConnections: (provider?: AccountProvider) => void;
}) {
  const externalSources = sources.filter(
    (source) =>
      source.enabled &&
      source.kind === "custom" &&
      source.eventDefinitions?.some((def) => def.chatDisplay),
  );
  type FeedFilter = AccountProvider | "all" | `source:${string}`;
  const hasChat = accounts.length > 0 || externalSources.length > 0;
  const platforms = accounts.map((a) => a.provider);
  const windows = accounts.map((a) => ({
    platforms: [a.provider],
    maxMessages: 100,
    lifetimeSeconds: 0,
    emoteSize: 20,
  }));
  const [selectedFilter, setFilter] = useState<FeedFilter>("all");
  const readOptions = [
    {
      value: "all" as const,
      label: externalSources.length ? "All sources" : "All channels",
    },
    ...accounts.map((account) => ({
      value: account.provider,
      label: platformNames[account.provider],
    })),
    ...externalSources.map((source) => ({
      value: `source:${source.id}` as const,
      label: source.accountId || source.id,
    })),
  ];
  const reading =
    readOptions.find(({ value }) => value === selectedFilter) ??
    readOptions[0]!;
  const filter = reading.value;
  const origin = client?.session.url.replace(/\/$/, "") ?? "";
  const externalFilter =
    externalSources.length && (filter === "all" || filter.startsWith("source:"))
      ? filter
      : "";
  const feed = useChatFeed(
    origin,
    hasChat ? (client?.session.token ?? "") : "",
    undefined,
    emoteProviders,
    windows,
    externalFilter,
  );
  const feedConnected = feed.connected && online;
  const channels = accounts.map(chatChannel);
  const [destination, setDestination] = useState<AccountProvider>(
    platforms[0] ?? "twitch",
  );
  const [selected, setSelected] = useState<AccountProvider | "all">("all");
  const recipients = platforms.filter(
    (provider) => selected === "all" || selected === provider,
  );
  const selectionKey = [...recipients].sort().join(",") || "none";
  const recipientLabel = recipients.map((p) => platformNames[p]).join(", ");
  const draftKey = `stream3-live-drafts:${accounts.map((a) => `${a.provider}:${a.accountId}`).join(",")}`;
  const [drafts, setDrafts] = useState<Partial<Record<string, string>>>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey) ?? "{}");
      return Object.fromEntries(
        Object.entries(saved)
          .filter(
            ([key, value]) =>
              key
                .split(",")
                .every((p) => platforms.includes(p as AccountProvider)) &&
              typeof value === "string",
          )
          .map(([key, value]) => [key, (value as string).slice(0, 2200)]),
      );
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(drafts));
    } catch {
      /* Keep the draft in memory when storage is unavailable. */
    }
  }, [draftKey, drafts]);
  const [deliveries, setDeliveries] = useState<
    Record<string, { text: string; sent: AccountProvider[] }>
  >(() => {
    try {
      const saved = JSON.parse(
        sessionStorage.getItem(`${draftKey}:deliveries`) ?? "{}",
      );
      return Object.fromEntries(
        Object.entries(saved).filter(([key, value]) => {
          const entry = value as { text?: unknown; sent?: unknown };
          return (
            key
              .split(",")
              .every((p) => platforms.includes(p as AccountProvider)) &&
            typeof entry?.text === "string" &&
            entry.text.length <= 2200 &&
            Array.isArray(entry.sent) &&
            entry.sent.length <= 3 &&
            entry.sent.every((p) => platforms.includes(p))
          );
        }),
      ) as Record<string, { text: string; sent: AccountProvider[] }>;
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(
        `${draftKey}:deliveries`,
        JSON.stringify(deliveries),
      );
    } catch {
      /* Retain delivery acknowledgements in memory. */
    }
  }, [draftKey, deliveries]);
  const [search, setSearch] = useState(""),
    [searching, setSearching] = useState(false);
  const [paused, setPaused] = useState(false),
    [heldIds, setHeldIds] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const { moderation, requestConfirmation, closeConfirmation } =
    useModerationReview(accounts, online);
  const [notice, setNotice] = useState<{
    id: number;
    text: string;
    error?: boolean;
    undo?: Extract<LiveCommand, { action: "unban" }>;
  } | null>(null);
  const noticeId = useRef(0);
  const notify = useCallback(
    (next: Omit<NonNullable<typeof notice>, "id">) =>
      setNotice({ ...next, id: ++noticeId.current }),
    [],
  );
  useEffect(() => {
    if (!notice || notice.error) return;
    const timeout = setTimeout(() => {
      setNotice((current) => (current?.id === notice.id ? null : current));
    }, 1000);
    return () => clearTimeout(timeout);
  }, [notice]);
  const [settingsMenu] = useState(() => createMenuHandle());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [messageMenu] = useState(() => createMenuHandle<MessageTrigger>());
  const [point, setPoint] = useState<{
    x: number;
    y: number;
    message: ChatMessage;
  } | null>(null);
  const [modes, setModes] = useState<Record<ChatMode, boolean> | null>(null),
    [modeError, setModeError] = useState("");
  const [timestamps, setTimestamps] = useState(
    () => localStorage.getItem("stream3-live-timestamps") !== "false",
  );
  const [emoteMotion, setEmoteMotion] = useState(
    () => localStorage.getItem("stream3-live-emote-motion") !== "false",
  );
  const [nameColors, setNameColors] = useState(
    () => localStorage.getItem("stream3-live-name-colors") !== "false",
  );
  const [smoothScroll, setSmoothScroll] = useState(
    () => localStorage.getItem("stream3-live-smooth-scroll") !== "false",
  );
  const [reducedMotion, setReducedMotion] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const animatedEmotes = emoteMotion && !reducedMotion;
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReducedMotion(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    localStorage.setItem("stream3-live-emote-motion", String(emoteMotion));
    localStorage.setItem("stream3-live-name-colors", String(nameColors));
    localStorage.setItem("stream3-live-smooth-scroll", String(smoothScroll));
  }, [emoteMotion, nameColors, smoothScroll]);
  const scroll = useRef<HTMLDivElement>(null),
    track = useRef<HTMLDivElement>(null),
    searchTrigger = useRef<HTMLButtonElement>(null),
    searchInput = useRef<HTMLInputElement>(null),
    settingsTrigger = useRef<HTMLButtonElement>(null),
    composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!searching) return;
    const frame = requestAnimationFrame(() => searchInput.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [searching]);
  const closeSearch = () => {
    setSearch("");
    setSearching(false);
    searchTrigger.current?.focus();
  };
  const messages = feed.messages.filter((m) => platforms.includes(m.platform));
  const account = accounts.find((a) => a.provider === destination);
  const capable = account ? liveCapabilities(account) : null;
  const draft = drafts[selectionKey] ?? "";
  const acknowledged =
    deliveries[selectionKey]?.text === draft
      ? deliveries[selectionKey].sent
      : [];
  const pendingRecipients = recipients.filter((p) => !acknowledged.includes(p));
  const pendingLabel = pendingRecipients
    .map((p) => platformNames[p])
    .join(", ");
  const targetErrors = pendingRecipients.map((provider) =>
    chatTargetError(accounts.find((account) => account.provider === provider)),
  );
  const sendBlocked = !targetErrors.includes(null);
  const sendLabel = `${acknowledged.length ? "Retry" : "Send message to"} ${pendingLabel || "selected chats"}`;
  const recipientName =
    recipients.length === 1 ? recipientLabel : "all channels";
  const messageLimit = recipients.includes("youtube") ? 200 : 500;
  const draftLength = Array.from(draft).length;
  const visible = messages.filter(
    (m) =>
      (filter === "all" || m.platform === filter) &&
      (!search ||
        `${m.author} ${m.fragments.map((f) => f.text).join("")}`
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const animations = chatAnimations(visible, "bottom", chatAnimationBudget);
  const rows = [
    ...visible.map((message) => ({
      kind: "native" as const,
      id: "native:" + message.id,
      timestamp: message.timestamp,
      message,
    })),
    ...(filter === "all" || filter.startsWith("source:")
      ? feed.external.filter(
          (row) =>
            (filter === "all" || filter === "source:" + row.source) &&
            [row.author, row.body, row.label, row.source]
              .join(" ")
              .toLowerCase()
              .includes(search.toLowerCase()),
        )
      : []),
  ]
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-200);
  const empty =
    !rows.length && hasChat && !search
      ? emptyChatState(
          channels.filter(
            ({ account }) => filter === "all" || filter === account.provider,
          ),
          !!externalFilter,
          feedConnected,
        )
      : null;
  const attention = empty?.attention;
  const unread = rows.filter((row) => !heldIds.has(row.id)).length;
  useChatScrollMotion({
    viewport: scroll,
    track,
    messageIds: rows.map((row) => row.id).join("\n"),
    resetKey: `${filter}:${searching}:${search}:${timestamps}:${nameColors}`,
    following: !paused,
    scrollable: true,
    smooth: smoothScroll,
  });
  useEffect(() => {
    localStorage.setItem("stream3-live-timestamps", String(timestamps));
  }, [timestamps]);
  const canReadModes =
    !!account &&
    liveCapabilities(account).mode &&
    settingsOpen &&
    destination === "twitch";
  const [modeScope, setModeScope] = useState({
    canReadModes,
    destination,
    request,
  });
  if (
    modeScope.canReadModes !== canReadModes ||
    modeScope.destination !== destination ||
    modeScope.request !== request
  ) {
    setModeScope({ canReadModes, destination, request });
    setModes(null);
    setModeError("");
  }
  useEffect(() => {
    if (!canReadModes) return;
    let active = true;

    void request("/api/accounts/live/status", {
      provider: destination,
    }).then(
      (result) => {
        if (active) setModes(result.modes);
      },
      (e) => {
        if (active) setModeError(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [canReadModes, destination, request]);
  const pause = () => {
    setHeldIds(new Set(rows.map((row) => row.id)));
    setPaused(true);
  };
  const resume = () => {
    setPaused(false);
    setHeldIds(new Set());
  };
  const readFrom = (value: FeedFilter) => {
    setFilter(value);
    resume();
  };
  const inFlight = useRef(false);
  const execute = useCallback(
    async (command: LiveCommand) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPending(true);
      setNotice(null);
      try {
        const result = await request("/api/accounts/live", {
          ...command,
          id: crypto.randomUUID(),
          issuedAt: Date.now(),
        });
        if (command.action === "mode") {
          const { mode, enabled } = command;
          setModes((current) =>
            current ? { ...current, [mode]: enabled } : current,
          );
          notify({ text: `${platformNames[command.provider]} chat updated.` });
        } else {
          const label =
            command.action === "timeout"
              ? "User timed out."
              : command.action === "ban"
                ? "User banned from chat."
                : command.action === "delete"
                  ? "Message deleted."
                  : command.action === "clear"
                    ? "Chat cleared."
                    : "Ban / timeout removed.";
          notify({
            text: label,
            undo: result.undo
              ? {
                  action: "unban",
                  target: result.undo,
                  provider: command.provider,
                }
              : undefined,
          });
        }
      } catch (e) {
        notify({ text: (e as Error).message, error: true });
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [request, notify],
  );
  const send = async () => {
    if (inFlight.current || !online || sendBlocked || !draft.trim()) return;
    inFlight.current = true;
    setPending(true);
    setNotice(null);
    const key = selectionKey;
    const text = draft;
    try {
      const results = await sendChatSelection(
        pendingRecipients,
        text,
        (provider, text) => {
          const error = chatTargetError(
            accounts.find((account) => account.provider === provider),
          );
          if (error) throw new Error(error);
          return request("/api/accounts/live", {
            provider,
            action: "send",
            text,
            id: crypto.randomUUID(),
            issuedAt: Date.now(),
          });
        },
      );
      const sent = results
        .filter((result) => result.sent)
        .map((result) => result.provider);
      const failed = results.filter((result) => !result.sent);
      setDeliveries((current) => ({
        ...current,
        [key]: { text, sent: [...acknowledged, ...sent] },
      }));
      if (!failed.length)
        setDrafts((current) => ({
          ...current,
          [key]: current[key] === text ? "" : current[key],
        }));
      notify({
        text: [
          sent.length
            ? `Sent to ${sent.map((p) => platformNames[p]).join(", ")}.`
            : "",
          ...failed.map(
            (result) => `${platformNames[result.provider]}: ${result.error}`,
          ),
        ]
          .filter(Boolean)
          .join(" "),
        error: failed.length > 0,
      });
    } catch (error) {
      notify({ text: (error as Error).message, error: true });
    } finally {
      inFlight.current = false;
      setPending(false);
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) composer.current?.focus();
      });
    }
  };
  const openMessageMenu = useCallback(
    (message: ChatMessage, x: number, y: number) => setPoint({ message, x, y }),
    [],
  );
  const messageFallback = () =>
    composer.current && !composer.current.disabled
      ? composer.current
      : settingsTrigger.current;
  const messageActions = (
    message: ChatMessage,
    finalFocus: RestoreFocus = messageFallback,
  ) => (
    <>
      <div {...stylex.props(styles.menuPerson)}>
        <PlatformIcon platform={message.platform} size={13} />
        <strong {...stylex.props(styles.menuName)} title={message.author}>
          {message.author}
        </strong>
      </div>
      <LiveChatActions
        message={message}
        account={accounts.find(
          (account) => account.provider === message.platform,
        )}
        online={online}
        pending={pending}
        onReply={() => {
          setDestination(message.platform);
          setSelected(message.platform);
          setDrafts((drafts) => ({
            ...drafts,
            [message.platform]: `@${message.author} ${drafts[message.platform] ?? ""}`,
          }));
          requestAnimationFrame(() => composer.current?.focus());
        }}
        onCommand={(command) => {
          if (command.action === "ban") {
            requestConfirmation(
              command,
              `Ban ${message.author} from ${platformNames[command.provider]} chat?`,
              finalFocus,
            );
          } else void execute(command);
        }}
        onConnections={onConnections}
      />
    </>
  );
  return (
    <section {...stylex.props(feedStyles.panel)} aria-label="Live chat">
      <div {...stylex.props(feedStyles.heading, styles.heading)}>
        <MessageSquare size={14} {...stylex.props(styles.headingIcon)} />
        {filter === "all" || searching ? (
          <h2
            {...stylex.props(
              feedStyles.title,
              styles.title,
              searching && styles.titleHidden,
            )}
          >
            Chat
          </h2>
        ) : (
          <Button
            type="button"
            variant="quiet"
            size="small"
            aria-label={`Clear chat filter, ${reading.label}`}
            title={`Reading ${reading.label}. Show all messages`}
            xstyle={styles.filter}
            onClick={() => readFrom("all")}
          >
            <span {...stylex.props(styles.menuName)}>{reading.label}</span>
            <X size={12} />
          </Button>
        )}
        {hasChat && (
          <ChatConnections
            hidden={searching}
            channels={channels}
            sources={externalSources}
            connected={feedConnected}
            online={online}
            request={request}
            onConnections={onConnections}
          />
        )}
        {hasChat && (
          <>
            <div
              {...stylex.props(
                styles.search,
                searching && styles.searchOpen,
                searching && focusStyles.within,
              )}
              onTransitionEnd={(e) => {
                if (
                  e.target === e.currentTarget &&
                  e.propertyName === "flex-basis" &&
                  searching &&
                  document.activeElement === searchTrigger.current
                ) {
                  searchInput.current?.focus();
                }
              }}
            >
              <IconButton
                type="button"
                ref={searchTrigger}
                variant="quiet"
                label="Search chat"
                aria-expanded={searching}
                onClick={() => (searching ? closeSearch() : setSearching(true))}
              >
                <Search size={14} />
              </IconButton>
              <div
                {...stylex.props(
                  styles.searchField,
                  searching && styles.searchFieldOpen,
                )}
                inert={!searching}
                aria-hidden={!searching}
              >
                <Input
                  size="small"
                  ref={searchInput}
                  xstyle={styles.searchInput}
                  value={search}
                  placeholder="Search chat"
                  aria-label="Search chat messages or people"
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      closeSearch();
                    }
                  }}
                />
                <IconButton
                  type="button"
                  variant="quiet"
                  label="Close chat search"
                  onClick={closeSearch}
                >
                  <X size={13} />
                </IconButton>
              </div>
            </div>
            <IconButton
              type="button"
              variant="quiet"
              label={paused ? "Resume chat" : "Pause chat scrolling"}
              onClick={() => (paused ? resume() : pause())}
            >
              {paused ? <CirclePlay size={15} /> : <CirclePause size={15} />}
            </IconButton>
            <MenuTrigger
              handle={settingsMenu}
              render={
                <Button
                  ref={settingsTrigger}
                  variant="quiet"
                  size="icon"
                  aria-label="Chat settings"
                />
              }
            >
              <MoreHorizontal size={16} />
            </MenuTrigger>
          </>
        )}
      </div>
      <div
        ref={scroll}
        {...stylex.props(feedStyles.scroll, styles.scroll)}
        onScroll={() => {
          const node = scroll.current;
          if (!node || !rows.length) return;
          const distance =
            node.scrollHeight - node.scrollTop - node.clientHeight;
          if (!paused && distance > 48) pause();
          else if (paused && distance < 2) resume();
        }}
      >
        <div
          {...stylex.props(
            feedStyles.content,
            !rows.length && styles.emptyContent,
          )}
        >
          <div ref={track} {...stylex.props(feedStyles.track)}>
            {!hasChat ? (
              <EmptyState
                fill
                icon={<MessageSquare size={24} />}
                title="No channels linked"
                action={
                  <Button
                    type="button"
                    size="small"
                    onClick={() => onConnections()}
                  >
                    Link channel <ArrowUpRight size={12} />
                  </Button>
                }
              >
                Read and reply to Twitch, YouTube and Kick chat.
              </EmptyState>
            ) : !rows.length ? (
              <EmptyState
                fill
                icon={<MessageSquare size={24} />}
                title={
                  search
                    ? "No matching messages"
                    : attention
                      ? `${platformNames[attention.provider]} chat unavailable`
                      : "No messages yet"
                }
                action={
                  search ? (
                    <Button type="button" size="small" onClick={closeSearch}>
                      Clear search
                    </Button>
                  ) : attention ? (
                    <Button
                      type="button"
                      size="small"
                      onClick={() => onConnections(attention.provider)}
                    >
                      Check connection <ArrowUpRight size={12} />
                    </Button>
                  ) : null
                }
              >
                {search ? "Try another name or phrase." : empty?.description}
              </EmptyState>
            ) : (
              rows.map((row) =>
                row.kind !== "native" ? (
                  <div
                    key={row.id}
                    data-chat-message={row.id}
                    {...stylex.props(styles.message)}
                  >
                    {timestamps && (
                      <time {...stylex.props(styles.time)}>
                        {time(row.timestamp)}
                      </time>
                    )}
                    <div {...stylex.props(styles.messageBody)}>
                      <span title={row.source}>
                        {row.label} · {row.author}:{" "}
                      </span>
                      {row.body}
                    </div>
                  </div>
                ) : (
                  <LiveChatRow
                    key={row.id}
                    message={row.message}
                    assetOrigin={origin}
                    timestamps={timestamps}
                    animated={animatedEmotes}
                    animationBudget={animations.get(row.message.id) ?? 0}
                    nameColors={nameColors}
                    showPlatform={filter === "all" && readOptions.length > 2}
                    menu={messageMenu}
                    onMenu={openMessageMenu}
                  />
                ),
              )
            )}
          </div>
        </div>
      </div>
      {paused && (
        <Button type="button" xstyle={feedStyles.jump} onClick={resume}>
          <ArrowDown size={13} />
          {unread ? `${unread}${unread >= 100 ? "+" : ""} new | ` : ""}Jump to
          latest
        </Button>
      )}
      {notice && (
        <div
          key={notice.id}
          {...stylex.props(styles.feedback, notice.error && styles.error)}
          role={notice.error ? "alert" : "status"}
        >
          <span {...stylex.props(styles.grow)}>{notice.text}</span>
          {!notice.error && notice.undo && (
            <Button
              type="button"
              size="small"
              disabled={pending || !online}
              onClick={() => notice.undo && void execute(notice.undo)}
            >
              <RotateCcw size={12} />
              Undo
            </Button>
          )}
          <IconButton
            type="button"
            variant="quiet"
            label="Dismiss chat feedback"
            onClick={() => setNotice(null)}
          >
            <X size={12} />
          </IconButton>
        </div>
      )}
      {acknowledged.length > 0 && draft && !notice && (
        <StatusRegion xstyle={styles.targetHint}>
          Sent to {acknowledged.map((p) => platformNames[p]).join(", ")}. Retry{" "}
          {pendingLabel} only.
        </StatusRegion>
      )}
      {accounts.length > 0 && (
        <form
          {...stylex.props(styles.composer)}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {accounts.length > 1 && (
            <Select
              size="small"
              xstyle={styles.recipient}
              aria-label="Send to"
              title={`Send to ${recipientLabel}`}
              value={selected}
              disabled={pending}
              options={[
                { value: "all", label: "All" },
                ...accounts.map(({ provider }) => ({
                  value: provider,
                  label: platformNames[provider],
                })),
              ]}
              onValueChange={(value) => {
                const next =
                  value === "all" ? value : platforms.find((p) => p === value);
                if (!next) return;
                const nextKey =
                  next === "all" ? [...platforms].sort().join(",") : next;
                setDrafts((current) => ({
                  ...current,
                  [nextKey]: current[nextKey] ?? draft,
                }));
                setSelected(next);
                setNotice(null);
              }}
            />
          )}
          <Textarea
            ref={composer}
            xstyle={styles.textarea}
            rows={1}
            value={draft}
            placeholder={`Message ${recipientName}…`}
            aria-label={`Message ${recipientLabel || "selected"} chat`}
            disabled={!online || pending}
            aria-description={sendBlocked ? targetErrors.join(" ") : undefined}
            maxLength={2200}
            onChange={(e) => {
              setDrafts((drafts) => ({
                ...drafts,
                [selectionKey]: e.target.value,
              }));
              if (acknowledged.length) setNotice(null);
              setDeliveries((current) => {
                const next = { ...current };
                delete next[selectionKey];
                return next;
              });
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                if (!pending && online && !sendBlocked) void send();
              }
            }}
          />
          {draft &&
            !acknowledged.length &&
            draftLength >= messageLimit - 30 && (
              <span {...stylex.props(styles.counter)}>
                {draftLength}/{messageLimit}
              </span>
            )}
          <Button
            type="submit"
            size={acknowledged.length ? "small" : "icon"}
            variant={acknowledged.length ? "secondary" : "quiet"}
            title={sendBlocked ? targetErrors.join(" ") : sendLabel}
            aria-label={sendLabel}
            disabled={!online || pending || sendBlocked || !draft.trim()}
          >
            {acknowledged.length ? (
              pendingRecipients.length === 1 ? (
                sendLabel
              ) : (
                `Retry ${pendingRecipients.length}`
              )
            ) : (
              <Send size={15} />
            )}
          </Button>
        </form>
      )}
      {moderation && (
        <ConfirmDialog
          title={moderation.title}
          description={
            moderation.command.action === "ban"
              ? "This viewer will no longer be able to send messages in this chat."
              : "This removes all messages from the channel’s chat."
          }
          confirmLabel={
            moderation.command.action === "ban" ? "Ban user" : "Clear chat"
          }
          finalFocus={moderation.finalFocus}
          busy={pending}
          onClose={closeConfirmation}
          onConfirm={async () => {
            const { command, accountId } = moderation;
            await execute(
              command.action === "clear" ? { ...command, accountId } : command,
            );
            closeConfirmation();
          }}
        />
      )}
      {point && (
        <PointMenu
          label={`Actions for ${point.message.author}`}
          width={208}
          x={point.x}
          y={point.y}
          onClose={() => setPoint(null)}
        >
          {messageActions(point.message)}
        </PointMenu>
      )}
      <LiveChatMessageMenu menu={messageMenu} fallbackFocus={messageFallback}>
        {messageActions}
      </LiveChatMessageMenu>
      <Menu handle={settingsMenu} onOpenChange={setSettingsOpen}>
        <MenuPopup label="Chat settings" width={248} sideOffset={8}>
          <MenuLabel>Chat settings</MenuLabel>
          {readOptions.length > 2 && (
            <>
              <Submenu>
                <SubmenuTrigger>
                  <MenuText>Read from</MenuText>
                  <span {...stylex.props(styles.readLabel)}>
                    {reading.label}
                  </span>
                  <ChevronRight size={13} />
                </SubmenuTrigger>
                <MenuPopup
                  label="Read from"
                  side="right"
                  align="start"
                  width={208}
                >
                  <MenuRadioGroup
                    label="Read from"
                    options={readOptions}
                    value={filter}
                    onValueChange={readFrom}
                  />
                </MenuPopup>
              </Submenu>
              <MenuSeparator />
            </>
          )}
          <MenuCheckboxItem
            checked={timestamps}
            onCheckedChange={() => {
              setTimestamps(!timestamps);
            }}
          >
            <Clock3 size={13} />
            <span>Timestamps</span> {timestamps && <Check size={13} />}
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={nameColors}
            onCheckedChange={() => {
              setNameColors(!nameColors);
            }}
          >
            <Palette size={13} />
            <span>Name colors</span> {nameColors && <Check size={13} />}
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={emoteMotion}
            onCheckedChange={() => {
              setEmoteMotion(!emoteMotion);
            }}
          >
            <Smile size={13} />
            <span>Animated emotes</span> {emoteMotion && <Check size={13} />}
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={smoothScroll}
            onCheckedChange={() => {
              setSmoothScroll(!smoothScroll);
            }}
          >
            <ArrowDownUp size={13} />
            <span>Smooth scrolling</span> {smoothScroll && <Check size={13} />}
          </MenuCheckboxItem>
          {reducedMotion && (
            <MenuDescription>
              Motion follows your system preference.
            </MenuDescription>
          )}
          {accounts.length > 0 && (
            <>
              <MenuSeparator />
              <MenuLabel>Moderation</MenuLabel>
              <Select
                size="small"
                aria-label="Moderation platform"
                value={destination}
                onValueChange={(value) =>
                  setDestination(value as AccountProvider)
                }
                options={accounts.map((a) => ({
                  value: a.provider,
                  label: platformNames[a.provider],
                }))}
              />
              {capable?.mode &&
                (modes ? (
                  (Object.keys(modes) as ChatMode[]).map((mode) => (
                    <MenuCheckboxItem
                      checked={modes[mode]}
                      key={mode}
                      disabled={!online || pending}
                      onCheckedChange={() =>
                        void execute({
                          provider: destination,
                          action: "mode",
                          mode,
                          enabled: !modes[mode],
                        })
                      }
                    >
                      <Shield size={12} />
                      {
                        {
                          slow: "Slow mode | 10s",
                          followers: "Followers only",
                          subscribers: "Subscribers only",
                          emotes: "Emotes only",
                        }[mode]
                      }
                      {modes[mode] && <Check size={13} />}
                    </MenuCheckboxItem>
                  ))
                ) : (
                  <MenuDescription>
                    {modeError || "Loading chat modes…"}
                  </MenuDescription>
                ))}
              {capable?.clear && (
                <MenuItem
                  disabled={!online || pending}
                  onClick={() =>
                    requestConfirmation(
                      { provider: destination, action: "clear" },
                      `Clear all ${platformNames[destination]} chat messages?`,
                      () => settingsTrigger.current,
                    )
                  }
                >
                  <Trash2 size={13} />
                  Clear {platformNames[destination]} chat
                </MenuItem>
              )}
              {!capable?.ban && (
                <MenuItem onClick={() => onConnections(destination)}>
                  Enable {platformNames[destination]} moderation{" "}
                  <ArrowUpRight size={12} />
                </MenuItem>
              )}
              {destination !== "twitch" && capable?.ban && (
                <MenuDescription>
                  Use a message’s menu to delete, timeout, or ban.
                </MenuDescription>
              )}
            </>
          )}
        </MenuPopup>
      </Menu>
    </section>
  );
}
export function LiveChatMessageMenu({
  menu,
  fallbackFocus,
  children,
}: {
  menu: MenuHandle<MessageTrigger>;
  fallbackFocus: RestoreFocus;
  children: (message: ChatMessage, finalFocus: RestoreFocus) => ReactNode;
}) {
  // The row may leave the bounded feed while its confirmation is open.
  const trigger = useRef<HTMLElement | null>(null);
  const finalFocus = () =>
    trigger.current?.isConnected && !trigger.current.matches(":disabled")
      ? trigger.current
      : fallbackFocus();
  return (
    <Menu
      handle={menu}
      onOpenChange={(open, origin) => {
        if (open) trigger.current = origin;
      }}
    >
      {({ payload }) =>
        payload && (
          <MenuPopup
            label={`Actions for ${payload.message.author}`}
            width={208}
            align={payload.align}
            sideOffset={8}
          >
            {children(payload.message, finalFocus)}
          </MenuPopup>
        )
      }
    </Menu>
  );
}

export const LiveChatRow = memo(function LiveChatRow({
  message,
  assetOrigin,
  timestamps,
  animated,
  animationBudget,
  nameColors,
  showPlatform,
  menu,
  onMenu,
}: {
  message: ChatMessage;
  assetOrigin: string;
  timestamps: boolean;
  animated: boolean;
  animationBudget: number;
  nameColors: boolean;
  showPlatform: boolean;
  menu: MenuHandle<MessageTrigger>;
  onMenu: (message: ChatMessage, x: number, y: number) => void;
}) {
  return (
    <div
      {...stylex.props(styles.message, stylex.defaultMarker())}
      data-chat-message={message.id}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(message, e.clientX, e.clientY);
      }}
    >
      {timestamps && (
        <time
          {...stylex.props(styles.time)}
          dateTime={new Date(message.timestamp).toISOString()}
        >
          {time(message.timestamp)}
        </time>
      )}
      <div {...stylex.props(styles.messageBody)}>
        {showPlatform && (
          <span {...stylex.props(styles.platform)}>
            <PlatformIcon platform={message.platform} size={12} />
          </span>
        )}
        {message.badges.map((badge, i) => (
          <AuthorBadge
            key={i}
            badge={badge}
            assetOrigin={assetOrigin}
            appearance="workspace"
          />
        ))}
        <MenuTrigger
          handle={menu}
          payload={{ message, align: "start" }}
          render={
            <Button
              xstyle={[
                styles.author,
                styles.authorColor(
                  nameColors && message.color
                    ? message.color
                    : colors["--text"],
                ),
              ]}
              title={`Moderate ${message.author} on ${platformNames[message.platform]}`}
            />
          }
        >
          {message.author}
        </MenuTrigger>
        <span {...stylex.props(styles.colon)}>: </span>
        <ChatMessageContent
          appearance="workspace"
          fragments={message.fragments}
          animated={animated}
          animationBudget={animationBudget}
          size={20}
          assetOrigin={assetOrigin}
        />
      </div>
      <MenuTrigger
        handle={menu}
        payload={{ message, align: "end" }}
        render={
          <Button
            variant="quiet"
            size="icon"
            xstyle={styles.messageMenu}
            aria-label={`Actions for ${message.author}'s ${platformNames[message.platform]} message`}
            title="Message actions"
          />
        }
      >
        <MoreHorizontal size={14} />
      </MenuTrigger>
    </div>
  );
});

const feedbackTimeout = stylex.keyframes({ to: { transform: "scaleX(0)" } });
const styles = stylex.create({
  heading: { gap: space.xs, paddingInline: space.md },
  filter: {
    minWidth: 0,
    maxWidth: 112,
    gap: space.xs,
    paddingInline: space.xs,
  },
  readLabel: {
    maxWidth: 112,
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    overflow: "hidden",
    color: colors["--muted"],
  },
  headingIcon: { flexShrink: 0 },
  title: {
    flexShrink: 0,
    maxWidth: 40,
    overflow: "hidden",
    opacity: 1,
    transitionProperty: "max-width, opacity, margin-right",
    transitionDuration: {
      default: "160ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  titleHidden: {
    maxWidth: 0,
    opacity: 0,
    marginRight: `calc(-1 * ${space.xs})`,
  },
  emptyContent: { justifyContent: "center" },
  search: {
    display: "flex",
    alignItems: "center",
    flex: "0 1 28px",
    minWidth: 28,
    height: 28,
    overflow: "hidden",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: shape.control,
    color: colors["--muted"],
    transitionProperty: "flex-basis, background-color, border-color",
    transitionDuration: {
      default: "160ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  searchOpen: {
    flexBasis: "100%",
    backgroundColor: colors["--input"],
    borderColor: colors["--line"],
  },
  searchField: {
    display: "flex",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
    visibility: "hidden",
    opacity: 0,
    transitionProperty: "opacity, visibility",
    transitionDuration: {
      default: "120ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  searchFieldOpen: { visibility: "visible", opacity: 1 },
  searchInput: {
    borderWidth: 0,
    backgroundColor: "transparent",
    paddingBlock: space.xs,
    paddingInline: space.xs,
    flex: 1,
    fontSize: type.label,
    outline: { default: "none", ":focus-visible": "none" },
  },
  scroll: { paddingBlock: space.sm, paddingInline: space.xs },
  feedback: {
    display: "flex",
    position: "relative",
    alignItems: "center",
    gap: space.sm,
    fontSize: type.label,
    paddingBlock: space.sm,
    paddingInline: space.lg,
    backgroundColor: colors["--raised"],
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    "::after": {
      content: "",
      position: "absolute",
      bottom: 0,
      left: 0,
      width: "100%",
      height: 2,
      backgroundColor: "currentColor",
      opacity: 0.3,
      transformOrigin: "left",
      animationName: {
        default: feedbackTimeout,
        "@media (prefers-reduced-motion: reduce)": "none",
      },
      animationDuration: "1s",
      animationTimingFunction: "linear",
      animationFillMode: "forwards",
      pointerEvents: "none",
    },
  },
  error: { color: colors["--danger"], "::after": { display: "none" } },
  grow: { flex: 1, minWidth: 0, overflowWrap: "anywhere" },
  composer: {
    display: "flex",
    alignItems: "flex-end",
    gap: space.sm,
    paddingBlock: space.sm,
    paddingInline: space.sm,
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  recipient: { width: "auto", flexShrink: 0 },
  counter: {
    fontSize: type.caption,
    color: colors["--muted"],
    lineHeight: compactControl.height,
  },
  targetHint: {
    color: colors["--muted"],
    fontSize: type.caption,
    paddingInline: space.md,
    paddingBlock: space.xs,
  },
  textarea: {
    flex: 1,
    fieldSizing: "content",
    minHeight: compactControl.height,
    maxHeight: 64,
    resize: "none",
    paddingBlock: compactControl.paddingBlock,
    paddingInline: compactControl.paddingInline,
    fontSize: type.body,
    lineHeight: "18px",
    scrollbarWidth: "thin",
  },
  menuPerson: { display: "flex", alignItems: "center", gap: space.sm },
  menuName: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  message: {
    display: "flex",
    alignItems: "baseline",
    gap: space.sm,
    borderRadius: shape.control,
    paddingBlock: 1,
    paddingInline: space.sm,
    position: "relative",
    lineHeight: 1.35,
    fontSize: 13,
    backgroundColor: {
      default: "transparent",
      ":hover": colors["--hover"],
      ":focus-within": colors["--hover"],
    },
  },
  time: {
    color: colors["--muted"],
    fontSize: type.caption,
    fontVariantNumeric: "tabular-nums",
    flexShrink: 0,
    paddingTop: 2,
  },
  messageBody: {
    flex: 1,
    minWidth: 0,
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
    paddingRight: 24,
  },
  platform: {
    display: "inline-block",
    verticalAlign: "-0.1em",
    marginRight: space.xs,
  },
  author: {
    display: "inline",
    borderWidth: 0,
    paddingBlock: 0,
    paddingInline: 0,
    minHeight: 0,
    backgroundColor: {
      default: "transparent",
      ":hover:not(:disabled)": "transparent",
    },
    fontSize: "inherit",
    fontWeight: 600,
    borderRadius: 2,
    textDecoration: { default: "none", ":hover": "underline" },
  },
  authorColor: (color: string) => ({
    color: `oklch(from ${color} ${chatText.nameLightness} c h)`,
  }),
  colon: { color: colors["--muted"] },
  messageMenu: {
    opacity: {
      default: 0,
      [stylex.when.ancestor(":hover")]: 1,
      [stylex.when.ancestor(":focus-within")]: 1,
      "@media (hover: none)": 1,
    },
    position: "absolute",
    right: 3,
    top: 2,
    backgroundColor: colors["--hover"],
  },
});
