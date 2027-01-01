import { useRef } from "react";
import type {
  TwitchFollowAgeOperation,
  AccountConnection,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function FollowAgeEditor({
  operation: op,
  change,
  accounts,
}: {
  operation: TwitchFollowAgeOperation;
  change: (op: TwitchFollowAgeOperation) => void;
  accounts: readonly AccountConnection[];
}) {
  const id = useRef(op.userId ?? "{{userId}}");
  const login = useRef(op.userLogin ?? "");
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
            else id.current = op.userId ?? "";
            change(
              mode === "login"
                ? {
                    type: "follow-age-get",
                    provider: "twitch",
                    userLogin: login.current,
                  }
                : {
                    type: "follow-age-get",
                    provider: "twitch",
                    userId: id.current,
                  },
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

      {accounts.some(
        (account) =>
          account.provider === "twitch" &&
          account.status === "connected" &&
          !account.scopes.includes("moderator:read:followers"),
      ) && (
        <Text tone="warning" size="small">
          Reconnect Twitch in Connections to grant follower read access.
        </Text>
      )}
    </>
  );
}
