import { useState } from "react";
import { TabPanel, TabSelector } from "../ui/PanelTabs";
import * as stylex from "@stylexjs/stylex";
import {
  communityExecution,
  communityPermissions,
  companionFeedSummary,
  automationStepSummary,
  pluginRemoteMediaSummary,
  type CompiledCommunityApp,
  type InstalledPlugin,
  type PluginSource,
} from "@stream3/contracts";
import { ExpandableSections } from "../ui/ExpandableSections";
import { ContentSection } from "../ui/ContentSection";
import { CheckboxField } from "../ui/Checkbox";
import { Inspector } from "../ui/Inspector";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";
function sourceAccess(source: PluginSource) {
  switch (source.kind) {
    case "settings":
      return "Show settings · " + source.keys.join(", ");
    case "automation-state":
      return `Read global automation state: ${source.key}`;
    case "connected":
      return `${source.provider}: ${source.topic}`;
    case "poll":
      return `${source.url} · every ${source.intervalMs / 1000}s${source.auth ? ` · Authorization from secret ${source.auth.appId}/${source.auth.settingKey} (${source.auth.scheme})` : ""}`;
    case "webhook":
      return `${source.provider} webhook`;
  }
}

export function PermissionReview({
  permissions,
  previous,
}: {
  permissions: readonly string[];
  previous?: readonly string[];
}) {
  const before = new Set(previous);
  const current = new Set(permissions);
  const removed = [...before].filter((item) => !current.has(item));
  const granted = [...current].filter((item) => !before.has(item));
  return (
    <ContentSection title="Requested access" hint={String(current.size)}>
      {previous && (
        <Text size="small" tone={granted.length ? "warning" : "muted"}>
          {granted.length} new · {removed.length} removed
        </Text>
      )}
      {[...current].map((permission) => (
        <Text size="small" key={permission} xstyle={styles.wrap}>
          {previous && !before.has(permission) && <strong>New · </strong>}
          {permission}
        </Text>
      ))}
      {removed.map((permission) => (
        <Text size="small" key={permission} xstyle={styles.wrap} tone="muted">
          Removed · {permission}
        </Text>
      ))}
      {!current.size && <Text size="small">No special access requested.</Text>}
    </ContentSection>
  );
}
export function AppConsent({
  approved,
  disabled,
  onChange,
}: {
  approved: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField
      label="I trust the source and approve the requested access"
      checked={approved}
      disabled={disabled}
      onCheckedChange={onChange}
    />
  );
}
export function CompanionInfo({
  companion,
}: {
  companion: NonNullable<CompiledCommunityApp["manifest"]["companion"]>;
}) {
  return (
    <ContentSection
      title={companion.name}
      hint={companion.managed ? "Optional managed start" : "External program"}
    >
      <Text size="small" tone="warning">
        Runs separately with your operating system permissions.{" "}
        {companion.managed
          ? "Only start programs you trust. Installation alone never runs the helper."
          : "You install and start this program yourself."}
      </Text>
      {companion.managed && (
        <>
          <Text size="small" xstyle={styles.wrap}>
            {companion.managed.runtime === "node"
              ? "Included JavaScript"
              : "Separate program for " + companion.managed.platform}{" "}
            · {companion.managed.entry} · {companion.managed.version}
          </Text>
          <Text size="small" xstyle={styles.wrap}>
            Declared OS use · {companion.managed.capabilities.join(", ")}
          </Text>
          <Text size="small" tone="muted" xstyle={styles.wrap}>
            SHA-256 · {companion.managed.sha256}
          </Text>
        </>
      )}
      <Text size="small" xstyle={styles.wrap}>
        {companion.description}
      </Text>
      <Text size="small">Platforms · {companion.platforms.join(", ")}</Text>
      <Text size="small" xstyle={styles.wrap}>
        {companion.url
          ? "Author’s instructions · " + companion.url
          : "See Setup instructions in this package to connect the companion."}
      </Text>
      <Text size="small" xstyle={styles.wrap}>
        Review the requested Developer API permissions separately ·{" "}
        {companion.transport} {companion.permissions.length ? "· " : ""}
        {companion.permissions
          .map(
            (rule) =>
              "Run " +
              rule.actionId +
              (rule.observe ? " and read its activity" : ""),
          )
          .join(", ")}
      </Text>
      {companion.feeds?.map((feed) => (
        <Text key={feed.name} size="small" xstyle={styles.wrap}>
          {companionFeedSummary(feed)}
        </Text>
      ))}
      {companion.feeds?.some((f) => f.delivery) && (
        <Text size="small" tone="muted">
          Holds up to 128 commands while paired. Each unconfirmed command can be
          delivered five times. Expiry and revocation discard pending commands.
        </Text>
      )}
    </ContentSection>
  );
}

