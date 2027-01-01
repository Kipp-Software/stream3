import type { ElgatoPanel } from "./destinations";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { type Stream3Client } from "@stream3/client";
import type {
  ElgatoIntegrations as Settings,
  ElgatoSetup,
  ControlCenterDevice,
} from "@stream3/contracts";
import { integrationStyles as layout } from "../ui/integration.styles";
import { ActionGroup } from "../ui/ActionGroup";
import { OperationError } from "../ui/OperationError";
import { ExpandableSections } from "../ui/ExpandableSections";
import { ContentSection } from "../ui/ContentSection";
import { Field, Input } from "../ui/Field";
import { NumberField } from "../ui/NumberField";
import { CheckboxField } from "../ui/Checkbox";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { Fieldset } from "../ui/Fieldset";
import { space } from "../ui/tokens.stylex";
import { AutomationControls } from "../automation/editor/Controls";

function DevicePanel({
  selected,
  title,
  hint,
  children,
}: {
  selected: boolean;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div
      hidden={!selected}
      {...stylex.props(layout.content, !selected && styles.hidden)}
    >
      <header {...stylex.props(layout.row, layout.detailHeader)}>
        <h2 {...stylex.props(layout.title)}>{title}</h2>
        <Text size="small" tone="muted">
          {hint}
        </Text>
      </header>
      {children}
    </div>
  );
}

