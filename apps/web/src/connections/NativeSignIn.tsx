import { useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Field, Input, PasswordInput } from "../ui/Field";
import { CheckboxField } from "../ui/Checkbox";
import { ContentSection } from "../ui/ContentSection";
import { Inspector } from "../ui/Inspector";
import { Text } from "../ui/Text";
import * as stylex from "@stylexjs/stylex";
import { space } from "../ui/tokens.stylex";

type Configuration =
  ApiOutput<"/api/integrations/oauth/configuration">["providers"][number];
export function NativeSignIn({
  client,
  configuration,
  revision,
  enabled,
  name,
  disabled,
}: {
  client: Stream3Client;
  configuration: Configuration;
  revision: number;
  name: string;
  disabled: boolean;
  enabled: boolean;
}) {
  const [ownApp, setOwnApp] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = configuration.status === "authorizing";
  async function begin() {
    setBusy(true);
    setError("");
    setUrl("");
    try {
      const result = await client.request("/api/integrations/oauth/begin", {
        provider: configuration.provider,
        expectedRevision: revision,
        ...(ownApp ? { app: { clientId: clientId.trim(), clientSecret } } : {}),
      });
      setUrl(result.url);
      setClientSecret("");
      if (window.stream3) await window.stream3.openExternal(result.url);
      else window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start sign-in. Your settings have been kept.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div {...stylex.props(styles.stack)}>
      <Inspector title="Authorization details">
        {" "}
        <Text size="small" tone="muted">
          Sign in to register the webhook automatically. stream3 requests event
          access and keeps the webhook signing secret in your system keychain.
        </Text>
      </Inspector>
      <>
        <CheckboxField
          label="Use your own OAuth app"
          checked={ownApp}
          onCheckedChange={setOwnApp}
        />
        {ownApp && (
          <ContentSection title="OAuth app">
            <div {...stylex.props(styles.stack)}>
              <Field size="reading" label="Client ID">
                <Input
                  autoComplete="off"
                  value={clientId}
                  disabled={busy || pending}
                  onChange={(e) => setClientId(e.target.value)}
                />
              </Field>
              <Field size="reading" label="Client secret">
                <PasswordInput
                  secretLabel="client secret"
                  autoComplete="new-password"
                  value={clientSecret}
                  disabled={busy || pending}
                  onChange={(e) => setClientSecret(e.target.value)}
                />
              </Field>
              <Field
                size="reading"
                label="Registered callback URL"
                description="Register this exact address with the provider. App credentials are used only for this sign-in."
              >
                <Input
                  readOnly
                  value={configuration.redirectUri}
                  onFocus={(e) => e.target.select()}
                />
              </Field>
            </div>
          </ContentSection>
        )}
      </>
      {!configuration.available && !ownApp && (
        <Text size="small" tone="muted">
          stream3's OAuth app is not configured on this host. Use your own OAuth
          app or the manual webhook setup below.
        </Text>
      )}
      <ActionGroup compact>
        <Button
          loading={busy || pending}
          size="small"
          disabled={
            disabled ||
            busy ||
            pending ||
            (ownApp
              ? !clientId.trim() || !clientSecret
              : !configuration.available)
          }
          onClick={() => void begin()}
        >
          {`Sign in to ${name}`}
        </Button>
        {pending && (
          <Button
            size="small"
            disabled={busy || disabled}
            onClick={() => {
              setBusy(true);
              void client
                .request("/api/integrations/oauth/cancel", {
                  provider: configuration.provider,
                })
                .then(
                  () => {
                    setUrl("");
                    setError("");
                  },
                  (cause) =>
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not cancel sign-in.",
                    ),
                )
                .finally(() => setBusy(false));
            }}
          >
            Cancel sign-in
          </Button>
        )}
      </ActionGroup>
      {url && pending && (
        <a href={url} target="_blank" rel="noreferrer">
          Open sign-in
        </a>
      )}
      {configuration.status === "connected" && enabled && (
        <Text as="output" size="small">
          Sign-in finished. Your event connection is enabled.
        </Text>
      )}
      {(error || configuration.error) && (
        <Text size="small" tone="danger" role="alert">
          {error || configuration.error}
        </Text>
      )}
      <Text size="small" tone="muted">
        Manual webhook setup
      </Text>
    </div>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.sm },
});
