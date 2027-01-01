import { useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { AlertCircle, Check, ExternalLink } from "lucide-react";
import {
  canBroadcast,
  liveCapabilities,
  platformNames,
  twitchOperationalDescriptors,
  twitchOperationalSubscriptionLabels,
  type ApiAction,
  type AccountProvider,
  type AccountConnection,
  type AccountLogin,
  type KickBotStatus,
  type TwitchBotStatus,
  type YoutubeBotStatus,
} from "@stream3/contracts";
import { copyText } from "../clipboard";
import { ChannelEmoteObservations } from "./ChannelEmoteObservations";
import { TwitchHypeTrainObservations } from "./TwitchHypeTrainObservations";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { useControlDisabled } from "../ui/Fieldset";
import { Inspector } from "../ui/Inspector";
import { Spinner } from "../ui/Spinner";
import { Status } from "../ui/Status";
import { StatusRegion } from "../ui/StatusRegion";
import { Text } from "../ui/Text";
import { integrationStyles as layout } from "../ui/integration.styles";
import { colors, space } from "../ui/tokens.stylex";
import { useLocalAction } from "../ui/useLocalAction";

const setupInstructions: Record<AccountProvider, string> = {
  twitch:
    "Set STREAM3_TWITCH_CLIENT_ID to a public Twitch client ID, or remove the override to use the bundled client.",
  youtube:
    "Enable YouTube Data API v3 and register a desktop OAuth client. Set STREAM3_YOUTUBE_CLIENT_ID on the host. If Google provides a client secret, set STREAM3_YOUTUBE_CLIENT_SECRET too.",
  kick: "Set STREAM3_RELAY_URL and STREAM3_RELAY_KEY on the host. The gateway needs a registered Kick app and a public HTTPS address for sign-in and webhooks.",
};

const statusLabels = {
  disconnected: "Not connected",
  authorizing: "Signing in",
  connected: "Connected",
  reconnecting: "Restoring session",
  "auth-required": "Reconnect needed",
  error: "Needs attention",
};
const eventLabels = {
  offline: "Chat and alerts offline",
  connecting: "Connecting chat and alerts",
  listening: "Chat and alerts active",
  waiting: "Waiting for live",
  degraded: "Chat or alerts need attention",
};

type Bot = TwitchBotStatus | KickBotStatus | YoutubeBotStatus;

function channelAccess(account: AccountConnection) {
  const access = liveCapabilities(account);
  const broadcast = canBroadcast(account);
  const missingOperational =
    account.provider === "twitch"
      ? twitchOperationalDescriptors.filter(
          (item) =>
            !item.authorization.every((group) =>
              group.some((scope) => account.scopes.includes(scope)),
            ),
        )
      : [];
  const needsLiveAccess =
    missingOperational.length > 0 ||
    !broadcast ||
    !access.send ||
    !access.delete ||
    !access.ban ||
    !access.title ||
    (account.provider === "twitch" &&
      (!access.mode ||
        !account.scopes.includes("channel:read:subscriptions") ||
        !account.scopes.includes("moderator:manage:announcements") ||
        !account.scopes.includes("channel:manage:redemptions") ||
        !account.scopes.includes("channel:manage:power_ups") ||
        !account.scopes.includes("bits:read") ||
        !account.scopes.includes("channel:manage:polls") ||
        !account.scopes.includes("channel:manage:predictions") ||
        !account.scopes.includes("moderator:manage:shield_mode") ||
        !account.scopes.includes("moderator:manage:shoutouts") ||
        !account.scopes.includes("channel:manage:raids") ||
        !account.scopes.includes("moderator:manage:warnings") ||
        !account.scopes.includes("moderator:manage:suspicious_users") ||
        !account.scopes.includes("moderator:manage:banned_users") ||
        !account.scopes.includes("channel:manage:moderators") ||
        !account.scopes.includes("channel:manage:vips")));

  return { needsLiveAccess, missingOperational, broadcast };
}

type AccountProps = {
  provider: AccountProvider;
  request: ApiAction;
  disabled: boolean;
  sharedHint?: string | null;
} & (
  | { accountRole: "broadcaster"; account?: AccountConnection }
  | { accountRole: "bot"; account?: Bot }
);

/** Keep browser handoffs and pending commands separate for each account. */
export function AccountRow({
  provider,
  account,
  accountRole: role,
  request,
  disabled,
  sharedHint,
}: AccountProps) {
  const { run, pending } = useLocalAction(request);
  const offline = useControlDisabled();
  const [login, setLogin] = useState<AccountLogin | null>(null);
  const [browserError, setBrowserError] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const finalFocus = useRef<HTMLElement>(null);
  const [disconnect, setDisconnect] = useState<{
    id: string;
    trigger: HTMLButtonElement;
  } | null>(null);
  if (
    disconnect &&
    (offline ||
      account?.accountId !== disconnect.id ||
      account.status === "authorizing" ||
      account.status === "disconnected")
  )
    setDisconnect(null);
  const [lastStatus, setLastStatus] = useState(account?.status);
  if (lastStatus !== account?.status) {
    setLastStatus(account?.status);
    if (lastStatus === "authorizing") setLogin(null);
  }
  const bot = role === "bot";
  const name = platformNames[provider];
  const target = { provider, role };
  const heading = (
    <h3
      ref={headingRef}
      tabIndex={-1}
      data-connection-heading={bot ? `${provider}-bot` : provider}
      {...stylex.props(layout.sectionTitle, layout.focusTarget)}
    >
      {bot ? "Chat bot" : "Broadcast channel"}
    </h3>
  );
  if (!account)
    return (
      <div {...stylex.props(styles.row)}>
        {heading}
        <Text tone="muted" size="small">
          {bot
            ? provider === "youtube"
              ? "YouTube bot account status is unavailable. Reconnect to the host to try again."
              : `Update the connected host to manage a ${name} bot.`
            : `Reconnect the host to manage ${name}.`}
        </Text>
      </div>
    );

  const authorizing = account.status === "authorizing";
  const restoring = account.status === "reconnecting";
  const attention =
    account.status === "error" || account.status === "auth-required";
  const connected = account.status === "connected";
  const access = !bot && connected ? channelAccess(account) : null;
  const canSend = bot && liveCapabilities(account).send;
  const repair =
    connected &&
    (access
      ? access.needsLiveAccess
      : !canSend ||
        (provider === "twitch" &&
          !account.scopes.includes("moderator:manage:announcements")));
  const signedIn = !!account.accountId && account.status !== "disconnected";
  const label = repair
    ? bot
      ? "Update bot permissions"
      : "Update permissions"
    : signedIn
      ? bot
        ? "Reconnect bot"
        : "Reconnect"
      : bot
        ? "Connect bot"
        : "Connect channel";
  const busy = disabled || !!pending;
  const service = bot ? `${name} bot` : name;

  async function open(url: string) {
    setBrowserError("");
    try {
      if (window.stream3) await window.stream3.openExternal(url);
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      setBrowserError("Could not open the browser. Try opening sign-in again.");
    }
  }
  async function connect() {
    setBrowserError("");
    setLogin(null);
    const result = await run(
      `Connecting ${service}`,
      "/api/accounts/connect",
      target,
    );
    if (!result) return;
    setLogin(result);
    if (!bot) await open(result.url);
  }
  return (
    <div {...stylex.props(styles.row)}>
      <div {...stylex.props(styles.summary)}>
        <div {...stylex.props(styles.identity)}>
          <div {...stylex.props(styles.line)}>
            {heading}
            <Status
              as="output"
              tone={attention ? "danger" : connected ? "success" : "muted"}
            >
              {authorizing || restoring ? (
                <Spinner size={12} />
              ) : connected ? (
                <Check size={13} aria-hidden="true" />
              ) : attention ? (
                <AlertCircle size={13} aria-hidden="true" />
              ) : null}
              {!account.configured && account.status === "disconnected"
                ? "Setup required"
                : statusLabels[account.status]}
            </Status>
          </div>
          {signedIn && account.displayName && (
            <Text xstyle={styles.name}>{account.displayName}</Text>
          )}
          {account.status === "disconnected" && account.configured && (
            <Text tone="muted">
              {bot
                ? "Optional. Send messages from a separate account."
                : "Sign in to stream, read chat and receive alerts."}
            </Text>
          )}
          {connected && !bot && (
            <Text size="small" tone="muted">
              {provider === "twitch" &&
              !account.scopes.includes("user:read:chat")
                ? "Reconnect to enable chat"
                : eventLabels[account.events]}
            </Text>
          )}
          {connected && bot && (
            <Text size="small" tone={canSend ? "muted" : "warning"}>
              {canSend
                ? "Can send chat messages."
                : "Update bot permissions to send chat messages."}
            </Text>
          )}
        </div>
        <ActionGroup>
          {authorizing ? (
            <Button
              loading={pending === "Canceling sign-in"}
              size="small"
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                const result = await run(
                  "Canceling sign-in",
                  "/api/accounts/cancel",
                  target,
                );
                if (result?.ok) setLogin(null);
              }}
            >
              {bot ? "Cancel bot sign-in" : "Cancel sign-in"}
            </Button>
          ) : (
            <>
              {!restoring && (
                <Button
                  loading={pending === `Connecting ${service}`}
                  size="small"
                  variant={
                    bot || (connected && !repair) ? "secondary" : "primary"
                  }
                  disabled={busy || !account.configured}
                  title={
                    !account.configured
                      ? (account.setupHint ?? undefined)
                      : access?.needsLiveAccess
                        ? "Allow broadcasting, chat, moderation, and stream titles"
                        : undefined
                  }
                  onClick={() => void connect()}
                >
                  {label}
                </Button>
              )}
              {signedIn && (
                <>
                  <Inspector
                    title={bot ? "Bot account details" : "Account details"}
                  >
                    <Text as="p">
                      {account.displayName ?? name} · {account.accountId}
                    </Text>
                    {account.connectedAt && (
                      <Text as="p" tone="muted">
                        Connected{" "}
                        {new Date(account.connectedAt).toLocaleDateString()}
                      </Text>
                    )}
                    {role === "bot" && account.provider === "twitch" && (
                      <TwitchBotDetails account={account} />
                    )}
                    {role === "broadcaster" && provider === "twitch" && (
                      <TwitchHypeTrainObservations
                        account={account}
                        run={request}
                        disabled={busy}
                      />
                    )}
                  </Inspector>
                  <Button
                    size="small"
                    variant="quiet"
                    disabled={busy}
                    onClick={(event) => {
                      if (!account.accountId) return;
                      finalFocus.current = headingRef.current;
                      setDisconnect({
                        id: account.accountId,
                        trigger: event.currentTarget,
                      });
                    }}
                  >
                    {bot ? "Disconnect bot" : "Disconnect"}
                  </Button>
                </>
              )}
            </>
          )}
        </ActionGroup>
      </div>

      {account.setupHint &&
        !account.configured &&
        account.setupHint !== sharedHint && (
          <ActionGroup>
            <Text tone="muted" xstyle={styles.name}>
              {account.setupHint}
            </Text>
            {!bot && (
              <Inspector title={`${name} sign-in setup`} label="Setup details">
                <Text as="p">{setupInstructions[provider]}</Text>
                <Text as="p" tone="muted">
                  Restart the host after updating its configuration.
                </Text>
              </Inspector>
            )}
          </ActionGroup>
        )}
      {access && !access.broadcast && (
        <Text tone="warning">Update permissions to broadcast on {name}.</Text>
      )}
      {access && access.missingOperational.length > 0 && (
        <Text as="output" size="small" tone="warning">
          Missing event permissions for{" "}
          {access.missingOperational
            .map((item) => twitchOperationalSubscriptionLabels[item.type])
            .join(", ")}
          .
        </Text>
      )}
      {authorizing && (
        <StatusRegion xstyle={styles.login}>
          {!login ? (
            <Text tone="muted">
              {pending
                ? "Requesting sign-in…"
                : "Cancel and reconnect to get a new sign-in link."}
            </Text>
          ) : (
            <>
              {bot ? (
                <BotSignIn url={login.url} />
              ) : (
                <ActionGroup>
                  <Text>Finish signing in through your browser.</Text>
                  {window.stream3 ? (
                    <Button
                      size="small"
                      variant="secondary"
                      onClick={() => void open(login.url)}
                    >
                      <ExternalLink size={13} aria-hidden="true" /> Open sign-in
                    </Button>
                  ) : (
                    <a
                      href={login.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      {...stylex.props(styles.link)}
                    >
                      Open sign-in
                    </a>
                  )}
                </ActionGroup>
              )}
              {login.userCode && (
                <Field size="reading" label="Activation code">
                  <Input
                    readOnly
                    value={login.userCode}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </Field>
              )}
              <Text size="small" tone="muted">
                Sign-in expires at{" "}
                {new Date(login.expiresAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                .
              </Text>
              {browserError && (
                <Text tone="danger" role="alert">
                  {browserError}
                </Text>
              )}
            </>
          )}
        </StatusRegion>
      )}
      {account.error && (
        <Text tone="danger" role="alert" xstyle={styles.name}>
          {account.error}
        </Text>
      )}
      {account.eventError && account.eventError !== account.error && (
        <Text tone="danger" role="alert" xstyle={styles.name}>
          {account.eventError}
        </Text>
      )}
      {account.chatSourceError && (
        <Text tone="warning">{account.chatSourceError}</Text>
      )}
      {!bot &&
        (provider === "twitch" || provider === "kick") &&
        (account.accountId || account.emoteEvents) && (
          <ChannelEmoteObservations account={account} />
        )}
      {disconnect && (
        <ConfirmDialog
          title={`Disconnect ${account.displayName ?? service}?`}
          description={
            bot
              ? "This removes the saved bot sign-in. Your channel is unaffected."
              : "This removes the saved sign-in and stops chat, alerts and metrics for this channel."
          }
          confirmLabel="Disconnect"
          finalFocus={finalFocus}
          busy={!!pending}
          disabled={disabled}
          onClose={() => {
            if (!disconnect.trigger.disabled)
              finalFocus.current = disconnect.trigger;
            setDisconnect(null);
          }}
          onConfirm={async () => {
            const result = await run(
              "Disconnecting",
              "/api/accounts/disconnect",
              { ...target, accountId: disconnect.id },
            );
            if (result?.ok) setLogin(null);
            setDisconnect(null);
          }}
        />
      )}
    </div>
  );
}

function BotSignIn({ url }: { url: string }) {
  const linkInput = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <>
      <Field
        size="reading"
        label="Bot sign-in link"
        description="Open this link in a private window and sign in as your bot."
      >
        <div {...stylex.props(styles.line)}>
          <Input
            ref={linkInput}
            xstyle={styles.linkInput}
            value={url}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                await copyText(url);
                setCopy("copied");
              } catch {
                linkInput.current?.focus();
                linkInput.current?.select();
                setCopy("failed");
              }
            }}
          >
            {copy === "copied" ? "Copied" : "Copy link"}
          </Button>
        </div>
      </Field>
      {copy === "failed" && (
        <Text tone="danger" role="alert">
          Copy the selected link manually.
        </Text>
      )}
    </>
  );
}

