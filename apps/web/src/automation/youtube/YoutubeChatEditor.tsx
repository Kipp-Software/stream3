import { useRef } from "react";
import {
  youtubeChatStepError,
  youtubeBroadcastReference,
  type YoutubeChatStep,
  type AutomationStep,
  type AccountConnection,
  type YoutubeBotStatus,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";

export function YoutubeChatEditor({
  step,
  change,
  accounts,
  youtubeBot,
}: {
  step: YoutubeChatStep;
  change: (step: Extract<AutomationStep, { type: "chat" }>) => void;
  accounts: readonly AccountConnection[];
  youtubeBot?: YoutubeBotStatus;
}) {
  const account = accounts.find((value) => value.provider === "youtube");
  const sender = step.youtubeSender ?? "user";
  const broadcast = useRef(
    step.youtubeBroadcastId ?? youtubeBroadcastReference,
  );
  const issue = youtubeChatStepError(step);
  const botCanSend = youtubeBot?.scopes.some(
    (scope) =>
      scope === "https://www.googleapis.com/auth/youtube.force-ssl" ||
      scope === "https://www.googleapis.com/auth/youtube",
  );
  return (
    <>
      {account?.status !== "connected" && (
        <Text as="output" size="small" tone="warning">
          Connect YouTube in Connections to select a broadcast and send
          messages.
        </Text>
      )}
      <Field label="Send as" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="YouTube sender"
          value={sender}
          options={[
            { value: "user", label: "Connected broadcaster" },
            { value: "bot", label: "Connected bot account" },
          ]}
          onValueChange={(youtubeSender) => {
            const { youtubeFallback: _fallback, ...rest } = step;
            change({ ...rest, youtubeSender: youtubeSender as "user" | "bot" });
          }}
        />
      </Field>
      {sender === "bot" && (
        <>
          <Text
            as="output"
            size="small"
            tone={
              youtubeBot?.status === "connected" && botCanSend
                ? "muted"
                : "warning"
            }
          >
            {!youtubeBot
              ? "YouTube bot account status is unavailable. Check Connections."
              : youtubeBot.status !== "connected"
                ? "Connect a YouTube bot account in Connections to use this sender."
                : !botCanSend
                  ? "Update YouTube bot permissions in Connections to send messages."
                  : `Sending as ${youtubeBot.displayName || "the connected bot account"}.`}
          </Text>
          <CheckboxField
            label="Fallback to connected broadcaster"
            checked={step.youtubeFallback ?? false}
            onCheckedChange={(youtubeFallback) =>
              change({ ...step, youtubeFallback })
            }
          />
        </>
      )}
      <Field label="Broadcast" layout="row" xstyle={automationForm.field}>
        <Select
          value={
            step.youtubeBroadcastId === undefined ? "selected" : "explicit"
          }
          options={[
            { value: "selected", label: "Selected in Live" },
            { value: "explicit", label: "Broadcast ID" },
          ]}
          onValueChange={(mode) => {
            if (step.youtubeBroadcastId !== undefined)
              broadcast.current = step.youtubeBroadcastId;
            const { youtubeBroadcastId: _broadcast, ...rest } = step;
            change(
              mode === "explicit"
                ? { ...rest, youtubeBroadcastId: broadcast.current }
                : rest,
            );
          }}
        />
      </Field>
      {step.youtubeBroadcastId !== undefined && (
        <Field label="Broadcast ID" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label="Broadcast ID"
            value={step.youtubeBroadcastId}
            onChange={(youtubeBroadcastId) =>
              change({ ...step, youtubeBroadcastId })
            }
          />
        </Field>
      )}
      {(step.replyToMessageId !== undefined ||
        step.replyToChannelId !== undefined) && (
        <CheckboxField
          label="Reply to a message"
          checked
          onCheckedChange={(checked) => {
            if (checked) return;
            const {
              replyToMessageId: _message,
              replyToChannelId: _channel,
              ...rest
            } = step;
            change(rest);
          }}
        />
      )}
      <Field label="Message">
        <TemplateInput
          label="Message"
          multiline
          value={step.text}
          onChange={(text) => change({ ...step, text })}
        />
      </Field>
      {issue && (
        <Text as="output" size="small" tone="danger">
          {issue}
        </Text>
      )}
    </>
  );
}
