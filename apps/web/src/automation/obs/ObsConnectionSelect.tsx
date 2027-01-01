import { useEffect, useMemo, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput, AutomationDefinition } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { OperationError } from "../../ui/OperationError";
import { useAutomationObsConnections } from "../AutomationCatalogContext";

type Trigger = AutomationDefinition["triggers"][number];
type Catalog = ApiOutput<"/api/automations/catalog">;

export { automationObsTriggerTarget as triggerConnection } from "@stream3/contracts";

export function withTriggerConnection(trigger: Trigger, id?: string): Trigger {
  if (trigger.type === "obs") {
    const next = { ...trigger };
    if (id) next.connectionId = id;
    else delete next.connectionId;
    return next;
  }
  if (trigger.type === "event" && trigger.source === "obs") {
    const next = { ...trigger };
    if (id) next.obsConnectionId = id;
    else delete next.obsConnectionId;
    return next;
  }
  return trigger;
}

function settingLabel(id: string) {
  return `App setting · ${id}`;
}

export function useObsTargetSummary() {
  const { connections } = useAutomationObsConnections();
  return (id: string | undefined, summary: string) => {
    if (!id) return summary;
    if (id.startsWith("$")) return `${settingLabel(id)} / ${summary}`;
    const target = connections.find((item) => item.id === id);
    return `OBS · ${target?.name ?? id} / ${summary}`;
  };
}

export function ObsConnectionSelect({
  value,
  disabled,
  onChange,
}: {
  value?: string;
  disabled?: boolean;
  onChange: (id?: string) => void;
}) {
  const { connections, connectionError, loading, retry } =
    useAutomationObsConnections();
  const selected = connections.find((item) => item.id === value);
  const setting = value?.startsWith("$");
  const missing = value && !selected;
  return (
    <>
      <Field label="Production target">
        <Select
          aria-label="Production target"
          disabled={disabled}
          title={selected?.name ?? value}
          value={value ?? "native"}
          options={[
            { value: "native", label: "stream3 (built-in)" },
            ...connections.map((item) => ({
              value: item.id,
              label: `OBS · ${item.name}${item.connected ? "" : " (offline)"}`,
            })),
            ...(missing
              ? [
                  {
                    value,
                    label: setting
                      ? settingLabel(value)
                      : `${value} (${loading ? "loading" : "unavailable"})`,
                    disabled: true,
                  },
                ]
              : []),
          ]}
          onValueChange={(id) => onChange(id === "native" ? undefined : id)}
        />
      </Field>
      {connectionError && (
        <OperationError
          message="Could not refresh OBS Studio targets. Your selection is kept."
          retry={retry}
          disabled={disabled || loading}
        />
      )}
      {missing && !setting && !loading && !connectionError && (
        <Text as="output" tone="warning" size="small">
          This OBS Studio connection is unavailable. Choose another target
          before deploying.
        </Text>
      )}
      {selected && !selected.connected && (
        <Text as="output" tone="warning" size="small">
          Reconnect {selected.name} in Connections → OBS Studio. You can keep
          editing while offline.
        </Text>
      )}
    </>
  );
}

// Bind in-flight reads to the complete target and resource identity. In
// particular a named target must never display the built-in scene catalog.
export function useObsResources({
  client,
  active,
  catalog,
  connectionId,
  scene,
  source,
}: {
  client?: Stream3Client;
  active: boolean;
  catalog: Catalog | null;
  connectionId?: string;
  scene?: string;
  source?: string;
}) {
  const { revision } = useAutomationObsConnections();
  // The catalog only accepts concrete IDs. App settings resolve at preview and deployment.
  const query = useMemo(
    () =>
      active &&
      client &&
      !connectionId?.startsWith("$") &&
      (connectionId || scene || source)
        ? { client, connectionId, scene, source, revision }
        : null,
    [client, active, connectionId, scene, source, revision],
  );
  const [result, setResult] = useState<{
    query: NonNullable<typeof query>;
    detail: Catalog | null;
    error?: string;
  }>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    void query.client
      .request(
        "/api/automations/catalog",
        {
          ...(query.connectionId ? { connectionId: query.connectionId } : {}),
          ...(query.scene ? { scene: query.scene } : {}),
          ...(query.source ? { source: query.source } : {}),
        },
        { signal: controller.signal },
      )
      .then(
        (detail) => {
          if (!controller.signal.aborted) setResult({ query, detail });
        },
        () => {
          if (!controller.signal.aborted)
            setResult({
              query,
              detail: null,
              error: "Production resources unavailable.",
            });
        },
      );
    return () => controller.abort();
  }, [query]);
  const current = result?.query === query ? result : undefined;
  const detail = current?.detail ?? null;
  return {
    detail,
    catalog: connectionId ? detail : catalog,
    loading: !!query && !current,
    resourceError: current?.error ?? detail?.obs.error,
  };
}

export function ObsResourceStatus({
  connectionId,
  connected,
  loading,
  error,
}: {
  connectionId?: string;
  connected?: boolean;
  loading: boolean;
  error?: string | null;
}) {
  const { connections, retry } = useAutomationObsConnections();
  if (
    connectionId &&
    !connections.some((item) => item.id === connectionId && item.connected)
  )
    return null;
  if (loading)
    return (
      <Text as="output" size="small" tone="muted">
        Loading production resources…
      </Text>
    );
  if ((error && (connected || connectionId)) || (connectionId && !connected))
    return (
      <OperationError
        message={error || "OBS Studio is offline."}
        retry={retry}
      />
    );
  return connected ? null : (
    <Text as="output" size="small" tone="muted">
      Open Live to start the production engine. You can keep editing while
      offline.
    </Text>
  );
}