export function CommunityAppReview({
  app,
  plugins,
  pendingPluginIds,
  showName = true,
  archiveDigest,
  previousPermissions,
}: {
  app: CompiledCommunityApp;
  plugins: readonly InstalledPlugin[];
  pendingPluginIds?: ReadonlySet<string>;
  showName?: boolean;
  archiveDigest?: string;
  previousPermissions?: readonly string[];
}) {
  const {
    metadata,
    settings = [],
    dependencies = [],
    extensions = [],
    companion,
  } = app.manifest;
  const execution = communityExecution(app);
  const required = settings.filter((field) => field.required);
  const counts = [
    [app.automations?.definitions.length ?? 0, "action draft"],
    [
      app.plugins.reduce((sum, plugin) => sum + plugin.components.length, 0),
      "component",
    ],
    [app.templates?.length ?? 0, "overlay template"],
    [app.assets?.length ?? 0, "asset"],
    [extensions.length, "background task"],
  ] as const;
  return (
    <div {...stylex.props(styles.stack)}>
      {showName && <h2 {...stylex.props(styles.title)}>{metadata.name}</h2>}
      <Text size="small" tone="muted" xstyle={styles.wrap}>
        {metadata.id} · {metadata.version} · by {metadata.author}
      </Text>
      {archiveDigest && (
        <Text size="small" tone="muted" xstyle={styles.wrap}>
          ZIP SHA-256 · {archiveDigest}
        </Text>
      )}
      {metadata.description && <Text size="small">{metadata.description}</Text>}
      {metadata.publisherId && (
        <Text size="small" xstyle={styles.wrap}>
          Publisher ID · {metadata.publisherId}
        </Text>
      )}
      {metadata.license && (
        <Text size="small" xstyle={styles.wrap}>
          License · {metadata.license}
        </Text>
      )}
      {metadata.support && (
        <Text size="small" xstyle={styles.wrap}>
          Support · {metadata.support}
        </Text>
      )}
      {app.manifest.host.optional?.length ? (
        <Text size="small" xstyle={styles.wrap}>
          Optional features · {app.manifest.host.optional.join(", ")}
        </Text>
      ) : null}
      {app.manifest.updates?.ed25519 && (
        <Text size="small" tone="warning" xstyle={styles.wrap}>
          Future feed downloads require the publisher’s Ed25519 key. Compare
          this key with the author before installation ·{" "}
          {app.manifest.updates.ed25519}
        </Text>
      )}
      <Text>
        {counts
          .filter(([n]) => n)
          .map(([n, label]) => n + " " + label + (n === 1 ? "" : "s"))
          .join(" · ")}
      </Text>
      <Text size="small">
        Installation does not deploy actions or publish overlays.
      </Text>
      {(execution.quickjs.length > 0 ||
        execution.browser.length > 0 ||
        execution.program) && (
        <Text size="small" tone="muted" xstyle={styles.wrap}>
          {[
            execution.quickjs.length > 0 &&
              "Live runs isolated scripts when actions fire.",
            execution.browser.length > 0 &&
              "Browser code runs during preview and playback.",
            execution.program === "managed" &&
              "Starting the managed helper requires separate approval.",
            execution.program === "independent" &&
              "You start and pair the external program separately.",
          ]
            .filter(Boolean)
            .join(" ")}
        </Text>
      )}
      <Text size="small" tone="warning">
        Community apps come from independent authors. stream3 does not host or
        verify them. Only install code from a source you trust.
      </Text>
      {required.length > 0 && (
        <Text size="small" xstyle={styles.wrap}>
          Required setup ·{" "}
          {required
            .map((field) => field.label + " (" + field.type + ")")
            .join(", ")}
        </Text>
      )}
      {dependencies.length > 0 && (
        <Text size="small" xstyle={styles.wrap}>
          Install first ·{" "}
          {dependencies.map((item) => item.id + " " + item.version).join(", ")}
        </Text>
      )}
      {extensions.map((item) => (
        <Text size="small" key={item.id}>
          {item.name} runs every {item.intervalMs / 1000}s after you start it.
        </Text>
      ))}
      {companion && <CompanionInfo companion={companion} />}
      <PermissionReview
        permissions={communityPermissions(app)}
        previous={previousPermissions}
      />
      {previousPermissions &&
        settings.some((field) => field.type === "secret") && (
          <Text size="small">
            If the app changes where it sends a credential, enter that
            credential again in Settings after the update.
          </Text>
        )}
      {app.readme && (
        <Inspector title="Setup instructions">
          <pre {...stylex.props(styles.code)}>{app.readme}</pre>
        </Inspector>
      )}
      <Inspector title="Technical details">
        <CommunityAppDetails
          app={app}
          plugins={plugins}
          pendingPluginIds={pendingPluginIds}
        />
      </Inspector>
    </div>
  );
}

