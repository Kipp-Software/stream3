import { useRef } from "react";
import type {
  AccountConnection,
  TwitchCategoryOperation,
  KickChannelOperation,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { CategorySelect } from "../../live/CategorySelect";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
type CategoryOperation =
  | TwitchCategoryOperation
  | Extract<KickChannelOperation, { type: "category" }>;
export function ChannelCategoryEditor({
  operation: op,
  change,
  client,
  accounts,
  active,
}: {
  operation: CategoryOperation;
  change: (op: CategoryOperation) => void;
  client: Stream3Client;
  accounts: readonly AccountConnection[];
  active: boolean;
}) {
  const id = useRef(op.categoryId ?? "");
  const name = useRef(op.categoryName ?? "");
  const account = accounts.find((a) => a.provider === op.provider);
  const providerName = op.provider === "twitch" ? "Twitch" : "Kick";
  const scope =
    op.provider === "twitch" ? "channel:manage:broadcast" : "channel:write";
  const label = op.categoryName === undefined ? "Category ID" : "Category name";
  return (
    <>
      <Field label="Select by" layout="row" xstyle={automationForm.field}>
        <Select
          value={op.categoryName === undefined ? "id" : "name"}
          options={[
            { value: "id", label: "Category ID" },
            { value: "name", label: "Exact name" },
          ]}
          onValueChange={(mode) => {
            if (op.categoryName !== undefined) name.current = op.categoryName;
            else id.current = op.categoryId;
            change(
              mode === "name"
                ? {
                    type: "category",
                    provider: op.provider,
                    categoryName: name.current,
                  }
                : {
                    type: "category",
                    provider: op.provider,
                    categoryId: id.current,
                  },
            );
          }}
        />
      </Field>
      {op.categoryName === undefined && (
        <Field label="Find category" layout="row" xstyle={automationForm.field}>
          <CategorySelect
            key={`${account?.accountId}:${account?.connectedAt}:${account?.scopes.join(",")}`}
            provider={op.provider}
            value={op.categoryId || "Choose a category"}
            online={active && account?.status === "connected"}
            saving={false}
            request={(...args) => client.request(...args)}
            onSelect={async (category) => {
              change({
                type: "category",
                provider: op.provider,
                categoryId: category.id,
              });
              return true;
            }}
          />
        </Field>
      )}
      <Field label={label} layout="row" xstyle={automationForm.field}>
        <TemplateInput
          label={label}
          value={op.categoryName ?? op.categoryId ?? ""}
          onChange={(value) =>
            change(
              op.categoryName === undefined
                ? { ...op, categoryId: value }
                : { ...op, categoryName: value },
            )
          }
        />
      </Field>

      {account?.status === "connected" && !account.scopes.includes(scope) && (
        <Text size="small" tone="warning">
          Reconnect {providerName} in Connections to grant {scope}.
        </Text>
      )}
    </>
  );
}
