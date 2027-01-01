import { copyText } from "../clipboard";
import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Copy } from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import type { PluginSource, PluginWebhook } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Field, Input, PasswordInput } from "../ui/Field";
import { ContentSection } from "../ui/ContentSection";
import { Inspector } from "../ui/Inspector";
import { Text } from "../ui/Text";
import { PluginWebhookQueue } from "./PluginWebhookQueue";
import { space } from "../ui/tokens.stylex";
import type { ReactNode } from "react";

export function PluginWebhookSetup({
  client,
  pluginId,
  source,
  webhook,
  disabled,
  onSaved,
  onDirtyChange,
  guidance,
  title,
  compact = false,
  retained = false,
}: {
  client: Stream3Client;
  pluginId: string;
  source: Pick<
    Extract<PluginSource, { kind: "webhook" }>,
    "id" | "provider"
  > & { kind?: "webhook" };
  webhook?: PluginWebhook;
  disabled: boolean;
  onSaved: (webhook: PluginWebhook) => void;
  onDirtyChange?: (dirty: boolean) => void;
  guidance?: ReactNode;
  title?: string;
  compact?: boolean;
  retained?: boolean;
}) {
  const [draft, setDraft] = useState<{ value: string; revision: number }>();
  const token = draft?.value ?? "";
  const stale = !!draft && draft.revision !== (webhook?.revision ?? 0);
  function discardToken() {
    setDraft(undefined);
    setTokenError("");
    setError("");
    onDirtyChange?.(false);
  }
  const [tokenError, setTokenError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewQueue, setReviewQueue] = useState(false);
  const relay = webhook?.relay;
  const credential =
    source.provider === "kofi"
      ? "Verification token"
      : source.provider === "generic"
        ? "Shared token"
        : "Webhook signing secret";
  const endpoint = relay
    ? (relay.url ?? "")
    : webhook
      ? `${client.session.url.replace(/\/$/, "")}/hooks/plugins/${webhook.id}`
      : "";
  async function configure(
    enabled: boolean,
    saveToken: boolean,
    restoreMissingEventDefinitions = false,
    restoreMissingEventFields = false,
  ) {
    if (enabled && !token && !webhook?.hasToken) {
      setTokenError(
        source.provider === "kofi"
          ? "Enter the verification token from Ko-fi’s webhook settings."
          : "Enter a webhook token before enabling delivery.",
      );
      return;
    }
    setTokenError("");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await client.request("/api/plugins/webhooks/configure", {
        pluginId,
        sourceId: source.id,
        provider: source.provider,
        enabled,
        expectedRevision: webhook?.revision ?? 0,
        ...(restoreMissingEventDefinitions
          ? { restoreMissingEventDefinitions: true }
          : {}),
        ...(restoreMissingEventFields
          ? { restoreMissingEventFields: true }
          : {}),
        ...(saveToken && token ? { token } : {}),
      });
      onSaved(result);
      if (saveToken) discardToken();
      else if (draft && !stale)
        setDraft({ ...draft, revision: result.revision });
      setNotice(
        restoreMissingEventFields
          ? "Missing event fields added. Existing samples and mappings were preserved."
          : restoreMissingEventDefinitions
            ? "Missing event types added. Existing mappings were preserved."
            : enabled
              ? "Webhook enabled. Send a test event from your provider."
              : "Webhook disabled.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save webhook settings. Your token has been kept.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <ContentSection
      title={
        title ??
        `${source.provider === "kofi" ? "Ko-fi" : "Custom"} webhook · ${source.id}`
      }
      hint={webhook?.enabled ? "Enabled" : "Not active"}
    >
      <div {...stylex.props(styles.stack)}>
        {guidance}
        {retained ? (
          <Text size="small">
            Delivery has stopped. Review any held events below. Reinstall the
            app to set up delivery again.
          </Text>
        ) : (
          <>
            {!webhook && (
              <Button
                xstyle={styles.action}
                size="small"
                disabled={disabled || busy}
                onClick={() => void configure(false, false)}
              >
                Create webhook endpoint
              </Button>
            )}
            <Field
              error={tokenError || undefined}
              label={credential}
              size={compact ? "reading" : "default"}
              description={
                compact
                  ? undefined
                  : webhook?.hasToken
                    ? "A token is saved. Enter a new token to replace it."
                    : source.provider === "kofi"
                      ? "Copy this from Ko-fi’s webhook settings."
                      : source.provider === "generic"
                        ? "Choose a secret your sender will include in its Authorization: Bearer header."
                        : "Copy the webhook signing secret from your provider. It stays in your system keychain."
              }
            >
              <PasswordInput
                secretLabel={`${credential} for ${title ?? source.id}`}
                autoComplete="new-password"
                value={token}
                disabled={disabled || busy || stale}
                onChange={(event) => {
                  const value = event.target.value;
                  setDraft(
                    value
                      ? { value, revision: webhook?.revision ?? 0 }
                      : undefined,
                  );
                  onDirtyChange?.(!!value);
                  setTokenError("");
                  setNotice("");
                }}
                placeholder={webhook?.hasToken ? "Saved token" : "Enter token"}
              />
            </Field>
            {stale && (
              <Text role="alert" tone="danger" size="small">
                Webhook settings changed elsewhere. Discard the unsaved token
                and review the current setup before entering it again.
              </Text>
            )}
            <ActionGroup>
              <Button
                loading={busy}
                size="small"
                disabled={disabled || busy || stale}
                onClick={() => void configure(true, true)}
              >
                {webhook?.enabled ? "Save settings" : "Save and enable"}
              </Button>
              {draft && (
                <Button size="small" disabled={busy} onClick={discardToken}>
                  Discard token edit
                </Button>
              )}
              {webhook?.enabled && (
                <Button
                  size="small"
                  variant="quiet"
                  disabled={disabled || busy}
                  onClick={() => void configure(false, false)}
                >
                  Disable
                </Button>
              )}
            </ActionGroup>
            {webhook && source.provider !== "generic" && (
              <Inspector title="Event repair">
                <ActionGroup>
                  <Button
                    size="small"
                    variant="quiet"
                    disabled={disabled || busy}
                    onClick={() => void configure(webhook.enabled, false, true)}
                  >
                    Add missing event types
                  </Button>
                  <Button
                    size="small"
                    variant="quiet"
                    disabled={disabled || busy}
                    onClick={() =>
                      void configure(webhook.enabled, false, false, true)
                    }
                  >
                    Add missing event fields
                  </Button>
                </ActionGroup>
              </Inspector>
            )}
            {source.provider === "generic" && webhook?.enabled && (
              <Field
                label="Local WebSocket"
                description="Send one JSON event per frame with the webhook bearer token. Wait for each receipt before sending the next event."
              >
                <Input
                  aria-label="Local webhook WebSocket"
                  readOnly
                  value={
                    client.session.url
                      .replace(/^http/, "ws")
                      .replace(/\/$/, "") +
                    "/hooks/plugins/" +
                    webhook.id
                  }
                />
              </Field>
            )}
            {endpoint && (
              <Field
                label={relay ? "Webhook URL" : "Local endpoint"}
                size={compact ? "reading" : "default"}
                description={
                  compact
                    ? undefined
                    : relay
                      ? "Paste this URL into your provider’s webhook settings, then send a test event."
                      : "Your provider needs a public HTTPS address forwarded to this endpoint. Configure a Stream3 gateway to receive events while the app is offline."
                }
              >
                <div {...stylex.props(styles.endpoint)}>
                  <Input
                    readOnly
                    value={endpoint}
                    aria-label={`${source.id} webhook endpoint`}
                    onFocus={(event) => event.target.select()}
                  />
                  <Button
                    variant="secondary"
                    aria-label={`Copy ${source.id} webhook endpoint`}
                    onClick={() => {
                      void Promise.resolve()
                        .then(() => copyText(endpoint))
                        .then(() => setNotice("Endpoint copied."))
                        .catch(() =>
                          setError(
                            "Copy failed. Select the endpoint and copy it manually.",
                          ),
                        );
                    }}
                  >
                    <Copy size={14} /> Copy
                  </Button>
                </div>
              </Field>
            )}
          </>
        )}
        {relay && (
          <Text
            size="small"
            tone={relay.status === "error" ? "danger" : "muted"}
            role={relay.status === "error" ? "alert" : "status"}
          >
            {relay.status === "connecting" &&
              "Registering your public webhook…"}
            {relay.status === "ready" &&
              (!webhook?.enabled
                ? "Webhook disabled."
                : relay.pending
                  ? `${relay.pending} events waiting for delivery.`
                  : "Public webhook ready.")}
            {relay.status === "offline" &&
              (relay.url
                ? "Gateway disconnected. Received events stay queued at the gateway until this app reconnects."
                : "Gateway disconnected. Reconnect to finish webhook setup.")}
            {relay.status === "error" && relay.error}
            {relay.oldestReceived !== null &&
              ` Oldest queued event: ${new Date(relay.oldestReceived).toLocaleString()}.`}
            {relay.blockedEvents > 0 &&
              ` ${relay.blockedEvents} events from earlier configurations are held for review.`}
          </Text>
        )}
        {webhook?.lastReceivedAt && (
          <Text size="small" tone="muted">
            Last received: {new Date(webhook.lastReceivedAt).toLocaleString()}
          </Text>
        )}
        {webhook && relay && relay.pending > 0 && (
          <Button
            size="small"
            disabled={disabled || busy || relay.status === "offline"}
            onClick={() => setReviewQueue(true)}
          >
            Review queued events
          </Button>
        )}
        {reviewQueue && webhook && (
          <PluginWebhookQueue
            client={client}
            webhook={webhook}
            sourceName={title ?? source.id}
            disabled={disabled || busy || !relay || relay.status === "offline"}
            onClose={() => setReviewQueue(false)}
          />
        )}
        {!guidance && !compact && (
          <Text size="small" tone="muted">
            Components show the latest received event. Add one to a draft and
            publish when ready.
          </Text>
        )}
        {notice && (
          <Text as="output" size="small">
            {notice}
          </Text>
        )}
        {error && (
          <Text size="small" tone="danger" role="alert">
            {error}
          </Text>
        )}
      </div>
    </ContentSection>
  );
}
const styles = stylex.create({
  action: { alignSelf: "flex-start" },
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minWidth: 0,
  },
  endpoint: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "center",
    gap: space.md,
  },
});