function TwitchBotDetails({ account }: { account: TwitchBotStatus }) {
  return (
    <>
      <Field label="Sending">
        <Text size="small" tone="muted">
          {!account.scopes.includes("user:write:chat") ||
          !account.scopes.includes("moderator:manage:announcements")
            ? "Update bot permissions for messages and announcements."
            : "Chat and announcements allowed. Announcements and pins also require broadcaster or moderator privileges."}
        </Text>
      </Field>
      <Field label="Chat">
        <Text size="small" tone="muted">
          {account.events === "listening"
            ? "Receiving chat"
            : account.events === "connecting"
              ? "Connecting to chat…"
              : account.eventError ||
                "Connect your channel and give the bot permission to read chat."}
        </Text>
      </Field>
      <Field label="Whispers">
        <Text size="small" tone="muted">
          {account.whisperEvents.status === "listening"
            ? "Receiving whispers"
            : account.whisperEvents.error ||
              (account.whisperEvents.status === "connecting"
                ? "Connecting to whispers…"
                : "Offline. Grant permission to read or manage whispers.")}
        </Text>
      </Field>
    </>
  );
}

const styles = stylex.create({
  row: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    paddingBlock: space.xl,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  summary: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.lg,
  },
  identity: { display: "grid", gap: space.xs, minWidth: 0 },
  line: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
  },
  name: { overflowWrap: "anywhere" },
  login: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    paddingLeft: space.lg,
    borderLeftWidth: 2,
    borderLeftStyle: "solid",
    borderLeftColor: colors["--line"],
  },
  link: { color: colors["--text"] },
  linkInput: { flex: 1, minWidth: 120 },
});
