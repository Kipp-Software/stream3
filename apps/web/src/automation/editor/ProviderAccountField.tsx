import {
  validProviderAccountId,
  type AccountConnection,
} from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { automationForm } from "../form.styles";
import { TemplateInput } from "./TemplateInput";

export function ProviderAccountField({
  provider,
  label = "Broadcaster ID",
  accounts,
  accountId,
  change,
}: {
  provider: AccountConnection["provider"];
  label?: string;
  accounts: readonly AccountConnection[];
  accountId: string;
  change: (id: string) => void;
}) {
  const account = accounts.find(
    (a) => a.provider === provider && a.status === "connected",
  );
  const current = account?.accountId;
  return (
    <>
      <Field
        label={label}
        layout="row"
        xstyle={automationForm.field}
        error={
          accountId &&
          !accountId.includes("{{") &&
          !validProviderAccountId(provider, accountId)
            ? "Enter the connected account ID."
            : undefined
        }
      >
        <TemplateInput
          label={label}
          value={accountId}
          maxLength={512}
          onChange={change}
        />
      </Field>
      {current && accountId !== current && !accountId.includes("{{") && (
        <>
          {accountId && (
            <Text as="p" tone="warning" size="small">
              The connected account differs from this action’s broadcaster.
            </Text>
          )}
          <Button
            variant="secondary"
            size="small"
            onClick={() => change(current)}
          >
            Use connected broadcaster
          </Button>
        </>
      )}
    </>
  );
}
