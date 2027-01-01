import { TwitchChatSenderField } from "./TwitchChatSenderField";
import { useRef } from "react";
import {
  twitchChatStepError,
  type TwitchChatStep,
  type AutomationStep,
  type AccountConnection,
  type TwitchBotStatus,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function TwitchChatEditor({
  step,
  change,
  accounts,
  twitchBot,
}: {
  step: TwitchChatStep;
  change: (step: Extract<AutomationStep, { type: "chat" }>) => void;
  accounts: readonly AccountConnection[];
  twitchBot?: TwitchBotStatus;
}) {
  const reply = useRef(step.replyToMessageId ?? "{{message_id}}");
  const mode =
    step.replyToMessageId !== undefined ? "reply" : step.pin ? "pin" : "send";
  const error = twitchChatStepError(step);
  return (
    <>
      <TwitchChatSenderField
        sender={step.twitchSender}
        fallback={step.twitchFallback}
        mode={mode === "pin" ? "pin" : "send"}
        accounts={accounts}
        bot={twitchBot}
        change={(twitchSender, twitchFallback) => {
          const { twitchFallback: _fallback, ...rest } = step;
          change({
            ...rest,
            twitchSender,
            ...(twitchFallback !== undefined ? { twitchFallback } : {}),
          });
        }}
      />
      <Field label="Send mode" layout="row" xstyle={automationForm.field}>
        <Select
          value={mode}
          options={[
            { value: "send", label: "Message" },
            { value: "reply", label: "Reply to message" },
            { value: "pin", label: "Send and pin" },
          ]}
          onValueChange={(next) => {
            if (step.replyToMessageId !== undefined)
              reply.current = step.replyToMessageId;
            const {
              replyToMessageId: _reply,
              replyToChannelId: _channel,
              pin: _pin,
              ...rest
            } = step;
            change(
              next === "reply"
                ? { ...rest, replyToMessageId: reply.current }
                : next === "pin"
                  ? { ...rest, pin: true }
                  : rest,
            );
          }}
        />
      </Field>
      {mode === "reply" && (
        <Field label="Message ID" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            maxLength={2000}
            label="Reply message ID"
            value={step.replyToMessageId ?? ""}
            onChange={(replyToMessageId) =>
              change({ ...step, replyToMessageId })
            }
          />
        </Field>
      )}
      <Field label="Message">
        <TemplateInput
          maxLength={2000}
          label="Message"
          multiline
          value={step.text}
          onChange={(text) => change({ ...step, text })}
        />
      </Field>
      {error && (
        <Text size="small" tone="warning">
          {error}
        </Text>
      )}
    </>
  );
}
