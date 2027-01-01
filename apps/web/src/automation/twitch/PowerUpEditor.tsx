import { Fragment, useRef } from "react";
import type {
  AccountConnection,
  TwitchPowerUpRead,
  TwitchPowerUpWrite,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { CheckboxField } from "../../ui/Checkbox";
import { Field } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
import { PowerUpPicker } from "./PowerUpPicker";

type Update = Extract<TwitchPowerUpWrite, { type: "power-up-update" }>;
type Changes = Update["changes"];
const settings = [
  ["title", "Title", ""],
  ["bits", "Cost", 100],
  ["prompt", "Prompt", ""],
  ["userInputRequired", "Viewer input", false],
  ["backgroundColor", "Color", "#9146FF"],
  ["maxPerStream", "Stream limit", 0],
  ["maxPerUserPerStream", "Viewer limit", 0],
  ["globalCooldown", "Cooldown", 0],
] as const satisfies readonly [
  keyof Changes,
  string,
  string | boolean | number,
][];

function Template({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
}) {
  return (
    <Field label={label} layout="row" xstyle={automationForm.field}>
      <TemplateInput
        label={label}
        value={value}
        maxLength={2000}
        onChange={change}
      />
    </Field>
  );
}
function Cost({
  value,
  change,
}: {
  value: number;
  change: (value: number) => void;
}) {
  return (
    <NumberField
      xstyle={automationForm.number}
      min={10}
      max={10000}
      step={1}
      label="Cost"
      unit="Bits"
      value={value}
      change={change}
    />
  );
}

function Settings({
  changes,
  change,
}: {
  changes: Changes;
  change: (value: Changes) => void;
}) {
  const previous = useRef<Changes>({});
  return (
    <>
      {settings.map(([key, label, initial]) => {
        const value = changes[key];
        const set = (next: string | number | boolean) =>
          change({ ...changes, [key]: next });
        return (
          <Fragment key={key}>
            <CheckboxField
              label={`Change ${label.toLowerCase()}`}
              checked={value !== undefined}
              onCheckedChange={(checked) => {
                if (checked) set(previous.current[key] ?? initial);
                else {
                  previous.current = { ...previous.current, [key]: value };
                  const next = { ...changes };
                  delete next[key];
                  change(next);
                }
              }}
            />
            {typeof value === "string" && (
              <Template label={label} value={value} change={set} />
            )}
            {typeof value === "boolean" && (
              <CheckboxField
                label="Require a message"
                checked={value}
                onCheckedChange={set}
              />
            )}
            {typeof value === "number" &&
              (key === "bits" ? (
                <Cost value={value} change={set} />
              ) : (
                <NumberField
                  label={label}
                  unit={key === "globalCooldown" ? "s" : ""}
                  min={0}
                  max={
                    key === "globalCooldown" ? 604800 : Number.MAX_SAFE_INTEGER
                  }
                  step={1}
                  value={value}
                  change={set}
                  xstyle={automationForm.number}
                />
              ))}
          </Fragment>
        );
      })}
      {Object.keys(changes).length === 0 && (
        <Text as="p" size="small" tone="warning">
          Choose at least one setting to update.
        </Text>
      )}
      {changes.backgroundColor !== undefined &&
        !changes.backgroundColor.includes("{{") &&
        !/^#[a-fA-F0-9]{6}$/.test(changes.backgroundColor) && (
          <Text as="p" size="small" tone="warning">
            Use a six-digit color such as #9146FF.
          </Text>
        )}
      {(changes.maxPerStream !== undefined ||
        changes.maxPerUserPerStream !== undefined ||
        changes.globalCooldown !== undefined) && (
        <Text as="p" size="small" tone="muted">
          Set a limit or cooldown to zero to turn it off.
        </Text>
      )}
    </>
  );
}
type Operation = TwitchPowerUpRead | TwitchPowerUpWrite;
export function PowerUpEditor({
  client,
  accounts,
  active,
  operation: op,
  change,
}: {
  client: Stream3Client;
  accounts: readonly AccountConnection[];
  active: boolean;
  operation: Operation;
  change: (operation: Operation) => void;
}) {
  const account = accounts.find((a) => a.provider === "twitch");
  const list = op.type === "power-up-list";
  const manage = account?.scopes.includes("channel:manage:power_ups");
  const target = (id: string) => {
    if (op.type === "power-up-create") return;
    if (list) {
      const next = { ...op };
      if (id) {
        next.powerUpId = id;
        delete next.offset;
      } else delete next.powerUpId;
      change(next);
    } else change({ ...op, powerUpId: id });
  };
  return (
    <>
      {op.type === "power-up-create" ? (
        <>
          <Template
            label="Title"
            value={op.title}
            change={(title) => change({ ...op, title })}
          />
          <Cost value={op.bits} change={(bits) => change({ ...op, bits })} />
          <CheckboxField
            label="Enable on creation"
            checked={op.enabled}
            onCheckedChange={(enabled) => change({ ...op, enabled })}
          />
        </>
      ) : (
        <>
          {list && (
            <CheckboxField
              label="Manageable only"
              checked={op.manageableOnly ?? false}
              onCheckedChange={(manageableOnly) =>
                change({ ...op, manageableOnly })
              }
            />
          )}
          <PowerUpPicker
            client={client}
            account={account?.accountId === op.accountId ? account : undefined}
            active={active}
            manageableOnly={!list || !!op.manageableOnly}
            value={op.powerUpId}
            change={target}
          />
          <Template
            label="Power-up ID"
            value={op.powerUpId ?? ""}
            change={target}
          />
          {list && !op.powerUpId && (
            <>
              <NumberField
                xstyle={automationForm.number}
                min={0}
                max={49}
                step={1}
                label="Offset"
                unit=""
                value={op.offset ?? 0}
                change={(offset) => change({ ...op, offset })}
              />
              <Text as="p" size="small" tone="muted">
                Leave the ID empty for a page of up to 10 power-ups. Use
                nextOffset for the next page.
              </Text>
            </>
          )}
          {!list && !op.powerUpId && (
            <Text as="p" size="small" tone="warning">
              Choose a power-up or enter an ID or template.
            </Text>
          )}
          {op.type === "power-up-update" && (
            <Settings
              changes={op.changes}
              change={(changes) => change({ ...op, changes })}
            />
          )}
          {op.type === "power-up-enabled" && (
            <Field label="State" layout="row" xstyle={automationForm.field}>
              <Select
                aria-label="Power-up enabled state"
                value={op.state}
                options={[
                  { value: "enabled", label: "Enabled" },
                  { value: "disabled", label: "Disabled" },
                  { value: "toggle", label: "Toggle" },
                ]}
                onValueChange={(state) => {
                  if (
                    state === "enabled" ||
                    state === "disabled" ||
                    state === "toggle"
                  )
                    change({ ...op, state });
                }}
              />
            </Field>
          )}
          {op.type === "power-up-paused" && (
            <Field label="State" layout="row" xstyle={automationForm.field}>
              <Select
                aria-label="Power-up paused state"
                value={op.state}
                options={[
                  { value: "paused", label: "Paused" },
                  { value: "unpaused", label: "Unpaused" },
                  { value: "toggle", label: "Toggle" },
                ]}
                onValueChange={(state) => {
                  if (
                    state === "paused" ||
                    state === "unpaused" ||
                    state === "toggle"
                  )
                    change({ ...op, state });
                }}
              />
            </Field>
          )}
        </>
      )}
      {account?.status === "connected" &&
        !manage &&
        !(list && account.scopes.includes("bits:read")) && (
          <Text as="p" size="small" tone="warning">
            Reconnect Twitch in Connections to grant{" "}
            {list ? "Bits read or power-up management" : "power-up management"}{" "}
            access.
          </Text>
        )}
      {!list && op.type !== "power-up-create" && (
        <Text as="p" size="small" tone="muted">
          Only power-ups created by this Twitch application can be changed.
        </Text>
      )}
    </>
  );
}
