import { useLayoutEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  LocalUserGroupList,
  UserGroupOperation,
} from "@stream3/contracts";
import { CheckboxField } from "../../ui/Checkbox";
import { Field } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { SearchPicker } from "../../ui/SearchPicker";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function UserGroupEditor({
  client,
  active,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  operation: UserGroupOperation;
  change: (op: UserGroupOperation) => void;
}) {
  const [list, setList] = useState<LocalUserGroupList | null>(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], refresh)
  ) {
    setPreviousInputs([client, active, refresh]);
    setList(null);
    setError("");
  }
  useLayoutEffect(() => {
    const controller = new AbortController();

    if (active)
      void client
        .request("/api/user-groups/list", {}, { signal: controller.signal })
        .then(
          (value) => {
            if (!controller.signal.aborted) setList(value);
          },
          () => {
            if (!controller.signal.aborted)
              setError(
                "Group discovery is unavailable. The entered name is retained.",
              );
          },
        );
    return () => controller.abort();
  }, [client, active, refresh]);
  return (
    <>
      {op.provider !== "youtube" && op.type !== "user-group-contains" && (
        <CheckboxField
          label="Use stable user ID"
          checked={"userId" in op}
          onCheckedChange={(enabled) => {
            const base = { provider: op.provider, groupName: op.groupName };
            const target = enabled
              ? { ...base, userId: "{{userId}}" }
              : { ...base, userLogin: "{{username}}" };
            change(
              op.type === "user-group-add"
                ? { ...target, type: "user-group-add" }
                : { ...target, type: "user-group-remove" },
            );
          }}
        />
      )}
      {"userId" in op ? (
        <Field
          label={op.provider === "youtube" ? "Channel ID" : "User ID"}
          layout="row"
          xstyle={automationForm.field}
        >
          <TemplateInput
            label={op.provider === "youtube" ? "YouTube channel ID" : "User ID"}
            value={op.userId}
            onChange={(userId) => change({ ...op, userId })}
            maxLength={2000}
          />
        </Field>
      ) : (
        <Field label="User login" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label="User login"
            value={op.userLogin}
            onChange={(userLogin) => change({ ...op, userLogin })}
          />
        </Field>
      )}
      <Field label="Group name" layout="row" xstyle={automationForm.field}>
        <TemplateInput
          label="Group name"
          value={op.groupName}
          onChange={(groupName) => change({ ...op, groupName })}
        />
      </Field>
      <Field label="Existing group" layout="row" xstyle={automationForm.field}>
        <SearchPicker
          label="Choose local group"
          searchLabel="Search local groups"
          fallback="Choose a group"
          options={(list?.records ?? []).map((group) => ({
            key: group.id,
            label: group.name,
            detail: `${group.memberCount} members`,
          }))}
          onSelect={(group) => change({ ...op, groupName: group.label })}
        />
      </Field>
      {error && (
        <Text tone="warning" size="small">
          {error}
        </Text>
      )}
      {!list && !error && active && (
        <Text tone="muted" size="small">
          Loading groups…
        </Text>
      )}

      <Button onClick={() => setRefresh((value) => value + 1)}>
        Refresh groups
      </Button>
    </>
  );
}
