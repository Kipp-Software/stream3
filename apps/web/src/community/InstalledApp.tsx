import { CompanionAccess } from "./CompanionAccess";
import { AppComponentPreview } from "./AppComponentPreview";
import { ComponentPlayers } from "./ComponentPlayers";
import { PublisherReleases } from "./PublisherReleases";
import { useEffect, useState } from "react";
import { PluginWebhookSetup } from "../plugins/PluginWebhookSetup";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import { pluginRemoteMediaSummary } from "@stream3/contracts";
import type {
  AccountConnection,
  ApiOutput,
  CommunityAppInstallation,
  CommunityConfiguration,
  CompiledCommunityApp,
  InstalledPlugin,
  PluginManifest,
  PluginWebhook,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Dialog } from "../ui/Dialog";
import { TabPanel, TabSelector } from "../ui/PanelTabs";
import { OperationError } from "../ui/OperationError";
import { Text } from "../ui/Text";
import { integrationStyles as layout } from "../ui/integration.styles";
import { space } from "../ui/tokens.stylex";
import {
  CommunitySettings,
  type SettingsDraft,
  type AppConnectionTarget,
} from "./CommunitySettings";
import { AppActions } from "./AppActions";
import { PermissionReview, CompanionInfo } from "./CommunityAppReview";

