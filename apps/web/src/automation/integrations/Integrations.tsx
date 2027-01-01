import { OperationError } from "../../ui/OperationError";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  maxDiscordConnections,
  studioAppIds,
  studioApps,
  isStudioApp,
  needsAccessKey,
  mockIntegrationDefaults,
  type IntegrationConnection,
  type IntegrationProvider,
} from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/Dialog";
import { ActionGroup } from "../../ui/ActionGroup";
import { Field, Input, PasswordInput } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { ContentSection } from "../../ui/ContentSection";
import { Inspector } from "../../ui/Inspector";
import { space } from "../../ui/tokens.stylex";

const setup = {
  vtube:
    "In VTube Studio, enable the plugin API on port 8001. Approve stream3 in the app. Your approval is saved in the system keychain.",
  meld: "Open Meld Studio on this computer. The local WebChannel uses port 13376.",
  voicemod:
    "Open Voicemod on this computer and enter your Control API client key. The local server uses port 59129.",
  speakerbot:
    "In Speaker.bot, enable the WebSocket server on this computer with port 7680 and endpoint /.",
};
const providers = {
  ...studioApps,
  streamelements: "StreamElements",
  streamlabs: "Streamlabs",
  "streamlabs-desktop": "Streamlabs Desktop",
  joysticktv: "JoystickTV",
  discord: "Discord",
} as const;
type ConnectionAction = "save" | "connect" | "disconnect" | "restart";
function Connection({
  client,
  provider,
  connection,
  saved,
  id = connection?.id ?? provider,
  removed,
  afterRemoval,
  nameRef,
  active = true,
  cancel,
}: {
  client: Stream3Client;
  provider: IntegrationProvider;
  connection?: IntegrationConnection;
  saved: (value: IntegrationConnection) => void;
  id?: string;
  removed?: (id: string) => void;
  afterRemoval?: () => HTMLElement | null;
  nameRef?: Ref<HTMLInputElement>;
  active?: boolean;
  cancel?: () => void;
}) {
  const [name, setName] = useState(
    connection?.name ??
      (provider === "discord" && window.stream3?.mockLab
        ? mockIntegrationDefaults.discordName
        : id === "discord"
          ? "Discord"
          : ""),
  );
  const [accountId, setAccountId] = useState(
    connection?.accountId ??
      (provider === "streamelements" && window.stream3?.mockLab
        ? mockIntegrationDefaults.streamElementsRoom
        : ""),
  );
  const [token, setToken] = useState("");
  const [joystickClientId, setJoystickClientId] = useState("");
  const [baseline, setBaseline] = useState(connection);
  const revision = baseline?.revision ?? 0;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<
    ConnectionAction | "remove" | "fields" | "definitions" | null
  >(null);
  const busy = pending !== null;
  const [review, setReview] = useState<{
    client: Stream3Client;
    name: string;
    revision: number;
    trigger: HTMLButtonElement;
  } | null>(null);
  const reload = useRef<HTMLButtonElement>(null);
  const cancelled = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  // Base UI resolves finalFocus during cleanup, while even a removed
  // webhook's controls can still be connected to the document.
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const firstInput = useRef<HTMLInputElement>(null);
  const disconnected = useRef(false);
  useImperativeHandle(nameRef, () => firstInput.current!, []);
  useLayoutEffect(() => {
    if (busy || !disconnected.current) return;
    disconnected.current = false;
    if (active && document.activeElement === document.body)
      firstInput.current?.focus();
  }, [active, busy, baseline]);
  const stale =
    connection &&
    (connection.revision !== revision ||
      (provider === "discord" && connection.name !== baseline?.name));
  const clean =
    connection &&
    !token &&
    !joystickClientId &&
    accountId === connection.accountId &&
    (provider !== "discord" || name.trim() === connection.name);
  const enabledAfterSave =
    provider === "discord" && connection ? connection.enabled : true;
  const canRestart =
    provider !== "discord" &&
    connection?.enabled &&
    (connection.hasToken || !needsAccessKey(provider));
  if (
    review &&
    (!active || review.client !== client || !connection || (!busy && stale))
  ) {
    setReview(null);
    if (stale && !error)
      setError(
        "The webhook changed. Load updated settings before removing it.",
      );
  }
  async function save(action: ConnectionAction) {
    const enabled =
      action === "save" ? enabledAfterSave : action !== "disconnect";
    if (!active || busy || stale) return;
    const applyDraft = action === "save";
    const settings = applyDraft ? { accountId } : baseline;
    if (!settings) return;
    if (action === "connect" && !clean) return;
    if (
      action === "restart"
        ? !canRestart || !clean
        : clean && enabled === connection?.enabled
    )
      return;
    setNotice("");
    setPending(action);
    setError("");
    try {
      // Only the explicit save may replace stored settings or a credential.
      const result = await client.request("/api/integrations/configure", {
        id,
        provider,
        accountId: settings.accountId,
        enabled,
        expectedRevision: revision,
        ...(applyDraft && provider === "discord" ? { name } : {}),
        ...(applyDraft && token ? { token } : {}),
        ...(applyDraft && provider === "joysticktv" && joystickClientId
          ? { joystickClientId }
          : {}),
      });
      saved(result);
      setBaseline(result);
      if (applyDraft) {
        setName(result.name);
        setAccountId(result.accountId);
        setToken("");
        setJoystickClientId("");
      }
      disconnected.current = action === "disconnect";
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not save integration.",
      );
    } finally {
      setPending(null);
    }
  }
  async function restore(fields: boolean) {
    if (!connection) return;
    setPending(fields ? "fields" : "definitions");
    setError("");
    setNotice("");
    try {
      const result = await client.request("/api/integrations/configure", {
        id,
        provider,
        accountId: connection.accountId,
        enabled: connection.enabled,
        expectedRevision: revision,
        ...(fields
          ? { restoreMissingEventFields: true }
          : { restoreMissingEventDefinitions: true }),
      });
      saved(result);
      setNotice(
        fields ? "Missing event fields added." : "Missing event types added.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update event fields.",
      );
    } finally {
      setPending(null);
    }
  }
  async function remove() {
    if (
      !active ||
      busy ||
      !review ||
      review.client !== client ||
      !connection ||
      !removed ||
      connection.id !== id ||
      connection.name !== review.name ||
      connection.revision !== review.revision
    )
      return;
    setPending("remove");
    setError("");
    try {
      await client.request("/api/integrations/remove", {
        id,
        expectedRevision: review.revision,
      });
      removed(id);
      setReview(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove webhook.",
      );
    } finally {
      setPending(null);
    }
  }
  const title =
    provider === "discord"
      ? (connection?.name ?? "New Discord webhook")
      : providers[provider];
  const credential =
    provider === "voicemod"
      ? "Control API client key"
      : provider === "discord"
        ? "Webhook URL"
        : provider === "streamlabs-desktop"
          ? "Remote control token"
          : provider === "joysticktv"
            ? joystickClientId
              ? "Bot refresh token"
              : "Bot access token"
            : provider === "streamlabs"
              ? "Socket token"
              : "JWT token";
  return (
    <ContentSection title={title} hint={connection?.status ?? "Not configured"}>
      <div {...stylex.props(styles.stack)}>
        <Inspector title="Connection details">
          <Text size="small">
            {isStudioApp(provider)
              ? setup[provider]
              : provider === "discord"
                ? "Send automation messages to a saved Discord webhook. Credentials stay in your system keychain."
                : provider === "streamlabs-desktop"
                  ? "In Streamlabs Desktop, open Settings → Remote Control and show the connection details. Use the token from this computer on port 59650."
                  : provider === "joysticktv"
                    ? "Use a bot with identity:read. For automatic renewal, enter the public client ID and a fresh refresh token. Live rotates the token in your keychain. Leave the client ID blank to use an access token until it expires."
                    : provider === "streamlabs"
                      ? "Receive tips and Charity donations. For Charity, link your Charity account in Streamlabs, select its campaign or team, and choose which team donations to receive."
                      : "Receive tips directly. Existing Twitch, YouTube and Kick events continue through Connections."}
          </Text>
        </Inspector>
        {provider === "discord" && (
          <Field size="reading" label="Name">
            <Input
              ref={firstInput}
              aria-label="Webhook name"
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
        )}
        {(provider === "streamelements" || provider === "joysticktv") && (
          <Field
            size="reading"
            label={
              provider === "joysticktv" ? "JoystickTV channel ID" : "Channel ID"
            }
            layout="row"
          >
            <Input
              ref={firstInput}
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              disabled={busy}
            />
          </Field>
        )}
        {provider === "joysticktv" && (
          <>
            {connection?.automaticRenewal && (
              <Text size="small" tone="muted">
                Automatic renewal configured
              </Text>
            )}
            <Field size="reading" label="Public client ID" layout="row">
              <Input
                value={joystickClientId}
                onChange={(event) =>
                  setJoystickClientId(event.target.value.trim())
                }
                disabled={busy || !!token}
              />
            </Field>
          </>
        )}
        {needsAccessKey(provider) && (
          <Field size="reading" label={credential}>
            <PasswordInput
              ref={
                provider === "voicemod" ||
                provider === "streamlabs" ||
                provider === "streamlabs-desktop"
                  ? firstInput
                  : undefined
              }
              secretLabel={`${credential} for ${title}`}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              disabled={busy}
            />
          </Field>
        )}
        {connection && (
          <Button
            ref={reload}
            xstyle={!stale && styles.hidden}
            disabled={busy || !stale}
            onClick={() => {
              setName(connection.name);
              setAccountId(connection.accountId);
              setBaseline(connection);
              setError("");
              firstInput.current?.focus();
            }}
          >
            Load updated settings
          </Button>
        )}
        {error && !review && (
          <Text role="alert" size="small" tone="danger">
            {error}
          </Text>
        )}
        {notice && (
          <Text as="output" size="small" tone="muted">
            {notice}
          </Text>
        )}
        {connection?.error && (
          <Text size="small" tone="danger">
            {connection.error}
          </Text>
        )}
        <ActionGroup compact>
          {(needsAccessKey(provider) || !connection?.enabled) && (
            <Button
              loading={pending === "save"}
              disabled={
                busy ||
                stale ||
                (!!joystickClientId && !token) ||
                (clean && enabledAfterSave === connection?.enabled)
              }
              onClick={() => void save("save")}
            >
              {provider === "discord" && connection
                ? "Save webhook"
                : connection?.enabled
                  ? "Save connection"
                  : "Connect"}
            </Button>
          )}
          {provider === "discord" && connection && !connection.enabled && (
            <Button
              loading={pending === "connect"}
              disabled={busy || stale || !clean}
              onClick={() => void save("connect")}
            >
              Connect
            </Button>
          )}
          {canRestart && (
            <Button
              loading={pending === "restart"}
              disabled={busy || stale || !active || !clean}
              onClick={() => void save("restart")}
            >
              Restart connection
            </Button>
          )}
          {connection?.enabled && (
            <Button
              loading={pending === "disconnect"}
              disabled={busy || stale}
              onClick={() => void save("disconnect")}
            >
              Disconnect
            </Button>
          )}
          {connection && provider === "discord" && (
            <Button
              variant="quiet"
              aria-label={`Remove webhook ${connection.name}`}
              disabled={busy || stale || !active}
              onClick={(event) => {
                setError("");
                cancelled.current = null;
                setReview({
                  client,
                  name: connection.name,
                  revision,
                  trigger: event.currentTarget,
                });
              }}
            >
              Remove webhook
            </Button>
          )}
          {connection && provider === "streamlabs" && (
            <>
              <Button
                variant="quiet"
                loading={pending === "definitions"}
                disabled={busy}
                onClick={() => void restore(false)}
              >
                Add missing event types
              </Button>
              <Button
                variant="quiet"
                loading={pending === "fields"}
                disabled={busy}
                onClick={() => void restore(true)}
              >
                Add missing event fields
              </Button>
            </>
          )}
          {cancel && (
            <Button variant="quiet" disabled={busy} onClick={cancel}>
              Cancel new webhook
            </Button>
          )}
        </ActionGroup>
        {review && (
          <ConfirmDialog
            title={`Remove Discord webhook “${review.name}”?`}
            description={`This stops local sends and deletes the saved credential from this device. The webhook remains active in Discord until you revoke it there.${clean ? "" : " Your unsaved edits will also be discarded."}`}
            confirmLabel="Remove webhook"
            finalFocus={() =>
              mounted.current
                ? (cancelled.current ?? reload.current)
                : (afterRemoval?.() ?? null)
            }
            busy={busy}
            error={error}
            onClose={() => {
              cancelled.current = review.trigger;
              setReview(null);
            }}
            onConfirm={() => void remove()}
          />
        )}
      </div>
    </ContentSection>
  );
}
export function AutomationIntegrations({
  client,
  active = true,
  provider: selectedProvider,
}: {
  client: Stream3Client;
  active?: boolean;
  provider?: string;
}) {
  const [connections, setConnections] = useState<
    readonly IntegrationConnection[] | null
  >(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [newDiscordId, setNewDiscordId] = useState<string | null>(null);
  const names = useRef(new Map<string, HTMLInputElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const newName = useRef<HTMLInputElement>(null);
  const discord =
    connections?.filter((item) => item.provider === "discord") ?? [];
  const edits = useRef(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const load = () => {
      const version = edits.current;
      return client
        .request("/api/integrations/list", {}, { signal: controller.signal })
        .then(
          (value) => {
            if (!controller.signal.aborted && version === edits.current) {
              setConnections(value.connections);
              setError("");
            }
          },
          (error) => {
            if (!controller.signal.aborted && version === edits.current)
              setError(
                error instanceof Error
                  ? error.message
                  : "Could not load connections.",
              );
          },
        );
    };
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (document.visibilityState === "visible") await load();
      if (!controller.signal.aborted)
        timer = setTimeout(() => void poll(), 5000);
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, active, retry]);
  function saved(value: IntegrationConnection) {
    edits.current++;
    setConnections((current) =>
      current?.some((item) => item.id === value.id)
        ? current.map((item) => (item.id === value.id ? value : item))
        : [...(current ?? []), value],
    );
  }
  return (
    <div {...stylex.props(styles.stack)}>
      {error && (
        <OperationError
          message={error}
          retry={() => {
            setError("");
            setRetry((n) => n + 1);
          }}
        />
      )}
      {connections === null ? (
        !error && <Text size="small">Loading connections…</Text>
      ) : (
        <>
          {(
            [
              "streamelements",
              "streamlabs",
              "streamlabs-desktop",
              ...studioAppIds,
              "joysticktv",
            ] as const
          ).map((provider) => (
            <div
              key={provider}
              hidden={!!selectedProvider && selectedProvider !== provider}
              {...stylex.props(
                !!selectedProvider &&
                  selectedProvider !== provider &&
                  styles.hidden,
              )}
            >
              <Connection
                client={client}
                provider={provider}
                active={
                  active && (!selectedProvider || selectedProvider === provider)
                }
                connection={connections.find((item) => item.id === provider)}
                saved={saved}
              />
            </div>
          ))}
          <div
            hidden={!!selectedProvider && selectedProvider !== "discord"}
            {...stylex.props(
              !!selectedProvider &&
                selectedProvider !== "discord" &&
                styles.hidden,
            )}
          >
            <ContentSection
              title="Discord webhooks"
              hint={`${discord.length} / ${maxDiscordConnections}`}
            >
              <div {...stylex.props(styles.stack)}>
                <Inspector title="Discord webhook details">
                  <Text size="small">
                    Choose a named webhook in each action. Disconnect stops
                    local use. Remove also forgets its saved credential; revoke
                    the webhook in Discord to stop access elsewhere.
                  </Text>
                </Inspector>
                {discord.map((connection, index) => (
                  <Connection
                    key={connection.id}
                    client={client}
                    provider="discord"
                    connection={connection}
                    active={
                      active &&
                      (!selectedProvider || selectedProvider === "discord")
                    }
                    nameRef={(input) => {
                      if (input) names.current.set(connection.id, input);
                      else names.current.delete(connection.id);
                    }}
                    saved={saved}
                    removed={(id) => {
                      edits.current++;
                      setConnections((current) =>
                        (current ?? []).filter((item) => item.id !== id),
                      );
                    }}
                    afterRemoval={() => {
                      const neighbors = [
                        ...discord.slice(index + 1),
                        ...discord.slice(0, index).reverse(),
                      ];
                      return (
                        neighbors
                          .map(({ id }) => names.current.get(id))
                          .find(
                            (input) => input?.isConnected && !input.disabled,
                          ) ??
                        newName.current ??
                        addButton.current
                      );
                    }}
                  />
                ))}
                {newDiscordId ? (
                  <>
                    <Connection
                      key={newDiscordId}
                      id={newDiscordId}
                      nameRef={newName}
                      client={client}
                      provider="discord"
                      cancel={() => setNewDiscordId(null)}
                      saved={(value) => {
                        saved(value);
                        setNewDiscordId(null);
                      }}
                    />
                  </>
                ) : (
                  <Button
                    ref={addButton}
                    disabled={discord.length >= maxDiscordConnections}
                    onClick={() =>
                      setNewDiscordId(`discord:${crypto.randomUUID()}`)
                    }
                  >
                    Add Discord webhook
                  </Button>
                )}
              </div>
            </ContentSection>
          </div>
        </>
      )}
    </div>
  );
}
const styles = stylex.create({
  hidden: { display: "none" },
  stack: { display: "flex", flexDirection: "column", gap: space.md },
});
