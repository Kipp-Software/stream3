import { useRef } from "react";
import {
  kickChatError,
  type AutomationStep,
  type AccountConnection,
  type KickBotStatus,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
type ChatStep = Extract<AutomationStep, { type: "chat" }>;
export function KickChatEditor({
  step,
  change,
  accounts,
  kickBot,
}: {
  step: ChatStep & { provider: "kick" };
  change: (step: ChatStep) => void;
  accounts: readonly AccountConnection[];
  kickBot?: KickBotStatus;
}) {
  const account = accounts.find((account) => account.provider === "kick");
  const sender = step.kickSender ?? "user";
  const botMode = sender === "bot" || sender === "bot-account";
  const reply =
    step.replyToMessageId !== undefined || step.replyToChannelId !== undefined;
  const invalid = kickChatError(step);
  const target = useRef({
    message: step.replyToMessageId ?? "{{message_id}}",
    channel: step.replyToChannelId ?? "{{channel_id}}",
  });
  return (
    <>
      {account?.status !== "connected" && (
        <Text as="output" size="small" tone="warning">
          Connect Kick in Connections to send messages to the broadcaster’s
          channel.
        </Text>
      )}
      {sender !== "bot-account" &&
        account?.status === "connected" &&
        !account.scopes.includes("chat:write") && (
          <Text as="output" size="small" tone="warning">
            Reconnect the Kick broadcaster in Connections to grant chat:write.
          </Text>
        )}
      {sender === "bot-account" && (
        <Text
          as="output"
          size="small"
          tone={
            kickBot?.status === "connected" &&
            kickBot.scopes.includes("chat:write")
              ? "muted"
              : "warning"
          }
        >
          {!kickBot
            ? "Update the connected host to manage a Kick bot account."
            : kickBot.status !== "connected"
              ? "Connect a Kick bot account in Connections to use this sender."
              : !kickBot.scopes.includes("chat:write")
                ? "Update Kick bot permissions in Connections to grant chat:write."
                : `Sending as ${kickBot.displayName || "the connected bot account"}.`}
        </Text>
      )}
      {botMode &&
        step.kickFallback &&
        account?.status === "connected" &&
        !account.scopes.includes("chat:write") && (
          <Text as="output" size="small" tone="warning">
            Broadcaster fallback is unavailable until the broadcaster grants
            chat:write.
          </Text>
        )}
      <Field label="Send as" layout="row" xstyle={automationForm.field}>
        <Select
          value={sender}
          options={[
            { value: "user", label: "Connected broadcaster" },
            { value: "bot-account", label: "Connected bot account" },
            { value: "bot", label: "Kick built-in bot" },
          ]}
          onValueChange={(kickSender) => {
            const { kickFallback: _fallback, ...rest } = step;
            change({
              ...rest,
              kickSender: kickSender as "user" | "bot" | "bot-account",
            });
          }}
        />
      </Field>
      {botMode && (
        <CheckboxField
          label="Fallback to connected broadcaster"
          checked={step.kickFallback ?? false}
          onCheckedChange={(kickFallback) => change({ ...step, kickFallback })}
        />
      )}
      <CheckboxField
        label="Reply to a message"
        checked={reply}
        onCheckedChange={(reply) => {
          const { replyToMessageId, replyToChannelId, ...rest } = step;
          if (replyToMessageId !== undefined)
            target.current.message = replyToMessageId;
          if (replyToChannelId !== undefined)
            target.current.channel = replyToChannelId;
          change(
            reply
              ? {
                  ...rest,
                  replyToMessageId: target.current.message,
                  replyToChannelId: target.current.channel,
                }
              : rest,
          );
        }}
      />
      {reply && (
        <>
          <Field label="Message ID" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Reply message ID"
              value={step.replyToMessageId ?? ""}
              onChange={(replyToMessageId) =>
                change({ ...step, replyToMessageId })
              }
            />
          </Field>
          <Field label="Channel ID" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Reply channel ID"
              value={step.replyToChannelId ?? ""}
              onChange={(replyToChannelId) =>
                change({ ...step, replyToChannelId })
              }
            />
          </Field>
        </>
      )}
      <Field label="Message">
        <TemplateInput
          label="Message"
          multiline
          maxLength={2000}
          value={step.text}
          onChange={(text) => change({ ...step, text })}
        />
      </Field>
      {invalid && (
        <Text as="output" size="small" tone="danger">
          {invalid}
        </Text>
      )}
    </>
  );
}