export type AppDestinations = {
  accounts?: readonly AccountConnection[];
  webhooks?: readonly PluginWebhook[] | null;
  overlay?: { id: string; name: string };
  openOverlay?: (id: string) => void;
  onInsert?: (manifest: PluginManifest, componentId: string) => void;
  onAutomations?: (id: string) => void;
  onConnect?: (target: AppConnectionTarget) => void;
  savedWebhook?: (webhook: PluginWebhook) => void;
};
type Summary = ApiOutput<"/api/community-apps/summary">;
export type AppTab = "overview" | "settings" | "package";
export function InstalledApp({
  client,
  reviewRelease,
  active,
  installation,
  plugins,
  disabled,
  accounts = [],
  webhooks,
  onAutomations,
  onConnect,
  savedWebhook,
  webhookDirty,
  onWebhookEdit,
  onInsert,
  overlay,
  openOverlay,
  tab,
  selectTab,
  draft,
  edit,
  refresh,
  run,
  reload,
}: AppDestinations & {
  reviewRelease?: (app: CompiledCommunityApp, digest?: string) => Promise<void>;
  client: Stream3Client;
  active: boolean;
  disabled: boolean;
  installation: CommunityAppInstallation;
  plugins: readonly InstalledPlugin[];
  tab: AppTab;
  selectTab: (tab: AppTab) => void;
  draft: SettingsDraft | null;
  webhookDirty: boolean;
  onWebhookEdit: (id: string, dirty: boolean) => void;
  edit: (next: SettingsDraft | null) => void;
  refresh: () => void;
  reload: number;
  run: (label: string, operation: () => Promise<string>) => void;
}) {
  const [configuration, setConfiguration] = useState<CommunityConfiguration>();
  const [summary, setSummary] = useState<Summary>();
  const [grantRevision, setGrantRevision] = useState(0);
  const [error, setError] = useState("");
  const { appId, requestId, revision } = installation;
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void Promise.all([
      client.request("/api/community-apps/summary", { requestId }, options),
      client.request("/api/community-settings/read", { appId }, options),
    ])
      .then(([next, settings]) => {
        if (controller.signal.aborted) return;
        if (next.installation.revision !== revision)
          throw new Error(
            "The installation changed. Refresh apps to review the new version.",
          );
        setSummary(next);
        setConfiguration((previous) =>
          previous && previous.revision > settings.revision
            ? previous
            : settings,
        );
        setError("");
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not check the app setup.",
          );
      });
    return () => controller.abort();
  }, [client, active, appId, requestId, revision, reload]);
  const missing =
    configuration?.fields.filter((field) =>
      configuration.missing?.includes(field.key),
    ) ?? [];
  const sources = plugins.flatMap((plugin) => plugin.manifest.sources);
  const disconnected = [
    ...new Set(
      sources.flatMap((source) =>
        source.kind === "connected" &&
        !accounts.some(
          (account) =>
            account.provider === source.provider &&
            (!source.account ||
              account.accountId === configuration?.values[source.account]) &&
            account.status === "connected",
        )
          ? [source.provider]
          : [],
      ),
    ),
  ];
  const hooks = sources
    .filter((source) => source.kind === "webhook")
    .map((source) => ({
      source,
      webhook: webhooks?.find(
        (item) =>
          item.pluginId === appId &&
          item.sourceId === source.id &&
          item.provider === source.provider,
      ),
    }));
  const pendingHooks = hooks.filter(
    ({ webhook }) =>
      !webhook?.enabled || (webhook.relay && webhook.relay.status !== "ready"),
  );
  const dirty = !!draft || webhookDirty;
  const ready =
    !!configuration &&
    !error &&
    !dirty &&
    !missing.length &&
    installation.plugins.length === plugins.length;
  const setup =
    !!missing.length || !!pendingHooks.length || !!disconnected.length;
  const components = plugins.flatMap((plugin) =>
    plugin.manifest.components.map((component) => ({
      manifest: plugin.manifest,
      component,
    })),
  );
  const base = { requestId, expectedRevision: revision };
  return (
    <>
      {error && (
        <OperationError message={error} retry={refresh} disabled={disabled} />
      )}
      {!summary && !error && (
        <Text as="output" tone="muted">
          Checking setup…
        </Text>
      )}
      <TabSelector
        label={installation.name + " views"}
        value={tab}
        onValueChange={selectTab}
        options={[
          { value: "overview", label: "Overview" },
          { value: "settings", label: "Settings" },
          { value: "package", label: "Package" },
        ]}
      >
        <TabPanel value="overview">
          <div {...stylex.props(layout.section)}>
            {summary && (
              <section
                {...stylex.props(layout.section)}
                aria-label="Setup checklist"
              >
                <h3 {...stylex.props(layout.sectionTitle)}>
                  {setup
                    ? "Finish setup"
                    : dirty
                      ? "Unsaved settings"
                      : "Setup complete"}
                </h3>
                {missing.length > 0 && (
                  <Text xstyle={layout.name}>
                    Set {missing.map((field) => field.label).join(", ")} in
                    Settings before deploying actions.
                  </Text>
                )}
                {pendingHooks.map(({ source, webhook }) => (
                  <Text key={source.id} xstyle={layout.name}>
                    {webhook?.enabled
                      ? "Check the " +
                        source.id +
                        " webhook in Settings. Relay status · " +
                        webhook.relay?.status
                      : "Enable the " +
                        source.id +
                        " webhook to receive events."}
                  </Text>
                ))}
                {dirty && (
                  <Text tone="warning" size="small">
                    Save or discard your changes in Settings to finish setup.
                  </Text>
                )}
                {disconnected.map((provider) => (
                  <ActionGroup key={provider}>
                    <Text>Connect {provider} to display data.</Text>
                    {onConnect && (
                      <Button
                        size="small"
                        onClick={() => onConnect({ id: provider })}
                      >
                        Connect {provider}
                      </Button>
                    )}
                  </ActionGroup>
                ))}
                <ActionGroup>
                  {(setup || dirty) && (
                    <Button
                      size="small"
                      variant="primary"
                      onClick={() => selectTab("settings")}
                    >
                      Open settings
                    </Button>
                  )}
                  {summary.readme && (
                    <Button size="small" onClick={() => selectTab("package")}>
                      Setup instructions
                    </Button>
                  )}
                </ActionGroup>
                {summary.companion && (
                  <>
                    <CompanionInfo companion={summary.companion} />
                    {active && (
                      <CompanionAccess
                        managed={summary.companion.managed}
                        key={[
                          installation.installationId,
                          installation.revision,
                          grantRevision,
                          reload,
                        ].join(":")}
                        client={client}
                        installation={installation}
                        disabled={disabled || !ready}
                      />
                    )}
                  </>
                )}
              </section>
            )}
            {summary && summary.templates.length > 0 && (
              <section aria-label="Overlay templates">
                <h3 {...stylex.props(layout.sectionTitle)}>
                  Overlay templates
                </h3>
                {summary.templates.map((template) => (
                  <div
                    key={template.id}
                    {...stylex.props(layout.row, styles.row)}
                  >
                    <Text xstyle={layout.name}>{template.name}</Text>
                    <Button
                      size="small"
                      disabled={disabled}
                      onClick={() =>
                        run("Creating overlay draft", async () => {
                          const result = await client.request(
                            "/api/community-apps/template",
                            { ...base, templateId: template.id },
                          );
                          openOverlay?.(result.id);
                          return "Created an overlay draft. Publish separately when ready.";
                        })
                      }
                    >
                      Create draft
                    </Button>
                  </div>
                ))}
              </section>
            )}
            {active &&
              tab === "overview" &&
              plugins.map(
                (plugin) =>
                  plugin.manifest.components.some((c) => c.playback) && (
                    <ComponentPlayers
                      key={plugin.manifest.id + ":" + plugin.revision}
                      client={client}
                      pluginId={plugin.manifest.id}
                      pluginRevision={plugin.revision}
                      disabled={disabled}
                    />
                  ),
              )}
            {components.length > 0 && (
              <section aria-label="Overlay components">
                <h3 {...stylex.props(layout.sectionTitle)}>
                  Overlay components
                </h3>
                <Text size="small" tone="muted">
                  {overlay
                    ? "Add to " +
                      overlay.name +
                      " as a draft. Publish separately when ready."
                    : "Open an editable overlay to add a component."}
                </Text>
                {components.map(({ manifest, component }) => {
                  const sample =
                    summary?.samples &&
                    Object.hasOwn(summary.samples, component.id)
                      ? summary.samples[component.id]
                      : undefined;
                  const canPreview =
                    sample !== undefined ||
                    !Object.keys(component.inputs ?? {}).length;
                  const remote =
                    component.html !== undefined &&
                    pluginRemoteMediaSummary(component.remoteMedia);
                  return (
                    <div
                      key={component.id}
                      {...stylex.props(layout.row, styles.row)}
                    >
                      <div {...stylex.props(layout.name)}>
                        <Text>{component.name}</Text>
                        {remote && (
                          <Text as="p" size="small" tone="warning">
                            Rendering contacts external hosts · {remote}
                          </Text>
                        )}
                      </div>
                      <ActionGroup>
                        {active && tab === "overview" && canPreview && (
                          <Dialog
                            title={"Preview " + component.name}
                            xstyle={layout.dialog}
                            trigger={
                              <Button
                                size="small"
                                disabled={disabled}
                                aria-label={"Preview " + component.name}
                              >
                                Preview
                              </Button>
                            }
                          >
                            <AppComponentPreview
                              manifest={manifest}
                              componentId={component.id}
                              sample={sample}
                              origin={client.session.url
                                .trim()
                                .replace(/\/+$/, "")}
                            />
                          </Dialog>
                        )}
                        <Button
                          size="small"
                          disabled={disabled || !onInsert}
                          onClick={() => onInsert?.(manifest, component.id)}
                        >
                          Add to overlay
                        </Button>
                      </ActionGroup>
                    </div>
                  );
                })}
              </section>
            )}
            {summary && summary.assets.length > 0 && (
              <section aria-label="App assets">
                <h3 {...stylex.props(layout.sectionTitle)}>Assets</h3>
                {summary.assets.map((asset) => (
                  <div
                    key={asset.path}
                    {...stylex.props(layout.row, styles.row)}
                  >
                    <div {...stylex.props(layout.name)}>
                      <Text>{asset.path}</Text>{" "}
                      <Text tone="muted" size="small">
                        {asset.mime} · {(asset.bytes / 1024).toFixed(1)} KiB
                      </Text>
                    </div>
                    {(asset.mime.startsWith("image/") ||
                      asset.mime.startsWith("font/")) && (
                      <Button
                        size="small"
                        disabled={disabled || !overlay}
                        onClick={() =>
                          overlay &&
                          run("Copying asset", async () => {
                            await client.request("/api/community-apps/asset", {
                              ...base,
                              path: asset.path,
                              overlayId: overlay.id,
                            });
                            return (
                              "Copied " +
                              asset.path +
                              " to " +
                              overlay.name +
                              "."
                            );
                          })
                        }
                      >
                        {overlay
                          ? "Copy to " + overlay.name
                          : "Open an overlay to copy"}
                      </Button>
                    )}
                  </div>
                ))}
              </section>
            )}
            <AppActions
              companion={!summary || !!summary.companion}
              configuration={configuration}
              client={client}
              refreshKey={reload}
              onDeactivation={() => setGrantRevision((value) => value + 1)}
              installation={installation}
              active={active}
              disabled={disabled}
              ready={ready}
              dirty={dirty}
              plugins={plugins}
              onAutomations={onAutomations}
            />
          </div>
        </TabPanel>
        <TabPanel value="settings">
          <div {...stylex.props(layout.section)}>
            {configuration &&
              (configuration.fields.length > 0 ||
                !!configuration.directories?.length ||
                !!configuration.media?.length ||
                !!configuration.requestSetup?.length ||
                !!draft ||
                !hooks.length) && (
                <CommunitySettings
                  plugins={plugins}
                  samples={summary?.samples}
                  client={client}
                  configuration={configuration}
                  accounts={accounts}
                  onConnect={onConnect}
                  disabled={disabled}
                  draft={draft}
                  edit={edit}
                  refresh={refresh}
                  saved={(next) => {
                    setConfiguration(next);
                    edit(null);
                  }}
                />
              )}
            {savedWebhook &&
              hooks.map(({ source, webhook }) => (
                <PluginWebhookSetup
                  key={source.id}
                  client={client}
                  pluginId={appId}
                  source={source}
                  webhook={webhook}
                  disabled={!active || disabled || !webhooks}
                  onSaved={savedWebhook}
                  onDirtyChange={(dirty) => onWebhookEdit(source.id, dirty)}
                />
              ))}
          </div>
        </TabPanel>
        <TabPanel value="package">
          {summary && (
            <div {...stylex.props(layout.section)}>
              {summary.metadata?.license && (
                <Text size="small" xstyle={layout.name}>
                  License · {summary.metadata.license}
                </Text>
              )}
              {summary.metadata?.support && (
                <Text size="small" xstyle={layout.name}>
                  Support · {summary.metadata.support}
                </Text>
              )}
              {reviewRelease && summary.previousVersion && (
                <>
                  <Text size="small" tone="muted">
                    The previous package is retained for review. Restoring
                    compatible code cannot undo data migrations or external
                    changes. You must approve helper startup again.
                  </Text>
                  <Button
                    size="small"
                    disabled={disabled || !active || dirty}
                    onClick={() =>
                      run("Loading previous package", async () => {
                        const previous = await client.request(
                          "/api/community-apps/previous",
                          { requestId, expectedRevision: revision },
                        );
                        await reviewRelease(previous);
                        return "Previous package loaded for review.";
                      })
                    }
                  >
                    Review rollback to {summary.previousVersion}
                  </Button>
                </>
              )}
              {reviewRelease && summary.updates && (
                <PublisherReleases
                  summary={summary}
                  client={client}
                  run={run}
                  disabled={disabled || !active || !!draft || webhookDirty}
                  review={reviewRelease}
                />
              )}
              {summary.readme && (
                <section>
                  <h3 {...stylex.props(layout.sectionTitle)}>
                    Setup instructions
                  </h3>
                  <Text as="p" xstyle={styles.instructions}>
                    {summary.readme}
                  </Text>
                </section>
              )}
              <PermissionReview permissions={summary.permissions} />
              <Text size="small" xstyle={layout.name}>
                {appId} · Compiled package SHA-256 · {installation.digest}
              </Text>
              <Text size="small" tone="muted">
                Before removal, stop background activity, deactivate actions and
                remove references from overlay drafts and publications.
              </Text>
            </div>
          )}
        </TabPanel>
      </TabSelector>
    </>
  );
}

const styles = stylex.create({
  row: { flexWrap: "wrap", gap: space.sm },
  instructions: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
});
