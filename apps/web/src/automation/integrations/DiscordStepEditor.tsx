import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { IntegrationConnection, AutomationStep } from "@stream3/contracts";
import { SearchPicker } from "../../ui/SearchPicker";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { CheckboxField } from "../../ui/Checkbox";
import { Field } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";

type DiscordStep = Extract<AutomationStep, { type: "discord" }>;
export function DiscordStepEditor({
  step,
  change,
  client,
  active,
}: {
  step: DiscordStep;
  client: Stream3Client;
  active: boolean;
  change: (step: DiscordStep) => void;
}) {
  const [connections, setConnections] = useState<
    readonly IntegrationConnection[] | null
  >(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    void client
      .request("/api/integrations/list", {}, { signal: abort.signal })
      .then(
        (value) => {
          if (!abort.signal.aborted) {
            setConnections(
              value.connections.filter((item) => item.provider === "discord"),
            );
            setError("");
          }
        },
        (cause) => {
          if (!abort.signal.aborted)
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load Discord webhooks.",
            );
        },
      );
    return () => abort.abort();
  }, [client, active, refresh]);
  const selected = connections?.find((item) => item.id === step.connectionId);
  const options = (connections ?? []).map((item) => ({
    key: item.id,
    label: item.name,
    detail: item.status,
    searchText: item.id,
  }));
  const mentions = step.allowedMentions ?? {
    users: false,
    roles: false,
    everyone: false,
  };
  return (
    <>
      <Field label="Webhook">
        <SearchPicker
          label="Discord webhook"
          searchLabel="Search Discord webhooks"
          value={options.find((item) => item.key === step.connectionId)}
          fallback={
            connections === null ? "Loading webhooks…" : "Choose saved webhook"
          }
          options={options}
          onSelect={(item) => change({ ...step, connectionId: item.key })}
        />
      </Field>
      <Button
        size="small"
        variant="quiet"
        onClick={() => setRefresh((value) => value + 1)}
      >
        Refresh webhooks
      </Button>
      {error && (
        <Text size="small" tone="danger" role="alert">
          {error}
        </Text>
      )}
      {connections !== null &&
        (!selected ||
          !selected.enabled ||
          selected.status === "auth-required") && (
          <Text size="small" tone="danger" role="alert">
            {!selected
              ? "This action's webhook is unavailable. Add a webhook in Connections, then choose it here. Imported actions need a webhook from this installation."
              : "This webhook is disconnected or needs credentials. Reconnect it in Connections."}
          </Text>
        )}

      <Field label="Delivery">
        <Select
          aria-label="Discord delivery"
          value={step.forumAction ?? "send"}
          options={[
            { value: "send", label: "Send message" },
            { value: "create", label: "Create forum post" },
            { value: "edit", label: "Edit forum message" },
          ]}
          onValueChange={(value) => {
            const next = { ...step };
            delete next.threadId;
            delete next.messageId;
            delete next.threadName;
            delete next.forumAction;
            if (value === "create" || value === "edit")
              next.forumAction = value;
            if (value === "edit") {
              delete next.username;
              delete next.tts;
              delete next.avatarUrl;
            }
            change(next);
          }}
        />
      </Field>
      {step.forumAction === "create" && (
        <Field label="Thread name">
          <TemplateInput
            label="Discord thread name"
            value={step.threadName ?? ""}
            onChange={(threadName) => change({ ...step, threadName })}
          />
        </Field>
      )}
      {step.forumAction === "edit" && (
        <>
          <Field label="Thread ID">
            <TemplateInput
              label="Discord thread ID"
              value={step.threadId ?? ""}
              onChange={(threadId) => change({ ...step, threadId })}
            />
          </Field>
          <Field label="Message ID">
            <TemplateInput
              label="Discord message ID"
              value={step.messageId ?? ""}
              onChange={(messageId) => change({ ...step, messageId })}
            />
          </Field>
        </>
      )}
      <Field label="Message">
        <TemplateInput
          label="Discord message"
          multiline
          value={step.content}
          onChange={(content) => change({ ...step, content })}
        />
      </Field>
      {step.forumAction !== "edit" && (
        <>
          <Field label="Username">
            <TemplateInput
              label="Discord username"
              value={step.username ?? ""}
              onChange={(username) => change({ ...step, username })}
            />
          </Field>
          <Field label="Avatar URL">
            <TemplateInput
              label="Discord avatar URL"
              value={step.avatarUrl ?? ""}
              onChange={(avatarUrl) => change({ ...step, avatarUrl })}
            />
          </Field>
          <CheckboxField
            label="Text to speech"
            checked={step.tts ?? false}
            onCheckedChange={(tts) => change({ ...step, tts })}
          />
        </>
      )}

      <CheckboxField
        label="Mention users"
        checked={mentions.users}
        onCheckedChange={(users) =>
          change({ ...step, allowedMentions: { ...mentions, users } })
        }
      />
      <CheckboxField
        label="Mention roles"
        checked={mentions.roles}
        onCheckedChange={(roles) =>
          change({ ...step, allowedMentions: { ...mentions, roles } })
        }
      />
      <CheckboxField
        label="Mention @everyone and @here"
        checked={mentions.everyone}
        onCheckedChange={(everyone) =>
          change({ ...step, allowedMentions: { ...mentions, everyone } })
        }
      />
    </>
  );
}
