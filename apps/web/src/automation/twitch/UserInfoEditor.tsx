import { useRef } from "react";
import {
  normalizeProviderLogin,
  validProviderUserId,
  type AutomationPlatformOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
type UserInfoOperation = Extract<
  AutomationPlatformOperation,
  { type: "user-info-get" | "raid-start" | "shoutout" }
>;
export function UserInfoEditor({
  operation: op,
  change,
}: {
  operation: UserInfoOperation;
  change: (op: UserInfoOperation) => void;
}) {
  const drafts = useRef({ id: "", login: "" });
  const { provider } = op;
  const by = op.userId === undefined ? "login" : "id";
  const value = op.userId ?? op.userLogin;
  const label =
    by === "id"
      ? "User ID"
      : op.type === "raid-start"
        ? "Channel login"
        : "User login";
  const select = (key: "id" | "login", value: string) => {
    const selector = key === "id" ? { userId: value } : { userLogin: value };
    const { userLogin: _login, userId: _id, ...identity } = op;
    change({ ...identity, ...selector });
  };
  return (
    <>
      <Field label="Look up by" layout="row" xstyle={automationForm.field}>
        <Select
          value={by}
          options={[
            { value: "login", label: "Login" },
            { value: "id", label: "Stable user ID" },
          ]}
          onValueChange={(next) => {
            if (next === "login" || next === "id") {
              drafts.current[by] = value;
              select(next, drafts.current[next]);
            }
          }}
        />
      </Field>
      <Field
        label={label}
        layout="row"
        xstyle={automationForm.field}
        error={
          !value || value.includes("{{")
            ? undefined
            : by === "id"
              ? !validProviderUserId(provider, value)
                ? "Use a stable numeric user ID."
                : undefined
              : !normalizeProviderLogin(provider, value)
                ? "Enter an exact login."
                : undefined
        }
      >
        <TemplateInput
          label={label}
          value={value}
          onChange={(value) => select(by, value)}
          maxLength={2000}
        />
      </Field>
    </>
  );
}
