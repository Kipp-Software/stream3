import { DeveloperApi } from "../developer/DeveloperApi";
import { Keyboard, Trash2, Save, Copy } from "lucide-react";
import { sharingStyles } from "../sharing/sharing.styles";
import { automationForm } from "../form.styles";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput } from "@stream3/contracts";
import { SharingSection } from "../sharing/SharingWorkspace";
import { Field, Input } from "../../ui/Field";
import { ActionGroup } from "../../ui/ActionGroup";
import { Button, IconButton } from "../../ui/Button";
import { CheckboxField } from "../../ui/Checkbox";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { space } from "../../ui/tokens.stylex";
import { capturedShortcut } from "./shortcut-capture";
import { copyText } from "../../clipboard";

export function AutomationControls({
  client,
  actions,
  disabled,
  embedded = false,
  streamDeck = false,
  active = true,
}: {
  client: Stream3Client;
  actions: readonly (ApiOutput<"/api/automations/live">["actions"][number] & {
    requiresArguments?: boolean;
  })[];
  disabled: boolean;
  embedded?: boolean;
  streamDeck?: boolean;
  active?: boolean;
}) {
  const [open, setOpen] = useState(embedded);
  const [state, setState] = useState<ApiOutput<"/api/controls/list"> | null>(
    null,
  );
  const [name, setName] = useState(streamDeck ? "Stream Deck" : "");
  const [selected, setSelected] = useState<string[]>([]);
  const [token, setToken] = useState("");
  const [actionId, setActionId] = useState("");
  const [accelerator, setAccelerator] = useState("");
  const [capturing, setCapturing] = useState(false);
  const shortcutInput = useRef<HTMLInputElement>(null);
  const [deviceId, setDeviceId] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [shortcutErrors, setShortcutErrors] = useState<string[]>([]);
  useEffect(() => {
    const read = window.stream3?.shortcutStatus;
    if (!active || !open || !read || streamDeck || disabled) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const errors = await read();
        if (!closed) setShortcutErrors(errors);
      } finally {
        if (!closed)
          timer = setTimeout(() => void poll().catch(() => {}), 5000);
      }
    };
    void poll().catch(() => {});
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [active, open, streamDeck, disabled]);
  const manual = actions.filter((item) => !item.requiresArguments);
  const [eligible, setEligible] = useState<
    ApiOutput<"/api/controls/eligible-actions">["actions"]
  >([]);
  useEffect(() => {
    if (!active || !open || disabled) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/controls/eligible-actions",
        {},
        { signal: controller.signal },
      )
      .then((value) => {
        if (!controller.signal.aborted) setEligible(value.actions);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "Could not load actions",
          );
      });
    return () => controller.abort();
  }, [client, active, open, disabled, actions]);
  useEffect(() => {
    if (!active || !open || disabled) return;
    const controller = new AbortController();
    void client
      .request("/api/controls/list", {}, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setState(value);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "Could not load controls",
          );
      });
    return () => controller.abort();
  }, [client, active, open, disabled]);
  const run = async (work: () => Promise<unknown>) => {
    setPending(true);
    setError("");
    try {
      await work();
      setState(await client.request("/api/controls/list", {}));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update controls",
      );
    } finally {
      setPending(false);
    }
  };
  const blocked = disabled || pending;
  return (
    <SharingSection
      embedded={embedded}
      title={
        <span {...stylex.props(sharingStyles.heading)}>
          <Keyboard size={15} />
          {streamDeck ? "Stream Deck" : "Shortcuts & external controls"}
        </span>
      }
      expanded={open}
      onExpandedChange={setOpen}
    >
      <div {...stylex.props(styles.stack)}>
        {!streamDeck && active && open && !disabled && (
          <DeveloperApi client={client} actions={actions} />
        )}
        {shortcutErrors.map((message) => (
          <Text key={message} tone="danger" role="alert">
            {message}
          </Text>
        ))}

        {error && (
          <Text tone="danger" role="alert">
            {error}
          </Text>
        )}

        {!streamDeck && (
          <section
            aria-label="Keyboard shortcuts"
            {...stylex.props(sharingStyles.group)}
          >
            <Text xstyle={sharingStyles.title}>Keyboard shortcuts</Text>
            <Field
              label="Shortcut action"
              layout="row"
              xstyle={automationForm.field}
            >
              <Select
                filterLabel="Filter actions"
                value={actionId}
                options={[
                  { value: "", label: "Choose action" },
                  ...manual.map((item) => ({
                    value: item.id,
                    label: item.name,
                  })),
                ]}
                onValueChange={setActionId}
              />
            </Field>
            <Field
              label="Global shortcut"
              layout="row"
              xstyle={automationForm.field}
            >
              <Input
                ref={shortcutInput}
                value={accelerator}
                placeholder={
                  capturing
                    ? "Press a key combination…"
                    : "CommandOrControl+Shift+1"
                }
                readOnly={capturing}
                onBlur={() => setCapturing(false)}
                onKeyDown={(event) => {
                  if (!capturing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.key === "Escape") {
                    setCapturing(false);
                    return;
                  }
                  const next = capturedShortcut(event);
                  if (next) {
                    setAccelerator(next);
                    setCapturing(false);
                  }
                }}
                disabled={blocked}
                onChange={(event) => setAccelerator(event.target.value)}
                maxLength={100}
              />
            </Field>
            <Button
              xstyle={sharingStyles.action}
              size="small"
              disabled={blocked}
              onClick={() => {
                setCapturing(true);
                shortcutInput.current?.focus();
              }}
            >
              <Keyboard size={13} />
              Record shortcut
            </Button>
            {capturing && (
              <Text as="output" size="small" tone="muted">
                Press your shortcut. Escape cancels. Existing global shortcuts
                may still run.
              </Text>
            )}
            <Text size="small" tone="muted">
              Global keyboard shortcuts run while the Live helper is connected.
              System-reserved shortcuts may be unavailable.
            </Text>
            <Button
              xstyle={sharingStyles.action}
              size="small"
              disabled={blocked || !state || !actionId || !accelerator.trim()}
              onClick={() =>
                void run(async () => {
                  await client.request("/api/controls/hotkeys", {
                    hotkeys: [
                      ...(state?.hotkeys.filter(
                        (key) => key.automationId !== actionId,
                      ) ?? []),
                      { automationId: actionId, accelerator },
                    ],
                  });
                  setAccelerator("");
                })
              }
            >
              <Save size={13} />
              Save shortcut
            </Button>
            {state?.hotkeys.map((key) => (
              <div
                key={key.automationId}
                {...stylex.props(sharingStyles.entry, stylex.defaultMarker())}
              >
                <Text>
                  {manual.find((item) => item.id === key.automationId)?.name ??
                    "Unavailable action"}{" "}
                  <kbd>{key.accelerator}</kbd>
                </Text>
                <IconButton
                  xstyle={sharingStyles.rowAction}
                  variant="quiet"
                  label={`Remove shortcut ${key.accelerator}`}
                  title="Remove shortcut"
                  disabled={blocked}
                  onClick={() =>
                    void run(() =>
                      client.request("/api/controls/hotkeys", {
                        hotkeys: state.hotkeys.filter(
                          (item) => item.automationId !== key.automationId,
                        ),
                      }),
                    )
                  }
                >
                  <Trash2 size={13} />
                </IconButton>
              </div>
            ))}
          </section>
        )}
        <section
          aria-label="Control connections"
          {...stylex.props(sharingStyles.group)}
        >
          <Text xstyle={sharingStyles.title}>Control connections</Text>
          {!streamDeck && !!state?.devices.length && (
            <>
              <Field
                label="Paired phone"
                layout="row"
                xstyle={automationForm.field}
              >
                <Select
                  value={deviceId}
                  options={[
                    { value: "", label: "Choose a device" },
                    ...state.devices.map((device) => ({
                      value: device.id,
                      label: `${device.name} (${device.actionIds.length} actions)`,
                    })),
                  ]}
                  onValueChange={(value) => {
                    setDeviceId(value);
                    setSelected(
                      state.devices.find((device) => device.id === value)
                        ?.actionIds ?? [],
                    );
                  }}
                />
              </Field>
            </>
          )}
          <Field
            label="Connection name"
            layout="row"
            xstyle={automationForm.field}
          >
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Stream Deck"
              disabled={blocked}
              maxLength={80}
            />
          </Field>
          {eligible.map((item) => (
            <CheckboxField
              key={item.id}
              label={item.name}
              disabled={blocked}
              checked={selected.includes(item.id)}
              onCheckedChange={(checked) =>
                setSelected((old) =>
                  checked
                    ? [...old, item.id]
                    : old.filter((id) => id !== item.id),
                )
              }
            />
          ))}
          {!eligible.length && (
            <Text tone="muted">Save an action to make it available here.</Text>
          )}
          {deviceId && (
            <Button
              xstyle={sharingStyles.action}
              size="small"
              disabled={blocked}
              onClick={() =>
                void run(() =>
                  client.request("/api/controls/device-grant", {
                    deviceId,
                    actionIds: selected,
                  }),
                )
              }
            >
              Save phone access
            </Button>
          )}
          <Button
            xstyle={sharingStyles.action}
            size="small"
            disabled={blocked || !name.trim() || !selected.length}
            onClick={() =>
              void run(async () => {
                const result = await client.request("/api/controls/create", {
                  name,
                  actionIds: selected,
                });
                setToken(result.token);
                setName(streamDeck ? "Stream Deck" : "");
                setSelected([]);
              })
            }
          >
            Create control connection
          </Button>
          {token && (
            <>
              <Field
                label="Control token"
                layout="row"
                xstyle={automationForm.field}
                description={`Host: ${client.session.url || window.location.origin}`}
              >
                <Input
                  value={token}
                  readOnly
                  onFocus={(event) => event.target.select()}
                />
              </Field>
              <ActionGroup>
                <Button size="small" onClick={() => setToken("")}>
                  Hide token
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    void copyText(
                      JSON.stringify({
                        host: client.session.url || window.location.origin,
                        token,
                      }),
                    ).catch(() =>
                      setError(
                        "Could not copy setup. Copy the host URL and token manually.",
                      ),
                    );
                  }}
                >
                  <Copy size={13} />
                  Copy Stream Deck setup
                </Button>
              </ActionGroup>
            </>
          )}
          {state?.controls.map((control) => (
            <div
              key={control.id}
              {...stylex.props(sharingStyles.entry, stylex.defaultMarker())}
            >
              <span {...stylex.props(sharingStyles.content)}>
                <Text title={control.name} xstyle={sharingStyles.name}>
                  {control.name}
                </Text>
                <Text size="small" tone="muted">
                  {control.actionIds.length} actions
                </Text>
              </span>
              <IconButton
                xstyle={sharingStyles.rowAction}
                variant="quiet"
                disabled={blocked}
                label={`Revoke ${control.name}`}
                onClick={() =>
                  void run(() =>
                    client.request("/api/controls/revoke", { id: control.id }),
                  )
                }
              >
                <Trash2 size={13} />
              </IconButton>
            </div>
          ))}
        </section>
      </div>
    </SharingSection>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.md },
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
});
