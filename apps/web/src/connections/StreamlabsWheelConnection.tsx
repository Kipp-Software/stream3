import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { StreamlabsWheelStatus } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Field, Input, PasswordInput } from "../ui/Field";
import { Text } from "../ui/Text";
import { CheckboxField } from "../ui/Checkbox";
import { ContentSection } from "../ui/ContentSection";
import * as stylex from "@stylexjs/stylex";
import { space } from "../ui/tokens.stylex";

export function StreamlabsWheelConnection({
  client,
  active,
  disabled = false,
  setup = false,
}: {
  client: Stream3Client;
  active: boolean;
  disabled?: boolean;
  setup?: boolean;
}) {
  const [status, setStatus] = useState<StreamlabsWheelStatus | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [ownApp, setOwnApp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        if (document.visibilityState === "visible") {
          const value = await client.request(
            "/api/integrations/streamlabs-wheel/status",
            {},
            { signal: controller.signal },
          );
          if (!controller.signal.aborted) setStatus(value);
        }
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load wheel authorization.",
          );
      } finally {
        if (!controller.signal.aborted)
          timer = setTimeout(() => void load(), 3000);
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, active]);
  async function perform(kind: "begin" | "cancel" | "disconnect" | "retry") {
    if (!status) return;
    setBusy(true);
    setError("");
    try {
      if (kind === "begin") {
        const result = await client.request(
          "/api/integrations/streamlabs-wheel/begin",
          {
            expectedRevision: status.revision,
            ...(ownApp
              ? { app: { clientId: clientId.trim(), clientSecret } }
              : {}),
          },
        );
        setUrl(result.url);
        setClientSecret("");
        if (window.stream3) await window.stream3.openExternal(result.url);
        else window.open(result.url, "_blank", "noopener,noreferrer");
      } else if (kind === "retry") {
        await client.request(
          "/api/integrations/streamlabs-wheel/retry-credentials",
          { expectedRevision: status.revision },
        );
      } else if (kind === "cancel") {
        await client.request("/api/integrations/streamlabs-wheel/cancel", {});
        setUrl("");
      } else {
        await client.request("/api/integrations/streamlabs-wheel/disconnect", {
          expectedRevision: status.revision,
        });
        setUrl("");
      }
      setStatus(
        await client.request("/api/integrations/streamlabs-wheel/status", {}),
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Wheel setup failed. Your edits were kept.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div {...stylex.props(styles.stack)}>
      <Text size="small">
        {status
          ? status.connected
            ? `Authorized as ${status.name}`
            : "Wheel authorization required"
          : "Loading wheel authorization…"}
      </Text>
      <Text size="small" tone="muted">
        Spin the account’s configured wheel. Success confirms Streamlabs
        accepted the request; it does not report a winner or animation
        completion.
      </Text>
      {(error || status?.error) && (
        <Text size="small" role="alert" tone="danger">
          {error || status?.error}
        </Text>
      )}
      {setup ? (
        <>
          <Text size="small" tone="muted">
            Requires separate wheel.write OAuth permission. A Streamlabs socket
            token cannot authorize wheel actions.
          </Text>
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
                      aria-label="Streamlabs wheel client ID"
                      value={clientId}
                      disabled={busy || disabled}
                      autoComplete="off"
                      onChange={(e) => setClientId(e.target.value)}
                    />
                  </Field>
                  <Field size="reading" label="Client secret">
                    <PasswordInput
                      secretLabel="Streamlabs wheel client secret"
                      aria-label="Streamlabs wheel client secret"
                      value={clientSecret}
                      disabled={busy || disabled}
                      autoComplete="new-password"
                      onChange={(e) => setClientSecret(e.target.value)}
                    />
                  </Field>
                  <Field
                    size="reading"
                    label="Registered callback URL"
                    description="Register this exact address with Streamlabs. App credentials are used only for this sign-in."
                  >
                    <Input
                      readOnly
                      value={status?.redirectUri ?? ""}
                      onFocus={(e) => e.target.select()}
                    />
                  </Field>
                  <a
                    href="https://dev.streamlabs.com/docs/register-your-application"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Register a Streamlabs app
                  </a>
                </div>
              </ContentSection>
            )}
          </>
          {status && !status.available && !ownApp && (
            <Text size="small" tone="muted">
              This host has no Streamlabs OAuth app configured. Enter your own
              app credentials to sign in.
            </Text>
          )}
          <ActionGroup compact>
            <Button
              size="small"
              disabled={
                disabled ||
                busy ||
                !status ||
                status.authorizing ||
                (!status.available && !ownApp) ||
                (ownApp && (!clientId.trim() || !clientSecret))
              }
              onClick={() => void perform("begin")}
            >
              Sign in for wheel
            </Button>
            {status?.authorizing && (
              <Button
                size="small"
                disabled={disabled || busy}
                onClick={() => void perform("cancel")}
              >
                Cancel sign-in
              </Button>
            )}
            {status?.canRetryCredentials && (
              <Button
                size="small"
                disabled={disabled || busy}
                onClick={() => void perform("retry")}
              >
                Retry keychain
              </Button>
            )}
            {!!status?.revision && (
              <Button
                size="small"
                disabled={disabled || busy}
                onClick={() => void perform("disconnect")}
              >
                Disconnect wheel
              </Button>
            )}
          </ActionGroup>
          {url && status?.authorizing && (
            <a href={url} target="_blank" rel="noreferrer">
              Continue Streamlabs sign-in
            </a>
          )}
          <Text size="small" tone="muted">
            Disconnect removes local wheel access. Revoke the app separately in
            your Streamlabs account to end its remote authorization.
          </Text>
        </>
      ) : (
        <a href="/connections">Manage wheel authorization in Connections</a>
      )}
    </div>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.sm },
});
