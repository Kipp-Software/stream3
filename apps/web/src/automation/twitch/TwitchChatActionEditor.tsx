import { TwitchChatSenderField } from "./TwitchChatSenderField";
import { useRef } from "react";
import {
  twitchAnnouncementColors,
  parseWholeDecimal,
  twitchPinDurationError,
  type TwitchChatOperation,
  type AccountConnection,
  type TwitchBotStatus,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function TwitchChatActionEditor({
  operation: op,
  change,
  accounts,
  twitchBot,
}: {
  operation: TwitchChatOperation;
  change: (op: TwitchChatOperation) => void;
  accounts: readonly AccountConnection[];
  twitchBot?: TwitchBotStatus;
}) {
  const duration = useRef<number | string>(120);
  const account = accounts.find((account) => account.provider === "twitch");
  const hasDuration = op.type === "chat-pin" || op.type === "chat-pin-update";
  const untilEnd =
    hasDuration && (op.duration === null || op.duration === undefined);
  const missing =
    account?.status === "connected" &&
    (op.type === "chat-announcement"
      ? !account.scopes.includes("moderator:manage:announcements")
      : op.type === "chat-pin-get"
        ? !account.scopes.some(
            (scope) =>
              scope === "moderator:read:chat_messages" ||
              scope === "moderator:manage:chat_messages",
          )
        : !account.scopes.includes("moderator:manage:chat_messages"));
  return (
    <>
      {op.type === "chat-announcement" && (
        <>
          <TwitchChatSenderField
            sender={op.twitchSender}
            fallback={op.twitchFallback}
            mode="announcement"
            accounts={accounts}
            bot={twitchBot}
            change={(twitchSender, twitchFallback) => {
              const { twitchFallback: _fallback, ...rest } = op;
              change({
                ...rest,
                twitchSender,
                ...(twitchFallback !== undefined ? { twitchFallback } : {}),
              });
            }}
          />
          <Field label="Message">
            <TemplateInput
              maxLength={2000}
              label="Announcement message"
              multiline
              value={op.text}
              onChange={(text) => change({ ...op, text })}
            />
          </Field>
          <Field label="Color" layout="row" xstyle={automationForm.field}>
            <Select
              value={op.color}
              options={twitchAnnouncementColors.map((value) => ({
                value,
                label:
                  value === "primary"
                    ? "Channel color"
                    : value[0]!.toUpperCase() + value.slice(1),
              }))}
              onValueChange={(value) => {
                const color = twitchAnnouncementColors.find(
                  (color) => color === value,
                );
                if (color) change({ ...op, color });
              }}
            />
          </Field>
        </>
      )}
      {op.type === "chat-pin" && (
        <Field label="Message ID" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            maxLength={2000}
            label="Pin message ID"
            value={op.messageId}
            onChange={(messageId) => change({ ...op, messageId })}
          />
        </Field>
      )}
      {hasDuration && (
        <>
          <Field label="Duration" layout="row" xstyle={automationForm.field}>
            <Select
              value={untilEnd ? "end" : "seconds"}
              options={[
                { value: "end", label: "Until stream end" },
                { value: "seconds", label: "Seconds" },
              ]}
              onValueChange={(mode) => {
                if (op.duration !== null && op.duration !== undefined)
                  duration.current = op.duration;
                change({
                  ...op,
                  duration: mode === "end" ? null : duration.current,
                });
              }}
            />
          </Field>
          {!untilEnd && (
            <Field label="Seconds" layout="row" xstyle={automationForm.field}>
              <TemplateInput
                maxLength={2000}
                label="Pin duration seconds"
                value={String(op.duration ?? "")}
                onChange={(value) => {
                  let duration: number | string = value;
                  try {
                    duration = parseWholeDecimal(value, "Pin duration");
                  } catch {}
                  change({ ...op, duration });
                }}
              />
            </Field>
          )}
          {twitchPinDurationError(op.duration) && (
            <Text size="small" tone="warning">
              {twitchPinDurationError(op.duration)}
            </Text>
          )}
        </>
      )}
      {op.type === "chat-pin-get"
        ? null
        : op.type !== "chat-announcement" && null}
      {missing && op.type !== "chat-announcement" && (
        <Text size="small" tone="warning">
          Reconnect Twitch in Connections with{" "}
          {op.type === "chat-pin-get"
            ? "chat message read or management"
            : "chat message management"}{" "}
          access.
        </Text>
      )}
    </>
  );
}
