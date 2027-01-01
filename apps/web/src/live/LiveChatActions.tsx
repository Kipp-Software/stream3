import { MenuItem, MenuSeparator } from "../ui/Menu";
import {
  Clock3,
  MessageSquare,
  Shield,
  Trash2,
  ArrowUpRight,
} from "lucide-react";
import {
  liveCapabilities,
  type AccountConnection,
  type AccountProvider,
  type ChatMessage,
  type LiveCommand,
} from "@stream3/contracts";

/** Message actions follow the selected message's platform and granted account scopes. */
export function LiveChatActions({
  message,
  account,
  online,
  pending,
  onReply,
  onCommand,
  onConnections,
}: {
  message: ChatMessage;
  account?: AccountConnection;
  online: boolean;
  pending: boolean;
  onReply: () => void;
  onCommand: (command: LiveCommand) => void;
  onConnections: (provider: AccountProvider) => void;
}) {
  const capable =
    account?.provider === message.platform ? liveCapabilities(account) : null;
  const self = message.authorId === account?.accountId;
  const unavailable =
    !online ||
    pending ||
    (account?.provider === "youtube" && account.events === "waiting");
  return (
    <>
      {capable?.send && (
        <MenuItem disabled={unavailable} onClick={onReply}>
          <MessageSquare size={13} /> Reply
        </MenuItem>
      )}
      {capable?.delete && (
        <MenuItem
          disabled={unavailable}
          onClick={() =>
            onCommand({
              provider: message.platform,
              action: "delete",
              target: message.id,
            })
          }
        >
          <Trash2 size={13} /> Delete message
        </MenuItem>
      )}
      {capable?.timeout && !self && (
        <>
          <MenuSeparator />
          {[60, 600, 3600].map((duration) => (
            <MenuItem
              key={duration}
              disabled={unavailable}
              onClick={() =>
                onCommand({
                  provider: message.platform,
                  action: "timeout",
                  target: message.id,
                  duration,
                })
              }
            >
              <Clock3 size={13} /> Timeout{" "}
              {duration < 3600 ? `${duration / 60} min` : "1 hour"}
            </MenuItem>
          ))}
        </>
      )}
      {capable?.ban && !self && (
        <MenuItem
          danger
          disabled={unavailable}
          onClick={() =>
            onCommand({
              provider: message.platform,
              action: "ban",
              target: message.id,
            })
          }
        >
          <Shield size={13} /> Ban user
        </MenuItem>
      )}
      {(!capable || (!capable.delete && !capable.ban)) && (
        <MenuItem onClick={() => onConnections(message.platform)}>
          Enable moderation <ArrowUpRight size={12} />
        </MenuItem>
      )}
    </>
  );
}
