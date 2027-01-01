import { useRef } from "react";
import {
  twitchCategoryLookupError,
  type AutomationPlatformOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";

type Lookup = Extract<
  AutomationPlatformOperation,
  { type: "twitch-category-get" }
>;

export function CategoryLookupEditor({
  operation,
  change,
}: {
  operation: Lookup;
  change: (operation: Lookup) => void;
}) {
  const drafts = useRef({ id: "", name: "" });
  const { by, query } = operation;
  const label = by === "id" ? "Category ID" : "Category name";
  return (
    <>
      <Field label="Look up by" layout="row" xstyle={automationForm.field}>
        <Select
          value={by}
          options={[
            { value: "name", label: "Exact name" },
            { value: "id", label: "Twitch ID" },
          ]}
          onValueChange={(next) => {
            if (next !== "name" && next !== "id") return;
            drafts.current[by] = query;
            change({ ...operation, by: next, query: drafts.current[next] });
          }}
        />
      </Field>
      <Field
        layout="row"
        xstyle={automationForm.field}
        label={label}
        error={
          query && !query.includes("{{")
            ? twitchCategoryLookupError(by, query)
            : undefined
        }
      >
        <TemplateInput
          label={label}
          value={query}
          onChange={(query) => change({ ...operation, query })}
        />
      </Field>
      <Text size="small" tone="muted">
        Check the found result before using the category name, ID or box art.
        This lookup leaves your channel unchanged.
      </Text>
    </>
  );
}