function useDevicePort(value: number | undefined, min: number) {
  const [entry, setEntry] = useState<string | null>(null);
  const text = entry ?? String(value ?? "");
  const port = Number(text);
  const valid =
    value === undefined ||
    (/^\d+$/.test(text) &&
      Number.isInteger(port) &&
      port >= min &&
      port <= 65535);
  return {
    port,
    valid,
    changed: value !== undefined && port !== value,
    reset: () => setEntry(null),
    field: value !== undefined && (
      <Field
        size="reading"
        layout="row"
        xstyle={styles.property}
        label="Port"
        error={valid ? undefined : `Enter a whole number from ${min} to 65535.`}
      >
        <Input
          inputMode="numeric"
          value={text}
          onChange={(event) => setEntry(event.target.value)}
        />
      </Field>
    ),
  };
}
function Configuration<C extends { enabled: boolean }>({
  value,
  disabled,
  save,
}: {
  value: { configuration: C; revision: number };
  disabled: boolean;
  save: (
    configuration: C,
    revision: number,
  ) => Promise<{ configuration: C; revision: number }>;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const config = draft.configuration;
  const port = useDevicePort(
    "port" in config && typeof config.port === "number"
      ? config.port
      : undefined,
    1024,
  );
  const dirty =
    port.changed ||
    JSON.stringify(config) !== JSON.stringify(value.configuration);
  const change = (configuration: C) => {
    setDraft({ ...draft, configuration });
    setSaved(false);
  };
  return (
    <div {...stylex.props(styles.stack)}>
      <CheckboxField
        label="Enabled"
        checked={config.enabled}
        onCheckedChange={(enabled) => change({ ...config, enabled })}
      />
      {port.field}
      {"meters" in config && typeof config.meters === "boolean" && (
        <CheckboxField
          label="Level meter events"
          checked={config.meters}
          onCheckedChange={(meters) => change({ ...config, meters })}
        />
      )}
      {"focusedApp" in config && typeof config.focusedApp === "boolean" && (
        <CheckboxField
          label="Focused application events"
          checked={config.focusedApp}
          onCheckedChange={(focusedApp) => change({ ...config, focusedApp })}
        />
      )}
      {"mcp" in config && typeof config.mcp === "boolean" && (
        <ContentSection title="Advanced">
          <CheckboxField
            label="Stream Deck MCP"
            checked={config.mcp}
            onCheckedChange={(mcp) => change({ ...config, mcp })}
          />
        </ContentSection>
      )}
      {value.revision !== draft.revision && (
        <Button
          xstyle={styles.action}
          disabled={disabled}
          onClick={() => {
            setDraft(value);
            port.reset();
            setError("");
          }}
        >
          Load updated settings
        </Button>
      )}
      {error && (
        <Text role="alert" tone="danger" size="small">
          {error}
        </Text>
      )}
      <ActionGroup>
        <Button
          variant="primary"
          size="small"
          disabled={disabled || !dirty || !port.valid}
          onClick={async () => {
            setError("");
            try {
              setDraft(
                await save(
                  "port" in config ? { ...config, port: port.port } : config,
                  draft.revision,
                ),
              );
              port.reset();
              setSaved(true);
            } catch (cause) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not save settings",
              );
            }
          }}
        >
          Save settings
        </Button>
        <Text as="output" size="small" tone="muted">
          {dirty ? "Unsaved changes" : saved ? "Saved" : ""}
        </Text>
      </ActionGroup>
    </div>
  );
}
function Light({
  value,
  disabled,
  save,
  remove,
}: {
  value: { device: ControlCenterDevice; revision: number };
  disabled: boolean;
  save: (
    device: ControlCenterDevice,
    revision: number,
  ) => Promise<{ device: ControlCenterDevice; revision: number }>;
  remove: (id: string, revision: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const device = draft.device;
  const port = useDevicePort(device.port, 1);
  const change = (patch: Partial<ControlCenterDevice>) =>
    setDraft({ ...draft, device: { ...device, ...patch } });
  return (
    <div {...stylex.props(styles.stack)}>
      <Field label="Name" layout="row" size="reading" xstyle={styles.property}>
        <Input
          value={device.name}
          onChange={(event) => change({ name: event.target.value })}
        />
      </Field>
      <Field label="Host" layout="row" size="reading" xstyle={styles.property}>
        <Input
          value={device.host}
          onChange={(event) => change({ host: event.target.value })}
        />
      </Field>
      {port.field}
      <NumberField
        size="reading"
        label="Poll interval"
        unit="ms"
        min={1000}
        max={60000}
        step={1000}
        value={device.pollIntervalMs}
        change={(pollIntervalMs) => change({ pollIntervalMs })}
      />
      <CheckboxField
        label="Enabled"
        checked={device.enabled}
        onCheckedChange={(enabled) => change({ enabled })}
      />
      {value.revision !== draft.revision && (
        <Button
          xstyle={styles.action}
          disabled={disabled}
          onClick={() => {
            setDraft(value);
            port.reset();
            setError("");
          }}
        >
          Load updated settings
        </Button>
      )}
      {error && (
        <Text role="alert" tone="danger" size="small">
          {error}
        </Text>
      )}
      <ActionGroup>
        <Button
          size="small"
          disabled={disabled || !port.valid}
          onClick={async () => {
            setError("");
            try {
              setDraft(
                await save({ ...device, port: port.port }, draft.revision),
              );
              port.reset();
            } catch (cause) {
              setError(
                cause instanceof Error ? cause.message : "Could not save light",
              );
            }
          }}
        >
          Save light
        </Button>
        <Button
          size="small"
          disabled={disabled}
          onClick={async () => {
            setError("");
            try {
              await remove(device.id, draft.revision);
            } catch (cause) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not remove light",
              );
            }
          }}
        >
          Remove light
        </Button>
      </ActionGroup>
    </div>
  );
}
const emptyActions: [] = [];
export function ElgatoIntegrations({
  client,
  active,
  disabled,
  panel,
}: {
  panel: ElgatoPanel;
  client: Stream3Client;
  active: boolean;
  disabled: boolean;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const [selectedLight, setSelectedLight] = useState<string | null>(null);
  const [newLight, setNewLight] = useState<ControlCenterDevice | null>(null);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void client
      .request("/api/integrations/elgato", {}, { signal: controller.signal })
      .then(
        (value) => {
          if (!controller.signal.aborted) {
            setSettings(value);
            setError("");
          }
        },
        (cause) => {
          if (!controller.signal.aborted)
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load Elgato settings",
            );
        },
      );
    return () => controller.abort();
  }, [client, active, revision]);
  async function save(input: ElgatoSetup) {
    if (saving.current) throw Error("Wait for settings to finish saving.");
    saving.current = true;
    setPending(true);
    try {
      const value = await client.request(
        "/api/integrations/elgato/configure",
        input,
      );
      setSettings(value);
      return value;
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  const blocked = disabled || pending;
  const hint = (value: Settings["camera"]) =>
    !value.revision
      ? "Not configured"
      : !value.configuration.enabled
        ? "Disabled"
        : value.connected
          ? "Connected"
          : "Offline";
  return (
    <div {...stylex.props(layout.content)}>
      {error && <OperationError message={error} />}
      {!settings && !error && (
        <Text size="small" tone="muted">
          Loading Elgato settings…
        </Text>
      )}
      {settings && (
        <Fieldset disabled={blocked}>
          <DevicePanel
            selected={panel === "studio"}
            title="Elgato Studio"
            hint={hint(settings.studio)}
          >
            <Configuration
              value={settings.studio}
              disabled={blocked}
              save={async (configuration, expectedRevision) =>
                (
                  await save({
                    type: "studio-configure",
                    configuration,
                    expectedRevision,
                  })
                ).studio
              }
            />
            {settings.studio.error && (
              <Text tone="warning" size="small">
                {settings.studio.error}
              </Text>
            )}
          </DevicePanel>
          <DevicePanel
            selected={panel === "camera"}
            title="Elgato Camera Hub"
            hint={hint(settings.camera)}
          >
            <Configuration
              value={settings.camera}
              disabled={blocked}
              save={async (configuration, expectedRevision) =>
                (
                  await save({
                    type: "camera-hub-configure",
                    configuration,
                    expectedRevision,
                  })
                ).camera
              }
            />
            {settings.camera.error && (
              <Text tone="warning" size="small">
                {settings.camera.error}
              </Text>
            )}
          </DevicePanel>
          <DevicePanel
            selected={panel === "wave"}
            title="Wave Link"
            hint={hint(settings.wave)}
          >
            <Configuration
              value={settings.wave}
              disabled={blocked}
              save={async (configuration, expectedRevision) =>
                (
                  await save({
                    type: "wave-link-configure",
                    configuration,
                    expectedRevision,
                  })
                ).wave
              }
            />
            {settings.wave.error && (
              <Text tone="warning" size="small">
                {settings.wave.error}
              </Text>
            )}
          </DevicePanel>
          <DevicePanel
            selected={panel === "wave3"}
            title="Wave Link 3"
            hint={hint(settings.wave3)}
          >
            <Configuration
              value={settings.wave3}
              disabled={blocked}
              save={async (configuration, expectedRevision) =>
                (
                  await save({
                    type: "wave-link-3-configure",
                    configuration,
                    expectedRevision,
                  })
                ).wave3
              }
            />
            {settings.wave3.error && (
              <Text tone="warning" size="small">
                {settings.wave3.error}
              </Text>
            )}
          </DevicePanel>
          <DevicePanel
            selected={panel === "lights"}
            title="Control Center"
            hint={`${settings.lights.length} lights`}
          >
            <ExpandableSections
              emptyLabel="No lights added."
              selectedId={selectedLight}
              onSelect={setSelectedLight}
              items={[
                ...settings.lights,
                ...(newLight
                  ? [
                      {
                        device: newLight,
                        revision: 0,
                        connected: false,
                        error: "",
                      },
                    ]
                  : []),
              ].map((light) => ({
                id: light.device.id,
                title: light.device.name,
                hint: light.revision
                  ? light.connected
                    ? "Connected"
                    : "Offline"
                  : "Unsaved",
                content: (
                  <>
                    <Light
                      value={light}
                      disabled={blocked}
                      save={async (device, expectedRevision) => {
                        const result = await save({
                          type: "control-center-configure",
                          device,
                          expectedRevision,
                        });
                        setNewLight((current) =>
                          current?.id === device.id ? null : current,
                        );
                        return result.lights.find(
                          (item) => item.device.id === device.id,
                        )!;
                      }}
                      remove={async (deviceId, expectedRevision) => {
                        if (!expectedRevision) {
                          setNewLight(null);
                          setSelectedLight(null);
                          return;
                        }
                        await save({
                          type: "control-center-remove",
                          deviceId,
                          expectedRevision,
                        });
                        setSelectedLight(null);
                      }}
                    />
                    {light.error && (
                      <Text tone="warning" size="small">
                        {light.error}
                      </Text>
                    )}
                  </>
                ),
              }))}
            />
            <Button
              xstyle={styles.action}
              size="small"
              disabled={blocked || Boolean(newLight)}
              onClick={() => {
                if (settings.lights.length >= 32) {
                  setError(
                    "Control Center supports up to 32 lights. Remove a light before adding another.",
                  );
                  return;
                }
                const id = crypto.randomUUID();
                setSelectedLight(id);
                setNewLight({
                  id,
                  name: "New light",
                  host: "",
                  port: 9123,
                  enabled: true,
                  pollIntervalMs: 5000,
                });
              }}
            >
              Add light
            </Button>
          </DevicePanel>
          <DevicePanel
            selected={panel === "deck"}
            title="Stream Deck"
            hint={
              settings.deck.configuration.enabled ||
              settings.deck.configuration.mcp
                ? "Configured"
                : "Not configured"
            }
          >
            <Configuration
              value={settings.deck}
              disabled={blocked}
              save={async (configuration, expectedRevision) =>
                (
                  await save({
                    type: "stream-deck-configure",
                    configuration,
                    expectedRevision,
                  })
                ).deck
              }
            />
            {settings.deck.configuration.enabled && (
              <AutomationControls
                client={client}
                actions={emptyActions}
                active={active && panel === "deck"}
                disabled={blocked}
                embedded
                streamDeck
              />
            )}
          </DevicePanel>
        </Fieldset>
      )}
      <Button
        xstyle={styles.action}
        variant="secondary"
        size="small"
        disabled={blocked}
        onClick={() => setRevision((value) => value + 1)}
      >
        Reload settings
      </Button>
    </div>
  );
}
const styles = stylex.create({
  property: { gridTemplateColumns: "152px minmax(0, 1fr)" },
  hidden: { display: "none" },
  action: { alignSelf: "flex-start", justifySelf: "start" },
  stack: { display: "flex", flexDirection: "column", gap: space.lg },
});
