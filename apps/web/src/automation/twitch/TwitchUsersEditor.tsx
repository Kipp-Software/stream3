import type { Stream3Client } from "@stream3/client";
import {
  twitchUserSelectionError,
  type AccountConnection,
  type TwitchUserSelectionOperation,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { RandomUserGroupsField } from "../resources/RandomUserGroupsField";
import {
  TwitchPresenceModeField,
  TwitchPresenceGuidance,
} from "./TwitchPresenceFields";
import { automationForm } from "../form.styles";

type Operation = TwitchUserSelectionOperation;
export function TwitchUsersEditor({
  client,
  active,
  accounts,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  operation: Operation;
  change: (op: Operation) => void;
}) {
  const error = twitchUserSelectionError(op);
  const present = op.type === "present-user-get" || op.presentOnly;
  return (
    <>
      {op.type === "present-user-get" && (
        <CheckboxField
          label="Check a specific login"
          checked={op.userLogin !== undefined}
          onCheckedChange={(enabled) =>
            change({ ...op, index: 0, userLogin: enabled ? "" : undefined })
          }
        />
      )}
      {op.type === "present-user-get" && op.userLogin !== undefined ? (
        <Field label="Login" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label="Present user login"
            value={op.userLogin}
            onChange={(userLogin) => change({ ...op, userLogin })}
          />
        </Field>
      ) : (
        <Field
          label={op.type === "present-user-get" ? "Index" : "Count"}
          layout="row"
          xstyle={automationForm.field}
        >
          <TemplateInput
            label={
              op.type === "present-user-get"
                ? "Present user index"
                : "User count"
            }
            value={String(op.type === "present-user-get" ? op.index : op.count)}
            onChange={(value) =>
              change(
                op.type === "present-user-get"
                  ? { ...op, index: value }
                  : { ...op, count: value },
              )
            }
          />
        </Field>
      )}
      {op.type === "random-users-get" && (
        <CheckboxField
          label="Present only"
          checked={op.presentOnly}
          onCheckedChange={(presentOnly) =>
            change({
              ...op,
              presentOnly,
              ...(!presentOnly ? { activeOnly: undefined } : {}),
            })
          }
        />
      )}
      {present && (
        <>
          <TwitchPresenceModeField
            mode={op.mode}
            change={(mode) =>
              change(
                op.type === "random-users-get"
                  ? { ...op, mode, activeOnly: undefined }
                  : { ...op, mode },
              )
            }
          />
          {op.type === "random-users-get" && op.mode === "live" && (
            <>
              <CheckboxField
                label="Active this stream"
                checked={op.activeOnly ?? false}
                onCheckedChange={(activeOnly) => change({ ...op, activeOnly })}
              />
              {op.activeOnly && (
                <Text as="p" paragraph={false} size="small" tone="muted">
                  Only connected viewers seen chatting, redeeming, subscribing,
                  gifting or cheering since the observed stream start qualify.
                </Text>
              )}
            </>
          )}
          {op.mode === "recent" && (
            <Field
              label="Activity window (min)"
              layout="row"
              xstyle={automationForm.field}
            >
              <TemplateInput
                label="Twitch activity window"
                value={String(op.withinMinutes)}
                onChange={(withinMinutes) => change({ ...op, withinMinutes })}
              />
            </Field>
          )}
        </>
      )}
      {op.type === "random-users-get" && (
        <RandomUserGroupsField
          client={client}
          active={active}
          value={op.groups}
          change={(groups) => change({ ...op, groups })}
        />
      )}
      {op.type === "random-users-get" && (
        <>
          {(
            [
              ["broadcaster", "Broadcaster"],
              ["moderator", "Moderators"],
              ["vip", "VIPs"],
              ["viewer", "Regular viewers"],
            ] as const
          ).map(([role, label]) => (
            <CheckboxField
              key={role}
              label={`Exclude ${label}`}
              checked={op.excludeRoles?.includes(role) ?? false}
              onCheckedChange={(checked) =>
                change({
                  ...op,
                  excludeRoles: checked
                    ? [...(op.excludeRoles ?? []), role]
                    : (op.excludeRoles ?? []).filter((value) => value !== role),
                })
              }
            />
          ))}
          <Field
            label="Exclude logins"
            layout="row"
            xstyle={automationForm.field}
          >
            <Input
              aria-label="Exclude logins"
              value={op.excludeLogins?.join(",") ?? ""}
              placeholder="bot_one,bot_two"
              onChange={(event) =>
                change({
                  ...op,
                  excludeLogins: event.target.value
                    ? event.target.value.split(",")
                    : [],
                })
              }
            />
          </Field>
          <Text as="p" paragraph={false} size="small" tone="muted">
            Filters apply before the draw. Separate logins with commas.
          </Text>
          {op.excludeRoles?.some((role) => role !== "broadcaster") && (
            <Text as="p" paragraph={false} size="small" tone="muted">
              Twitch must allow access to the selected role lists. Excluding
              regular viewers requires both the moderator and VIP lists.
            </Text>
          )}
        </>
      )}
      {present ? (
        <TwitchPresenceGuidance
          mode={op.mode}
          accounts={accounts}
          context={op.type === "present-user-get" ? "indexed" : "random"}
        />
      ) : null}
      {error && (
        <Text as="p" paragraph={false} size="small" tone="warning" role="alert">
          {error}
        </Text>
      )}
    </>
  );
}
