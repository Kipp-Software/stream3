import { useRef } from "react";
import type { TwitchTeamInfoOperation } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function TeamInfoEditor({
  operation: op,
  change,
}: {
  operation: TwitchTeamInfoOperation;
  change: (op: TwitchTeamInfoOperation) => void;
}) {
  const id = useRef(op.userId ?? "{{userId}}");
  const login = useRef(op.userLogin ?? "");
  const mode =
    op.userLogin !== undefined
      ? "login"
      : op.userId !== undefined
        ? "id"
        : "self";
  return (
    <>
      <Field label="Target" layout="row" xstyle={automationForm.field}>
        <Select
          value={mode}
          options={[
            { value: "self", label: "Connected broadcaster" },
            { value: "id", label: "User ID" },
            { value: "login", label: "User login" },
          ]}
          onValueChange={(next) => {
            if (op.userId !== undefined) id.current = op.userId;
            if (op.userLogin !== undefined) login.current = op.userLogin;
            const base = { type: "team-info-get", provider: "twitch" } as const;
            change(
              next === "id"
                ? { ...base, userId: id.current }
                : next === "login"
                  ? { ...base, userLogin: login.current }
                  : base,
            );
          }}
        />
      </Field>
      {mode !== "self" && (
        <Field
          label={mode === "id" ? "User ID" : "User login"}
          layout="row"
          xstyle={automationForm.field}
        >
          <TemplateInput
            label={mode === "id" ? "User ID" : "User login"}
            value={op.userId ?? op.userLogin ?? ""}
            onChange={(value) =>
              change(
                mode === "id"
                  ? { ...op, userId: value }
                  : { ...op, userLogin: value },
              )
            }
          />
        </Field>
      )}
    </>
  );
}
