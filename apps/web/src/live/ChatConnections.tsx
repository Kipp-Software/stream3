import * as stylex from "@stylexjs/stylex";
import { platformNames, type AccountProvider } from "@stream3/contracts";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../ui/Button";
import { Popover, PopoverPanel, PopoverTrigger } from "../ui/Popover";
import { StatusDot } from "../ui/StatusDot";
import { colors, space, type } from "../ui/tokens.stylex";
import { chatSummary, type chatChannel } from "./chat-health";
import { PlatformIcon, type Request } from "./shared";

export function ChatConnections({
  hidden,
  channels,
  sources,
  connected,
  online,
  request,
  onConnections,
}: {
  hidden: boolean;
  channels: ReturnType<typeof chatChannel>[];
  sources: { id: string; accountId?: string | null }[];
  connected: boolean;
  online: boolean;
  request: Request;
  onConnections: (provider?: AccountProvider) => void;
}) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Header search takes the trigger's space while a refresh may still finish.
  if (hidden) return null;
  const summary = chatSummary(channels, sources.length, connected);
  const connect = (provider?: AccountProvider) => {
    setOpen(false);
    onConnections(provider);
  };
  const refresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      await request("/api/accounts/youtube/refresh", {});
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not refresh YouTube.",
      );
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="quiet" size="small" xstyle={styles.trigger} />}
        aria-label={`Chat connections, ${summary.label}`}
        title="Chat connections"
      >
        <StatusDot tone={summary.tone} />
        {summary.label}
      </PopoverTrigger>
      <PopoverPanel title="Chat connections" width={300}>
        <div {...stylex.props(styles.list)}>
          {!connected && (
            <output {...stylex.props(styles.detail)}>
              Reconnecting to chat…
            </output>
          )}
          {channels.map(({ account, label, state, issue, readOnly }) => (
            <div key={account.provider} {...stylex.props(styles.row)}>
              <PlatformIcon platform={account.provider} size={14} />
              <div {...stylex.props(styles.channel)}>
                <strong>{platformNames[account.provider]}</strong>
                <div {...stylex.props(styles.detail)}>{label}</div>
                {issue && account.eventError && (
                  <div {...stylex.props(styles.error)}>
                    {account.eventError}
                  </div>
                )}
                {account.provider === "youtube" && error && (
                  <div role="alert" {...stylex.props(styles.error)}>
                    {error}
                  </div>
                )}
              </div>
              {account.provider === "youtube" && state !== "listening" && (
                <IconButton
                  type="button"
                  variant="quiet"
                  label="Refresh YouTube"
                  loading={refreshing}
                  disabled={!online}
                  onClick={() => void refresh()}
                >
                  <RefreshCw size={14} />
                </IconButton>
              )}
              {issue && (
                <Button
                  type="button"
                  variant="secondary"
                  size="small"
                  onClick={() => connect(account.provider)}
                >
                  {readOnly || state === "permissions" ? "Reconnect" : "Check"}
                  <ArrowUpRight size={12} />
                </Button>
              )}
            </div>
          ))}
          {sources.map((source) => (
            <div key={source.id} {...stylex.props(styles.row)}>
              <div {...stylex.props(styles.channel)}>
                {source.accountId || source.id}
              </div>
              <span {...stylex.props(styles.detail)}>Read only</span>
            </div>
          ))}
        </div>
        <div {...stylex.props(styles.footer)}>
          <Button
            type="button"
            variant="quiet"
            size="small"
            onClick={() => connect()}
          >
            Open Connections <ArrowUpRight size={12} />
          </Button>
        </div>
      </PopoverPanel>
    </Popover>
  );
}

const styles = stylex.create({
  trigger: {
    marginLeft: "auto",
    flexShrink: 0,
    whiteSpace: "nowrap",
    gap: space.sm,
    paddingInline: space.xs,
    fontSize: type.label,
  },
  list: { overflowY: "auto", paddingBlock: space.sm, paddingInline: space.lg },
  row: {
    display: "flex",
    gap: space.md,
    alignItems: "center",
    paddingBlock: space.sm,
  },
  channel: { minWidth: 0, flex: 1, overflowWrap: "anywhere" },
  detail: { fontSize: type.label, color: colors["--muted"] },
  error: { fontSize: type.label, color: colors["--danger"] },
  footer: {
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingBlock: space.sm,
    paddingInline: space.sm,
  },
});
