import * as stylex from "@stylexjs/stylex";
import { PlatformIcon } from "../ui/PlatformIcon";
import { AuthorBadge, ChatMessageContent } from "../ui/ChatContent";
import { memo, useMemo, useRef } from "react";
import { useChatScrollMotion } from "./chat-scroll";
import {
  defaultChatSettings,
  chatAnimations,
  chatAnimationBudget,
  visibleChatMessages,
  type ChatMessage,
  type ExternalChatRow,
  type OverlayLayer,
} from "@stream3/contracts";

export { useChatFeed } from "./chat-feed";
import { useChatTime } from "./chat-feed";

const exampleMessages: ChatMessage[] = [
  {
    id: "sample-twitch",
    platform: "twitch",
    channelId: "preview",
    authorId: "1",
    author: "CozyViewer",
    color: "#bf94ff",
    badges: [{ label: "Subscriber" }],
    fragments: [{ text: "Love the stream! 💜" }],
    timestamp: 0,
    receivedAt: 0,
  },
  {
    id: "sample-youtube",
    platform: "youtube",
    channelId: "preview",
    authorId: "2",
    author: "PixelPal",
    badges: [{ label: "Member" }],
    fragments: [{ text: "Watching from YouTube 👋" }],
    timestamp: 0,
    receivedAt: 0,
  },
  {
    id: "sample-kick",
    platform: "kick",
    channelId: "preview",
    authorId: "3",
    author: "GoodCompany",
    color: "#6ed6a4",
    badges: [],
    fragments: [{ text: "Let’s go!" }],
    timestamp: 0,
    receivedAt: 0,
  },
];