export function CommunityAppDetails({
  app,
  plugins,
  pendingPluginIds,
}: {
  app: CompiledCommunityApp;
  plugins: readonly InstalledPlugin[];
  pendingPluginIds?: ReadonlySet<string>;
}) {
  const [tab, setTab] = useState<"permissions" | "components" | "package">(
    "permissions",
  );
  const { metadata } = app.manifest;
  return (
    <TabSelector
      label="Package details"
      xstyle={styles.stack}
      headerStyle={styles.tabs}
      value={tab}
      onValueChange={setTab}
      options={[
        { value: "permissions", label: "Permissions" },
        { value: "components", label: "Components" },
        { value: "package", label: "Package" },
      ]}
    >
      <TabPanel value="permissions">
        <ContentSection
          title="Actions and permissions"
          hint={String(app.automations?.definitions.length ?? 0)}
        >
          <ExpandableSections
            items={(app.automations?.definitions ?? []).map((action) => ({
              id: action.id,
              title: action.name,
              hint: `${action.triggers.length} triggers`,
              content: (
                <>
                  <Text size="small" tone="muted">
                    {action.triggers.length} triggers · Queue: {action.queue}
                  </Text>
                  <ContentSection title="Triggers">
                    <pre {...stylex.props(styles.code)}>
                      {JSON.stringify(action.triggers, null, 2)}
                    </pre>
                  </ContentSection>
                  {action.steps.map((step, index) => (
                    <div key={index} {...stylex.props(styles.stack)}>
                      <Text size="small">
                        {index + 1}. {automationStepSummary(step)}
                      </Text>
                      {step.type !== "script" && (
                        <ContentSection title="Step configuration">
                          <pre {...stylex.props(styles.code)}>
                            {JSON.stringify(step, null, 2)}
                          </pre>
                        </ContentSection>
                      )}
                      {step.type === "script" && (
                        <>
                          {step.capabilities.variables.map(
                            (rule, ruleIndex) => (
                              <Text
                                key={ruleIndex}
                                size="small"
                                tone="muted"
                                xstyle={styles.wrap}
                              >
                                Variable {rule.scope} / {rule.keyPrefix || "*"}:{" "}
                                {[rule.read && "read", rule.write && "write"]
                                  .filter(Boolean)
                                  .join(", ")}
                              </Text>
                            ),
                          )}
                          {step.capabilities.operations.map(
                            (rule, ruleIndex) => (
                              <Text
                                key={ruleIndex}
                                size="small"
                                tone="muted"
                                xstyle={styles.wrap}
                              >
                                {rule.id}
                                {rule.connectionId
                                  ? ` · Connection: ${rule.connectionId}`
                                  : ""}
                                {rule.inputs
                                  ? ` · Inputs: ${JSON.stringify(rule.inputs)}`
                                  : " · All inputs"}
                              </Text>
                            ),
                          )}
                          <ContentSection title="Script source">
                            <pre {...stylex.props(styles.code)}>
                              {step.source}
                            </pre>
                          </ContentSection>{" "}
                        </>
                      )}
                    </div>
                  ))}
                </>
              ),
            }))}
          />
          {!app.automations && (
            <Text size="small" tone="muted">
              No actions.
            </Text>
          )}
        </ContentSection>
      </TabPanel>
      <TabPanel value="components">
        <ContentSection
          title="Components and sources"
          hint={String(
            app.plugins.reduce(
              (sum, plugin) => sum + plugin.components.length,
              0,
            ),
          )}
        >
          {app.plugins.map((plugin) => {
            const previous = plugins.find(
              (item) => item.manifest.id === plugin.id,
            );
            return (
              <div key={plugin.id} {...stylex.props(styles.stack)}>
                <Text size="small">
                  {plugin.name} · {plugin.version}
                  {pendingPluginIds && !pendingPluginIds.has(plugin.id)
                    ? " · Already installed"
                    : previous
                      ? ` · Replaces ${previous.manifest.version}`
                      : " · New integration"}
                </Text>
                {plugin.controls?.map((control) => (
                  <Text key={control.id} size="small" tone="muted">
                    Owner control: {control.name} · Action: {control.actionId}
                    {control.fields
                      ? ` · Inputs: ${JSON.stringify(control.fields)}`
                      : ""}
                  </Text>
                ))}
                <ExpandableSections
                  items={plugin.components.map((component) => ({
                    id: component.id,
                    title: component.name,
                    content: (
                      <>
                        <Text size="small" tone="muted">
                          {component.html === undefined
                            ? "Text"
                            : "HTML and scripts"}{" "}
                          · Inputs:{" "}
                          {Object.entries(component.inputs ?? {})
                            .map(([key, source]) => key + " → " + source)
                            .join(", ") || "None"}
                        </Text>
                        {component.html !== undefined &&
                          pluginRemoteMediaSummary(component.remoteMedia) && (
                            <Text size="small" tone="muted">
                              Remote media ·{" "}
                              {pluginRemoteMediaSummary(component.remoteMedia)}.
                              Your browser contacts these hosts directly;
                              requests can reveal source data in URLs.
                            </Text>
                          )}
                        <pre {...stylex.props(styles.code)}>
                          {component.html ?? component.template}
                        </pre>
                      </>
                    ),
                  }))}
                />
                {plugin.sources.map((source) => (
                  <Text
                    key={source.id}
                    size="small"
                    tone="muted"
                    xstyle={styles.wrap}
                  >
                    {source.id}: {sourceAccess(source)}
                  </Text>
                ))}
              </div>
            );
          })}
          {!app.plugins.length && (
            <Text size="small" tone="muted">
              No components.
            </Text>
          )}
        </ContentSection>
      </TabPanel>
      <TabPanel value="package">
        <Text size="small">{metadata.id}</Text>
        {app.readme && (
          <ContentSection title="Setup and limitations">
            <pre {...stylex.props(styles.code)}>{app.readme}</pre>
          </ContentSection>
        )}
        {(app.manifest.dependencies?.length ?? 0) > 0 && (
          <ContentSection title="Dependencies">
            {app.manifest.dependencies!.map((dependency) => (
              <Text key={dependency.id} size="small">
                {dependency.id} · {dependency.version}
              </Text>
            ))}
          </ContentSection>
        )}
        {(app.manifest.settings?.length ?? 0) > 0 && (
          <ContentSection title="Configuration">
            {app.manifest.settings!.map((field) => (
              <Text key={field.key} size="small">
                {field.label} · {field.type}
                {field.required ? " · Required" : ""}
              </Text>
            ))}
            <Text size="small" tone="muted">
              Schema version {app.manifest.settingsVersion ?? 1}. Secrets remain
              in the host credential vault.
            </Text>
          </ContentSection>
        )}
        {!!app.manifest.requests?.length && (
          <ContentSection title="External requests">
            {app.manifest.requests.map((request) => (
              <Text key={request.id} size="small">
                {request.id}: {request.method} {request.url}
                {request.secret
                  ? ` · Secret ${request.secret.settingKey} in ${request.secret.location} ${request.secret.name}`
                  : ""}
              </Text>
            ))}
          </ContentSection>
        )}
        {app.manifest.resources && (
          <ContentSection title="Persistent resources">
            {app.manifest.resources.collections.map((name) => (
              <Text key={`collection:${name}`} size="small">
                Collection: {name} · Data retained on removal
              </Text>
            ))}
            {app.manifest.resources.jobNamespaces.map((name) => (
              <Text key={`jobs:${name}`} size="small">
                Jobs: {name} · Future deliveries cancelled on removal
              </Text>
            ))}
          </ContentSection>
        )}
        {!!app.assets?.length && (
          <ContentSection title="Assets" hint={String(app.assets.length)}>
            {app.assets.map((asset) => (
              <Text key={asset.path} size="small" tone="muted">
                {asset.path} · {asset.mime} · {(asset.bytes / 1024).toFixed(1)}{" "}
                KiB
              </Text>
            ))}
          </ContentSection>
        )}
      </TabPanel>
    </TabSelector>
  );
}

const styles = stylex.create({
  tabs: {
    position: "sticky",
    top: 0,
    backgroundColor: colors["--panel"],
    zIndex: 1,
    paddingBottom: space.md,
  },
  title: { marginBlock: 0, marginInline: 0, fontSize: 20, fontWeight: 600 },
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    minWidth: 0,
  },
  wrap: { overflowWrap: "anywhere" },
  code: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    fontSize: 11,
    color: colors["--muted"],
    marginBlock: 0,
    marginInline: 0,
  },
});
