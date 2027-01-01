import { useRef } from "react";
import {
  twitchStreamSelectionError,
  type AutomationPlatformOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";

type Lookup = Extract<
  AutomationPlatformOperation,
  { type: "twitch-streams-get" }
>;

export function StreamLookupEditor({
  operation,
  change,
}: {
  operation: Lookup;
  change: (operation: Lookup) => void;
}) {
  const drafts = useRef<Partial<Record<Lookup["by"], Lookup>>>({});
  const { by, query, language, cursor } = operation;
  const problem = twitchStreamSelectionError(operation, "authoring");
  const label = by === "game" ? "Category ID" : "Twitch user ID";
  return (
    <>
      <Field label="Find streams by" layout="row" xstyle={automationForm.field}>
        <Select
          value={by}
          options={[
            { value: "user", label: "User" },
            { value: "game", label: "Category" },
          ]}
          onValueChange={(next) => {
            if (next !== "game" && next !== "user") return;
            drafts.current[by] = operation;
            change(
              drafts.current[next] ?? {
                ...operation,
                by: next,
                query: "",
                language: "",
                cursor: "",
              },
            );
          }}
        />
      </Field>
      <Field label={label} layout="row" xstyle={automationForm.field}>
        <TemplateInput
          label={label}
          value={query}
          onChange={(query) => change({ ...operation, query })}
        />
      </Field>
      {by === "game" && (
        <>
          <Field label="Language" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Language"
              value={language}
              onChange={(language) => change({ ...operation, language })}
            />
          </Field>
          <Field label="Page cursor" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Page cursor"
              value={cursor}
              onChange={(cursor) => change({ ...operation, cursor })}
            />
          </Field>
        </>
      )}
      {problem && query && (
        <Text role="alert" size="small" tone="danger">
          {problem}
        </Text>
      )}
      <Text size="small" tone="muted">
        {by === "game"
          ? "Returns up to 20 streams. Leave language and cursor empty to start with all languages."
          : "Returns an empty list if the channel is offline."}
      </Text>
    </>
  );
}