export function ChatLayer({
  layer,
  messages,
  external,
  sampleTime,
  editing = false,
  assetOrigin = "",
  connected = true,
  animationBudget = chatAnimationBudget,
}: {
  layer: OverlayLayer;
  messages: ChatMessage[];
  external?: readonly ExternalChatRow[];
  sampleTime?: number;
  editing?: boolean;
  assetOrigin?: string;
  connected?: boolean;
  animationBudget?: number;
}) {
  const settings = useMemo(
    () => ({ ...defaultChatSettings(), ...layer.chat }),
    [layer.chat],
  );
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const time = useChatTime(
    sampleTime === undefined && settings.lifetimeSeconds > 0,
  );
  const now = sampleTime ?? time;
  const visible = visibleChatMessages(messages, settings, now);
  const externalRows =
    external?.filter(
      (row) =>
        settings.externalSources?.includes(row.source) &&
        (!settings.lifetimeSeconds ||
          now - row.timestamp < settings.lifetimeSeconds * 1000),
    ) ?? [];
  const sample =
    editing &&
    sampleTime === undefined &&
    !visible.length &&
    !externalRows.length;
  const sampleLabel = !connected
    ? "Editor sample | live feed reconnecting"
    : messages.some((message) => settings.platforms.includes(message.platform))
      ? "Editor sample | recent messages expired"
      : "Editor sample | waiting for live chat";
  const shown = sample
    ? visibleChatMessages(
        exampleMessages,
        { ...settings, lifetimeSeconds: 0 },
        now,
      )
    : visible;
  const animations = chatAnimations(shown, settings.direction, animationBudget);
  const chronological = externalRows.length
    ? [...shown, ...externalRows]
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-settings.maxMessages)
    : undefined;
  const rows = chronological
    ? settings.direction === "top"
      ? chronological.reverse()
      : chronological
    : shown;
  const messageIds = rows.map((message) => message.id).join("\n");
  useChatScrollMotion({
    viewport,
    track,
    messageIds,
    direction: settings.direction,
    smooth: settings.scrollBehavior === "smooth",
    durationMs: settings.scrollDurationMs,
    resetKey: JSON.stringify([
      settings.direction,
      settings.layout,
      settings.gap,
      settings.padding,
      settings.emoteSize,
      settings.showPlatform,
      settings.showBadges,
      settings.showTimestamp,
      settings.messageBackground,
      layer.width,
      layer.height,
      layer.fontSize,
    ]),
  });
  return (
    <div {...stylex.props(styles.frame, styles.padding(settings.padding))}>
      <div ref={viewport} {...stylex.props(styles.viewport)}>
        <div
          ref={track}
          {...stylex.props(
            styles.track,
            settings.direction === "bottom" && styles.bottom,
            styles.gap(settings.gap),
          )}
        >
          {sample && (
            <div {...stylex.props(styles.previewLabel)}>{sampleLabel}</div>
          )}
          {rows.map((message) =>
            "body" in message ? (
              <div
                key={message.id}
                data-chat-message={message.id}
                {...stylex.props(
                  styles.message,
                  entryStyles[settings.entryAnimation],
                  styles.background(settings.messageBackground),
                  styles.radius(layer.radius),
                  settings.messageBackground !== "transparent" &&
                    styles.messagePadding,
                )}
              >
                {settings.showTimestamp && (
                  <time {...stylex.props(styles.time)}>
                    {new Date(message.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                )}
                <span
                  {...stylex.props(
                    styles.authorLine,
                    settings.layout === "stacked" && styles.stacked,
                  )}
                >
                  {settings.showPlatform && <span>{message.label} / </span>}
                  <strong {...stylex.props(styles.author)}>
                    {message.author}
                  </strong>
                  {settings.layout === "inline" && ": "}
                </span>
                <span {...stylex.props(styles.messageContent)}>
                  {message.body}
                </span>
              </div>
            ) : (
              <ChatRow
                key={message.id}
                message={message}
                settings={settings}
                assetOrigin={assetOrigin}
                radius={layer.radius}
                animationBudget={animations.get(message.id) ?? 0}
              />
            ),
          )}
        </div>
      </div>
    </div>
  );
}
const ChatRow = memo(function ChatRow({
  message,
  settings,
  assetOrigin,
  radius,
  animationBudget,
}: {
  message: ChatMessage;
  settings: ReturnType<typeof defaultChatSettings>;
  assetOrigin: string;
  radius: number;
  animationBudget: number;
}) {
  return (
    <div
      data-chat-message={message.id}
      {...stylex.props(
        styles.message,
        entryStyles[settings.entryAnimation],
        styles.background(settings.messageBackground),
        styles.radius(radius),
        settings.messageBackground !== "transparent" && styles.messagePadding,
      )}
    >
      <span
        {...stylex.props(
          styles.authorLine,
          settings.layout === "stacked" && styles.stacked,
        )}
      >
        {settings.showTimestamp && (
          <time
            {...stylex.props(styles.time)}
            dateTime={new Date(message.timestamp).toISOString()}
          >
            {new Date(message.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        )}
        {settings.showPlatform && (
          <PlatformIcon
            platform={message.platform}
            appearance="broadcast"
            xstyle={styles.platform}
            size="1em"
          />
        )}
        {settings.showBadges &&
          message.badges.map((badge, i) => (
            <AuthorBadge key={i} badge={badge} assetOrigin={assetOrigin} />
          ))}
        <strong
          {...stylex.props(
            styles.author,
            settings.useNameColors &&
              !!message.color &&
              styles.nameColor(message.color),
          )}
        >
          {message.author}
        </strong>
        {settings.layout === "inline" && <span>: </span>}
      </span>
      <span {...stylex.props(styles.messageContent)}>
        <ChatMessageContent
          fragments={message.fragments}
          providers={settings.emoteProviders}
          animated={settings.animatedEmotes}
          animationBudget={animationBudget}
          size={settings.emoteSize}
          assetOrigin={assetOrigin}
        />
      </span>
    </div>
  );
});

const fade = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
const slide = stylex.keyframes({
  from: { opacity: 0, transform: "translateY(8px)" },
  to: { opacity: 1, transform: "translateY(0)" },
});
const entryStyles = stylex.create({
  none: { animationName: "none" },
  fade: {
    animationName: {
      default: fade,
      "@media (prefers-reduced-motion: reduce)": "none",
    },
  },
  slide: {
    animationName: {
      default: slide,
      "@media (prefers-reduced-motion: reduce)": "none",
    },
  },
});
const styles = stylex.create({
  frame: {
    width: "100%",
    height: "100%",
    display: "block",
    overflow: "hidden",
    lineHeight: 1.35,
    textAlign: "left",
  },
  padding: (padding: number) => ({
    paddingBlock: padding,
    paddingInline: padding,
  }),
  viewport: {
    position: "relative",
    width: "100%",
    height: "100%",
    overflow: "clip",
  },
  track: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    minHeight: "100%",
    display: "flex",
    flexDirection: "column",
  },
  bottom: { top: "auto", bottom: 0, justifyContent: "flex-end" },
  gap: (gap: number) => ({ gap }),
  previewLabel: { fontSize: "0.6em", opacity: 0.6, flexShrink: 0 },
  message: {
    flex: "0 0 auto",
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
    paddingBlock: 0,
    paddingInline: 0,
    animationDuration: "140ms",
    animationTimingFunction: "ease-out",
  },
  background: (backgroundColor: string) => ({ backgroundColor }),
  radius: (borderRadius: number) => ({ borderRadius }),
  messagePadding: { paddingBlock: "0.35em", paddingInline: "0.5em" },
  authorLine: { display: "inline", whiteSpace: "normal", overflow: "visible" },
  stacked: { display: "block", marginBottom: "0.15em" },
  time: { fontSize: "0.65em", marginRight: "0.6em", opacity: 0.65 },
  platform: {
    display: "inline-block",
    verticalAlign: "-0.12em",
    marginRight: "0.3em",
  },
  author: { fontWeight: 700 },
  nameColor: (color: string) => ({ color }),
  messageContent: { overflow: "visible" },
});
