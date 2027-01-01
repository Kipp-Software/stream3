import { useEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import * as Schema from "effect/Schema";
import { RefreshCw } from "lucide-react";
import { ApiError, type Stream3Client } from "@stream3/client";
import {
  maxObsConnections,
  ObsConnectionAddressSchema,
  type ApiOutput,
} from "@stream3/contracts";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { CheckboxField } from "../ui/Checkbox";
import { ContentSection } from "../ui/ContentSection";
import { ConfirmDialog } from "../ui/Dialog";
import { Field, Input, PasswordInput } from "../ui/Field";
import { OperationError } from "../ui/OperationError";
import { SaveStatus } from "../ui/SaveStatus";
import { Section } from "../ui/Section";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";

type List = ApiOutput<"/api/obs/connections">;
type Connection = List["connections"][number];
const validAddress = Schema.is(ObsConnectionAddressSchema);
const defaultAddress = "ws://127.0.0.1:4455";

// Proxies can echo a failed request body. Display only known-safe failures
// here. The per-connection status is sanitized by the Live owner.
function failure(cause: unknown) {
  if (
    cause instanceof ApiError &&
    [
      "Check the OBS Studio connection details.",
      "The live status source changed. Refresh and choose again.",
      "Choose a unique name for this OBS connection.",
      "This OBS address already has a connection. Use that connection instead.",
      "Could not read the saved OBS password. Unlock the system credential store and reconnect.",
      "Could not save the OBS password. Unlock the system credential store and retry.",
      "OBS connected, but the password could not be saved. Unlock the system credential store and reconnect.",
      "OBS connection settings could not be saved. Check the Live storage and retry.",
      "This OBS connection no longer exists. Choose an available connection.",
    ].includes(cause.message)
  )
    return cause.message;
  return "Could not confirm this change. Check the system credential store and refresh the connection list before retrying.";
}

export function ObsConnections({
  client,
  active,
  disabled,
}: {
  client: Stream3Client;
  active: boolean;
  disabled: boolean;
}) {
  const [revision, setRevision] = useState(0);
  const query = useMemo(
    () => ({ client, active, revision }),
    [client, active, revision],
  );
  const [list, setList] = useState<{
    query: typeof query;
    value: List;
  }>();
  const [readError, setReadError] = useState<typeof query>();
  const [operation, setOperation] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [remove, setRemove] = useState<Connection>();
  const [name, setName] = useState("");
  const [address, setAddress] = useState(defaultAddress);
  const [password, setPassword] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const finalFocus = useRef<HTMLElement | null>(null);
  const settings = list?.query.client === client ? list.value : undefined;
  const rows = settings?.connections ?? [];
  const showSource = settings?.showSource;
  const selected = rows.find((row) => row.id === showSource);
  const stale = list?.query !== query;
  const loading = active && stale && readError !== query;
  const busy = disabled || !active || stale || !!operation;
  const full = rows.length >= maxObsConnections;
  const refresh = () => {
    setError("");
    setRevision((value) => value + 1);
  };
  if (!active && remove) setRemove(undefined);

  useEffect(() => {
    if (!loading || operation) return;
    const controller = new AbortController();
    void query.client
      .request("/api/obs/connections", {}, { signal: controller.signal })
      .then(
        (value) => {
          if (!controller.signal.aborted) setList({ query, value });
        },
        () => {
          if (!controller.signal.aborted) setReadError(query);
        },
      );
    return () => controller.abort();
  }, [query, loading, operation]);

  async function change(key: string, action: () => Promise<List>) {
    if (busy) return false;
    setError("");
    setOperation(key);
    try {
      const value = await action();
      const { connections } = value;
      setList({ query, value });
      if (key === "add") {
        const added = connections.find(
          (row) => !rows.some((item) => item.id === row.id),
        );
        setExpanded(added?.id ?? null);
        setName("");
        setPassword("");
        setAddress(defaultAddress);
      } else if (key === "remove" && remove) {
        const index = rows.findIndex((row) => row.id === remove.id);
        const next = connections[index] ?? connections[index - 1];
        finalFocus.current =
          (next && triggers.current.get(next.id)) ?? nameInput.current;
        setRemove(undefined);
        setExpanded(null);
      }
      return true;
    } catch (cause) {
      // Reconnecting can drop a previous session even if authentication fails.
      // Reconcile status without retrying a write or replacing the password draft.
      if (key !== "add" && key !== "remove") setRevision((value) => value + 1);
      setError(failure(cause));
      return false;
    } finally {
      setOperation(null);
    }
  }

  return (
    <ContentSection
      title="OBS Studio"
      actions={
        <Button
          size="small"
          aria-label="Refresh OBS Studio connections"
          variant="secondary"
          loading={loading}
          disabled={disabled || !active || !!operation}
          onClick={refresh}
        >
          <RefreshCw size={13} aria-hidden="true" /> Refresh
        </Button>
      }
    >
      <Text tone="muted">
        Choose an OBS Studio connection on each automation trigger or step. Go
        Live always uses stream3’s built-in engine.
      </Text>
      {readError === query && (
        <OperationError
          message="Could not load OBS Studio connections."
          retry={refresh}
          disabled={!active || disabled}
        />
      )}
      {error && !remove && <OperationError message={error} />}
      {(rows.length > 0 || showSource) && (
        <Field
          label="Live status source"
          description="Sets when live-only timers run and when first messages and per-show values reset."
          error={
            showSource && !selected?.connected
              ? "Live status is unavailable. Reconnect or choose another source."
              : undefined
          }
        >
          <Select
            aria-label="Live status source"
            disabled={busy}
            value={showSource ?? "native"}
            options={[
              { value: "native", label: "stream3 (built-in)" },
              ...rows.map((row) => ({
                value: row.id,
                label: `OBS Studio · ${row.name}`,
              })),
              ...(showSource && !selected
                ? [
                    {
                      value: showSource,
                      label: "Removed OBS connection",
                      disabled: true,
                    },
                  ]
                : []),
            ]}
            onValueChange={(value) =>
              void change("show", () =>
                client.request("/api/obs/connections/show", {
                  id: value === "native" ? null : value,
                  expected: showSource ?? null,
                }),
              )
            }
          />
        </Field>
      )}
      {rows.map((row) => (
        <Section
          variant="item"
          key={row.id}
          title={<Text xstyle={styles.wrap}>{row.name}</Text>}
          hint={row.connected ? "Connected" : "Offline"}
          expanded={expanded === row.id}
          onExpandedChange={(open) => setExpanded(open ? row.id : null)}
          triggerRef={(element) => {
            if (element) triggers.current.set(row.id, element);
            else triggers.current.delete(row.id);
          }}
        >
          <ConnectionControls
            connection={row}
            busy={busy}
            saving={operation === row.id}
            reconnect={(replacement) =>
              change(row.id, () =>
                client.request("/api/obs/connections/connect", {
                  id: row.id,
                  ...(replacement !== undefined
                    ? { password: replacement }
                    : {}),
                }),
              )
            }
            onRemove={(button) => {
              setError("");
              setRemove(row);
              finalFocus.current = button;
            }}
          />
        </Section>
      ))}
      {full ? (
        <Text size="small" tone="muted">
          You have {maxObsConnections} connections. Remove one to add another.
        </Text>
      ) : (
        <ContentSection title="Add connection">
          <Text size="small" tone="muted">
            In OBS Studio, open Tools → WebSocket Server Settings. Enable the
            server and authentication. For another computer, replace 127.0.0.1
            with its address.
          </Text>
          <Field label="Connection name">
            <Input
              ref={nameInput}
              value={name}
              maxLength={100}
              disabled={busy}
              placeholder="Studio computer"
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field
            label="WebSocket address"
            error={
              address.trim() && !validAddress(address.trim())
                ? "Use ws:// or wss:// without credentials, a query or a fragment."
                : undefined
            }
          >
            <Input
              value={address}
              maxLength={2000}
              disabled={busy}
              spellCheck={false}
              onChange={(event) => setAddress(event.target.value)}
            />
          </Field>
          <Field label="Server password">
            <PasswordInput
              secretLabel="OBS Studio server password"
              value={password}
              disabled={busy}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <ActionGroup>
            <Button
              variant="primary"
              disabled={busy || !name.trim() || !validAddress(address.trim())}
              loading={operation === "add"}
              onClick={() =>
                void change("add", () =>
                  client.request("/api/obs/connections/add", {
                    name: name.trim(),
                    address: address.trim(),
                    password,
                  }),
                )
              }
            >
              Save and connect
            </Button>
            {!!(name || password || address !== defaultAddress) && (
              <SaveStatus state={operation === "add" ? "saving" : "unsaved"} />
            )}
          </ActionGroup>
        </ContentSection>
      )}
      {remove && (
        <ConfirmDialog
          title={`Remove ${remove.name}?`}
          description={`This removes the connection to ${remove.address} and its saved password. Automations that use it will need a new target.${remove.id === showSource ? " Live status will be unavailable until you choose another source." : ""} Running outputs in OBS Studio continue.`}
          confirmLabel="Remove connection"
          disabled={busy || !rows.some((row) => row.id === remove.id)}
          busy={operation === "remove"}
          error={error}
          finalFocus={finalFocus}
          onClose={() => {
            setRemove(undefined);
            setError("");
          }}
          onConfirm={() =>
            void change("remove", () =>
              client.request("/api/obs/connections/remove", { id: remove.id }),
            )
          }
        />
      )}
    </ContentSection>
  );
}

function ConnectionControls({
  connection,
  busy,
  saving,
  reconnect,
  onRemove,
}: {
  connection: Connection;
  busy: boolean;
  saving: boolean;
  reconnect: (replacement?: string) => Promise<boolean>;
  onRemove: (button: HTMLButtonElement) => void;
}) {
  const [replace, setReplace] = useState(false);
  const [password, setPassword] = useState("");
  return (
    <ContentSection>
      <Text size="small" tone="muted" xstyle={styles.wrap}>
        {connection.address}
      </Text>
      {connection.error && (
        <Text size="small" tone="danger" role="alert">
          {connection.error}
        </Text>
      )}
      <CheckboxField
        label="Replace saved password"
        checked={replace}
        disabled={busy}
        onCheckedChange={setReplace}
      />
      {replace && (
        <Field
          label="New password"
          description="Leave blank to remove the saved password if authentication is disabled."
        >
          <PasswordInput
            secretLabel={`new password for ${connection.name}`}
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
      )}
      <ActionGroup>
        <Button
          disabled={busy}
          loading={saving}
          onClick={async () => {
            if (await reconnect(replace ? password : undefined)) {
              setReplace(false);
              setPassword("");
            }
          }}
        >
          {replace ? "Save and reconnect" : "Reconnect"}
        </Button>
        <Button
          variant="secondary"
          aria-label={`Remove ${connection.name}`}
          disabled={busy}
          onClick={(event) => onRemove(event.currentTarget)}
        >
          Remove
        </Button>
      </ActionGroup>
    </ContentSection>
  );
}
const styles = stylex.create({ wrap: { overflowWrap: "anywhere" } });
