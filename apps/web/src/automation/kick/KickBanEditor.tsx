import { useRef } from "react";
import {
  kickBanActions,
  kickBanInputError,
  kickTimeoutSecondsLimit,
  type KickBanOperation,
  type AccountConnection,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function KickBanEditor({
  operation: op,
  change,
  accounts,
}: {
  operation: KickBanOperation;
  change: (op: KickBanOperation) => void;
  accounts: readonly AccountConnection[];
}) {
  const id = useRef(op.userId ?? ""),
    login = useRef(op.userLogin ?? "");
  const account = accounts.find((a) => a.provider === "kick");
  const error = kickBanInputError(op);
  return (
    <>
      <Field label="Target" layout="row" xstyle={automationForm.field}>
        <Select
          value={op.userLogin === undefined ? "id" : "login"}
          options={[
            { value: "id", label: "Viewer ID" },
            { value: "login", label: "User login" },
          ]}
          onValueChange={(mode) => {
            if (op.userLogin !== undefined) login.current = op.userLogin;
            else id.current = op.userId;
            const { userId: _id, userLogin: _login, ...rest } = op;
            change(
              mode === "login"
                ? { ...rest, userLogin: login.current }
                : { ...rest, userId: id.current },
            );
          }}
        />
      </Field>
      <Field
        label={op.userLogin === undefined ? "Viewer ID" : "User login"}
        layout="row"
        xstyle={automationForm.field}
      >
        <TemplateInput
          label={op.userLogin === undefined ? "Viewer ID" : "User login"}
          value={op.userLogin ?? op.userId ?? ""}
          onChange={(value) =>
            change(
              op.userLogin === undefined
                ? { ...op, userId: value }
                : { ...op, userLogin: value },
            )
          }
        />
      </Field>
      <Field
        label="Moderation action"
        layout="row"
        xstyle={automationForm.field}
      >
        <Select
          value={op.action}
          options={kickBanActions.map((value) => ({
            value,
            label: {
              ban: "Ban",
              timeout: "Timeout",
              unban: "Unban",
              untimeout: "Untimeout",
            }[value],
          }))}
          onValueChange={(action) =>
            change({
              ...op,
              action: action as typeof op.action,
              ...(action === "timeout" ? { duration: op.duration ?? 600 } : {}),
            })
          }
        />
      </Field>
      {op.action === "timeout" && (
        <NumberField
          xstyle={automationForm.number}
          label="Timeout"
          unit="seconds"
          min={0}
          max={kickTimeoutSecondsLimit}
          step={60}
          value={op.duration ?? 600}
          change={(duration) => change({ ...op, duration })}
        />
      )}
      {(op.action === "ban" || op.action === "timeout") && (
        <Field label="Reason" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label="Reason"
            value={op.reason ?? ""}
            onChange={(reason) => change({ ...op, reason })}
          />
        </Field>
      )}
      {error && (
        <Text as="output" size="small" tone="danger">
          {error}
        </Text>
      )}

      {account?.status === "connected" &&
        (!account.scopes.includes("moderation:ban") ||
          (op.userLogin !== undefined &&
            !account.scopes.includes("channel:read"))) && (
          <Text size="small" tone="warning">
            Reconnect Kick in Connections to grant moderation:ban
            {op.userLogin === undefined ? "" : " and channel:read"}.
          </Text>
        )}
    </>
  );
}
