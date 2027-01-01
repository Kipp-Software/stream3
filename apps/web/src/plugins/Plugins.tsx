import { elgatoPanels, type ElgatoPanel } from "../connections/destinations";
import type { StudioLink } from "@stream3/contracts";
import { StatusRegion } from "../ui/StatusRegion";
import { CommunityApps } from "../community/CommunityApps";
import { ElgatoIntegrations } from "../connections/ElgatoIntegrations";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Monitor, RefreshCw } from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import {
  nativeWebhookProviders,
  nativeWebhookIdentity,
  type AccountConnection,
  type InstalledPlugin,
  type PluginManifest,
  type PluginWebhook,
} from "@stream3/contracts";
import { IconButton } from "../ui/Button";
import { integrationStyles as layout } from "../ui/integration.styles";
import { Listbox, ListboxRow, ListboxGroup } from "../ui/Listbox";
import { ListItemButton } from "../ui/ListItemButton";
import { OperationError } from "../ui/OperationError";
import { Input } from "../ui/Field";
import { PluginWebhookSetup } from "./PluginWebhookSetup";
import { Spinner } from "../ui/Spinner";
import { Text } from "../ui/Text";
import { space } from "../ui/tokens.stylex";

export function Plugins({
  client,
  active,
  online,
  onInsert,
  view,
  onAutomations,
  onConnect,
  accounts,
  overlay,
  openOverlay,
  link,
}: {
  link?: Extract<StudioLink, { page: "devices" | "apps" }>;
  client: Stream3Client;
  active: boolean;
  online: boolean;
  onInsert?: (manifest: PluginManifest, componentId: string) => void;
  view: "apps" | "devices";
  onAutomations?: (id: string) => void;
  accounts: readonly AccountConnection[];
  overlay?: { id: string; name: string };
  openOverlay: (id: string) => void;
  onConnect: (target: {
    id: "obs" | "remote" | "discord" | "twitch" | "youtube" | "kick";
  }) => void;
}) {
  const [setupId, setSetupId] = useState("device:studio");
  const [query, setQuery] = useState("");
  const [appliedDevice, setAppliedDevice] = useState<typeof link>();
  if (
    active &&
    view === "devices" &&
    link?.page === "devices" &&
    link !== appliedDevice
  ) {
    setAppliedDevice(link);
    if (link.device) {
      setQuery("");
      setSetupId("device:" + link.device);
    }
  }
  const [webhooks, setWebhooks] = useState<PluginWebhook[] | null>(null);
  const [plugins, setPlugins] = useState<InstalledPlugin[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  function refresh() {
    setBusy(true);
    setReload((value) => value + 1);
  }
  const listGeneration = useRef(0);
  useEffect(() => {
    if (!active || !online) return;

    const generation = ++listGeneration.current;
    const controller = new AbortController();
    void Promise.all([
      client.request("/api/plugins/list", {}, { signal: controller.signal }),
      client.request(
        "/api/plugins/webhooks",
        {},
        { signal: controller.signal },
      ),
    ])
      .then(([result, hooks]) => {
        if (
          !controller.signal.aborted &&
          generation === listGeneration.current
        ) {
          setError("");
          setPlugins(result.plugins);
          setWebhooks(hooks.webhooks);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted && generation === listGeneration.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load app components.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => {
      controller.abort();
    };
  }, [client, active, online, reload]);
  useEffect(() => {
    if (!active || !online) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const generation = listGeneration.current;
      try {
        const result = await client.request(
          "/api/plugins/webhooks",
          {},
          { signal: controller.signal },
        );
        if (!controller.signal.aborted && generation === listGeneration.current)
          setWebhooks(result.webhooks);
      } catch {
        // Preserve setup edits and retry while this page is visible.
      } finally {
        if (!controller.signal.aborted)
          timer = setTimeout(() => void refresh(), 3000);
      }
    };
    timer = setTimeout(() => void refresh(), 3000);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, active, online]);
  const disabled = !!busy || !online;
  const retainedWebhooks =
    plugins &&
    webhooks?.filter(
      (webhook) =>
        !nativeWebhookProviders.some(
          (provider) =>
            nativeWebhookIdentity(provider).pluginId === webhook.pluginId,
        ) &&
        !plugins.some(
          (plugin) =>
            plugin.manifest.id === webhook.pluginId &&
            plugin.manifest.sources.some(
              (source) =>
                source.kind === "webhook" &&
                source.id === webhook.sourceId &&
                source.provider === webhook.provider,
            ),
        ),
    );
  const term = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(term);
  const matchingDevices = elgatoPanels.filter((item) => matches(item.name));
  const matchingHooks = (retainedWebhooks ?? []).filter((hook) =>
    matches(hook.pluginId + " " + hook.sourceId),
  );
  const otherDevices = term
    ? (
        [
          { id: "obs", name: "Capture & devices" },
          { id: "remote", name: "iPhone remote" },
        ] as const
      ).filter(({ name }) => matches(name))
    : [];
  const devicePanel: ElgatoPanel =
    elgatoPanels.find((item) => setupId === `device:${item.id}`)?.id ??
    "studio";
  function savedWebhook(webhook: PluginWebhook) {
    ++listGeneration.current;
    setWebhooks((current) =>
      current?.some(
        (item) => item.id === webhook.id && item.revision > webhook.revision,
      )
        ? current
        : [
            ...(current ?? []).filter((item) => item.id !== webhook.id),
            webhook,
          ],
    );
  }
  return (
    <div
      hidden={!active}
      {...stylex.props(styles.root, !active && styles.hidden)}
    >
      <div
        hidden={view !== "apps"}
        {...stylex.props(styles.root, view !== "apps" && styles.hidden)}
      >
        {error && (
          <OperationError message={error} retry={refresh} disabled={disabled} />
        )}
        <CommunityApps
          link={link?.page === "apps" ? link : undefined}
          client={client}
          active={active && view === "apps"}
          onInsert={onInsert}
          onAutomations={onAutomations}
          savedWebhook={savedWebhook}
          online={online}
          refreshing={busy}
          plugins={plugins}
          installed={refresh}
          webhooks={webhooks}
          accounts={accounts}
          onConnect={onConnect}
          overlay={overlay}
          openOverlay={openOverlay}
        />
      </div>
      <div
        hidden={view !== "devices"}
        {...stylex.props(styles.root, view !== "devices" && styles.hidden)}
      >
        <header {...stylex.props(layout.header)}>
          <h1 {...stylex.props(layout.title)}>Devices & services</h1>
          <IconButton
            variant="quiet"
            label="Refresh services"
            disabled={disabled}
            onClick={refresh}
          >
            <RefreshCw size={15} />
          </IconButton>
        </header>
        <div {...stylex.props(layout.body)}>
          <aside
            {...stylex.props(layout.library)}
            aria-label="Devices and services"
          >
            <div {...stylex.props(layout.search)}>
              <Input
                aria-label="Search devices and services"
                placeholder="Search devices and services…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div {...stylex.props(layout.list)}>
              {(matchingDevices.length > 0 || matchingHooks.length > 0) && (
                <Listbox
                  label="Device or service"
                  value={setupId}
                  onValueChange={setSetupId}
                >
                  {matchingDevices.length > 0 && (
                    <ListboxGroup label="Devices">
                      {matchingDevices.map((item) => (
                        <ListboxRow
                          key={item.id}
                          leading={<Monitor size={16} />}
                          title={item.name}
                          value={`device:${item.id}`}
                        />
                      ))}
                    </ListboxGroup>
                  )}
                  {matchingHooks.length > 0 && (
                    <ListboxGroup label="Retained webhooks">
                      {matchingHooks.map((webhook) => (
                        <ListboxRow
                          key={webhook.id}
                          reserveIconSpace
                          title={webhook.pluginId}
                          description={`Retained · ${webhook.sourceId}`}
                          value={`webhook:${webhook.id}`}
                        />
                      ))}
                    </ListboxGroup>
                  )}
                </Listbox>
              )}
              {otherDevices.map(({ id, name }) => (
                <ListItemButton
                  key={id}
                  title={name}
                  description="Open in Connections"
                  leading={<Monitor size={16} />}
                  onClick={() => onConnect({ id })}
                />
              ))}
              {term &&
                !matchingDevices.length &&
                !matchingHooks.length &&
                !otherDevices.length && <Text size="small">No matches.</Text>}
            </div>
          </aside>
          <section
            aria-label="Selected device or service"
            {...stylex.props(layout.detail)}
          >
            {error && <OperationError message={error} />}
            {!online && (
              <OperationError message="Reconnect to the host to manage devices and services." />
            )}
            {busy && (
              <StatusRegion xstyle={styles.actions}>
                <Spinner size={12} />
                <Text size="small">Refreshing services…</Text>
              </StatusRegion>
            )}
            <div
              hidden={!setupId.startsWith("device:")}
              {...stylex.props(!setupId.startsWith("device:") && styles.hidden)}
            >
              <ElgatoIntegrations
                client={client}
                active={active && online && view === "devices"}
                disabled={disabled}
                panel={devicePanel}
              />
            </div>
            {retainedWebhooks?.map((webhook) => (
              <div
                key={webhook.id}
                hidden={setupId !== `webhook:${webhook.id}`}
                {...stylex.props(
                  layout.content,
                  setupId !== `webhook:${webhook.id}` && styles.hidden,
                )}
              >
                <h2 {...stylex.props(layout.title)}>Retained webhook</h2>{" "}
                <PluginWebhookSetup
                  compact
                  retained={!webhook.enabled}
                  client={client}
                  pluginId={webhook.pluginId}
                  source={{
                    id: webhook.sourceId,
                    kind: "webhook",
                    provider: webhook.provider,
                  }}
                  webhook={webhook}
                  disabled={disabled}
                  onSaved={savedWebhook}
                />
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

const styles = stylex.create({
  root: { display: "flex", flex: 1, minHeight: 0, flexDirection: "column" },
  hidden: { display: "none" },
  actions: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
  },
});
