import { ObsConnections } from "./ObsConnections";
import { OperationError } from "../ui/OperationError";
import { StreamlabsWheelConnection } from "./StreamlabsWheelConnection";
import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  nativeWebhookIdentity,
  studioAppIds,
  nativeWebhookProviders,
  type ApiOutput,
  type PluginWebhook,
} from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import { ContentSection } from "../ui/ContentSection";
import { Inspector } from "../ui/Inspector";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { PluginWebhookSetup } from "../plugins/PluginWebhookSetup";
import { AutomationIntegrations } from "../automation/integrations/Integrations";
import { NativeSignIn } from "./NativeSignIn";

const guides = {
  kofi: {
    name: "Ko-fi",
    url: "https://ko-fi.com/manage/webhooks",
    hint: "Paste this endpoint into Ko-fi Webhooks. Save the verification token here and enable the connection.",
  },
  patreon: {
    name: "Patreon",
    url: "https://www.patreon.com/portal/registration/register-webhooks",
    hint: "Add this endpoint to your Patreon v2 webhooks and select member events. Save the signing secret here and enable the connection.",
  },
  fourthwall: {
    name: "Fourthwall",
    url: "https://docs.fourthwall.com/webhooks/getting-started",
    hint: "Add this endpoint to Fourthwall under Settings → For developers → Webhooks. Save the signing secret here and enable the connection.",
  },
} as const;

/** Connections owns native setup. Poll only while visible; retain unfinished secrets across navigation. */
export function NativeConnections({
  client,
  active,
  disabled,
  selected,
}: {
  selected: string;
  client: Stream3Client;
  active: boolean;
  disabled: boolean;
}) {
  const [webhooks, setWebhooks] = useState<readonly PluginWebhook[] | null>(
    null,
  );
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [oauth, setOauth] = useState<
    ApiOutput<"/api/integrations/oauth/configuration">["providers"]
  >([]);
  const isWebhook = nativeWebhookProviders.some(
    (provider) => provider === selected,
  );
  useEffect(() => {
    if (!active || !isWebhook) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        if (document.visibilityState === "visible") {
          const [hooks, authorization] = await Promise.all([
            client.request(
              "/api/plugins/webhooks",
              {},
              { signal: controller.signal },
            ),
            client.request(
              "/api/integrations/oauth/configuration",
              {},
              { signal: controller.signal },
            ),
          ]);
          if (!controller.signal.aborted) {
            setWebhooks(hooks.webhooks);
            setOauth(authorization.providers);
            setError("");
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load connections.",
          );
      } finally {
        if (!controller.signal.aborted)
          timer = setTimeout(() => void load(), 5000);
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, active, isWebhook, retry]);
  return (
    <>
      <div hidden={selected !== "obs-studio"}>
        <ObsConnections
          active={active && selected === "obs-studio"}
          client={client}
          disabled={disabled}
        />
      </div>
      <div
        hidden={selected !== "wheel"}
        {...stylex.props(selected !== "wheel" && styles.hidden)}
      >
        <ContentSection title="Streamlabs wheel">
          <StreamlabsWheelConnection
            client={client}
            active={active && selected === "wheel"}
            disabled={disabled || !active}
            setup
          />
        </ContentSection>
      </div>
      <div hidden={!isWebhook} {...stylex.props(!isWebhook && styles.hidden)}>
        {error && (
          <OperationError
            message={error}
            disabled={disabled}
            retry={() => {
              setError("");
              setRetry((n) => n + 1);
            }}
          />
        )}
        {webhooks === null
          ? !error && <Text size="small">Loading connections…</Text>
          : nativeWebhookProviders.map((provider) => {
              const identity = nativeWebhookIdentity(provider);
              const guide = guides[provider];
              const authorization = oauth.find(
                (item) => item.provider === provider,
              );
              return (
                <div
                  key={provider}
                  hidden={selected !== provider}
                  {...stylex.props(selected !== provider && styles.hidden)}
                >
                  <PluginWebhookSetup
                    compact
                    client={client}
                    pluginId={identity.pluginId}
                    source={{ id: identity.sourceId, provider }}
                    webhook={webhooks.find(
                      (item) =>
                        item.pluginId === identity.pluginId &&
                        item.sourceId === identity.sourceId,
                    )}
                    disabled={disabled || !active}
                    title={guide.name}
                    guidance={
                      <>
                        {authorization && (
                          <NativeSignIn
                            client={client}
                            name={guide.name}
                            configuration={authorization}
                            enabled={webhooks.some(
                              (item) =>
                                item.pluginId === identity.pluginId &&
                                item.sourceId === identity.sourceId &&
                                item.enabled,
                            )}
                            revision={
                              webhooks.find(
                                (item) =>
                                  item.pluginId === identity.pluginId &&
                                  item.sourceId === identity.sourceId,
                              )?.revision ?? 0
                            }
                            disabled={disabled}
                          />
                        )}
                        <Inspector
                          title={`${guide.name} webhook setup`}
                          label="Setup instructions"
                        >
                          <Text size="small">{guide.hint}</Text>
                        </Inspector>
                        <Button
                          size="small"
                          variant="secondary"
                          onClick={() => {
                            if (window.stream3)
                              void window.stream3
                                .openExternal(guide.url)
                                .catch(() =>
                                  setError(
                                    `Could not open ${guide.name} setup.`,
                                  ),
                                );
                            else
                              window.open(
                                guide.url,
                                "_blank",
                                "noopener,noreferrer",
                              );
                          }}
                        >
                          Open {guide.name} setup
                        </Button>
                      </>
                    }
                    onSaved={(value) =>
                      setWebhooks((current) => [
                        ...(current ?? []).filter(
                          (item) => item.id !== value.id,
                        ),
                        value,
                      ])
                    }
                  />
                </div>
              );
            })}
      </div>
      <div
        hidden={
          ![
            "streamelements",
            "streamlabs",
            "streamlabs-desktop",
            ...studioAppIds,
            "joysticktv",
            "discord",
          ].includes(selected)
        }
        {...stylex.props(
          ![
            "streamelements",
            "streamlabs",
            "streamlabs-desktop",
            ...studioAppIds,
            "joysticktv",
            "discord",
          ].includes(selected) && styles.hidden,
        )}
      >
        <AutomationIntegrations
          client={client}
          active={
            active &&
            [
              "streamelements",
              "streamlabs",
              "streamlabs-desktop",
              ...studioAppIds,
              "joysticktv",
              "discord",
            ].includes(selected)
          }
          provider={selected}
        />
      </div>
    </>
  );
}

const styles = stylex.create({ hidden: { display: "none" } });
