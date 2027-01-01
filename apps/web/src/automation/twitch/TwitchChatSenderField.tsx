import type {
  AccountConnection,
  TwitchBotStatus,
  TwitchChatSender,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";
import { automationForm } from "../form.styles";

export function TwitchChatSenderField({
  sender = "user",
  fallback,
  mode,
  accounts,
  bot,
  change,
}: {
  sender?: TwitchChatSender;
  fallback?: boolean;
  mode: "send" | "pin" | "announcement";
  accounts: readonly AccountConnection[];
  bot?: TwitchBotStatus;
  change: (sender: TwitchChatSender, fallback?: boolean) => void;
}) {
  const broadcaster = accounts.find((account) => account.provider === "twitch");
  const selected = sender === "bot" ? bot : broadcaster;
  const scopes =
    mode === "announcement"
      ? ["moderator:manage:announcements"]
      : mode === "pin"
        ? ["user:write:chat", "moderator:manage:chat_messages"]
        : ["user:write:chat"];
  const permission =
    mode === "announcement"
      ? "announcement management"
      : mode === "pin"
        ? "chat write and chat message management"
        : "chat write";
  const missing =
    selected?.status === "connected" &&
    scopes.some((scope) => !selected.scopes.includes(scope));
  return (
    <>
      <Field label="Send as" layout="row" xstyle={automationForm.field}>
        <Select
          value={sender}
          options={[
            { value: "user", label: "Connected broadcaster" },
            { value: "bot", label: "Connected bot account" },
          ]}
          onValueChange={(value) => change(value as TwitchChatSender)}
        />
      </Field>
      {sender === "bot" && (
        <CheckboxField
          label="Fallback to connected broadcaster"
          checked={fallback ?? false}
          onCheckedChange={(fallback) => change(sender, fallback)}
        />
      )}
      {broadcaster?.status !== "connected" && (
        <Text as="output" size="small" tone="warning">
          Connect the Twitch broadcaster in Connections to choose the target
          channel.
        </Text>
      )}
      {sender === "bot" && !bot ? (
        <Text as="output" size="small" tone="warning">
          Update the connected host to manage a Twitch bot account.
        </Text>
      ) : selected?.status !== "connected" ? (
        sender === "bot" && (
          <Text as="output" size="small" tone="warning">
            Connect the Twitch bot account in Connections to use this sender.
          </Text>
        )
      ) : missing ? (
        <Text as="output" size="small" tone="warning">
          Reconnect the Twitch {sender === "bot" ? "bot" : "broadcaster"} in
          Connections with {permission} access.
        </Text>
      ) : sender === "bot" ? (
        <Text size="small" tone="muted">
          Selected bot: {bot?.displayName || "Connected bot account"}.
        </Text>
      ) : null}
      {selected?.error && (
        <Text as="output" size="small" tone="warning">
          {selected.error}
        </Text>
      )}
      {sender === "bot" && mode !== "send" && (
        <Text size="small" tone="muted">
          The bot must be the broadcaster or a moderator in this channel. Twitch
          checks that permission when sending.
        </Text>
      )}
      {sender === "bot" &&
        fallback &&
        broadcaster?.status === "connected" &&
        scopes.some((scope) => !broadcaster.scopes.includes(scope)) && (
          <Text as="output" size="small" tone="warning">
            Broadcaster fallback is unavailable until the broadcaster grants{" "}
            {permission} access.
          </Text>
        )}
    </>
  );
}
