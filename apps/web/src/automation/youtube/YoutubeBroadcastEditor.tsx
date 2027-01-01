import { useRef } from "react";
import {
  youtubeChangesError,
  type AutomationPlatformOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { CheckboxField } from "../../ui/Checkbox";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";

type Operation = Extract<
  AutomationPlatformOperation,
  { type: "youtube-broadcast-update" }
>;

export function YoutubeBroadcastEditor({
  operation: op,
  change,
}: {
  operation: Operation;
  change: (value: Operation) => void;
}) {
  const drafts = useRef({
    title: "",
    categoryId: "",
    description: "",
    tags: [] as readonly string[],
  });
  const error = youtubeChangesError(op, true);
  return (
    <>
      <Field label="Broadcast ID" layout="row" xstyle={automationForm.field}>
        <TemplateInput
          label="Broadcast ID"
          value={op.broadcastId}
          onChange={(broadcastId) => change({ ...op, broadcastId })}
        />
      </Field>
      <Field label="Visibility" layout="row" xstyle={automationForm.field}>
        <Select
          value={op.privacy ?? "keep"}
          options={[
            { value: "keep", label: "Leave unchanged" },
            { value: "private", label: "Private" },
            { value: "unlisted", label: "Unlisted" },
            { value: "public", label: "Public" },
          ]}
          onValueChange={(privacy) => {
            if (privacy === "keep") {
              const { privacy: _privacy, ...rest } = op;
              change(rest);
            } else if (
              privacy === "private" ||
              privacy === "unlisted" ||
              privacy === "public"
            )
              change({ ...op, privacy });
          }}
        />
      </Field>
      {(op.privacy === "public" || op.privacy === "unlisted") && (
        <Text size="small" tone="warning">
          Changing visibility can publish a scheduled broadcast immediately.
        </Text>
      )}
      <Field label="Tags" layout="row" xstyle={automationForm.field}>
        <Select
          value={op.tags?.mode ?? "keep"}
          options={[
            { value: "keep", label: "Leave unchanged" },
            { value: "add", label: "Add" },
            { value: "remove", label: "Remove" },
            { value: "replace", label: "Replace all" },
          ]}
          onValueChange={(mode) => {
            const { tags, ...rest } = op;
            if (tags) drafts.current.tags = tags.values;
            if (mode === "keep") change(rest);
            else if (mode === "add" || mode === "remove" || mode === "replace")
              change({ ...rest, tags: { mode, values: drafts.current.tags } });
          }}
        />
      </Field>
      {op.tags && (
        <Field label="One tag per line">
          <TemplateInput
            label="One tag per line"
            multiline
            value={op.tags.values.join("\n")}
            onChange={(value) =>
              op.tags &&
              change({
                ...op,
                tags: {
                  mode: op.tags.mode,
                  values: value ? value.split("\n") : [],
                },
              })
            }
          />
        </Field>
      )}
      {op.tags?.mode === "replace" && !op.tags.values.length && (
        <Text size="small" tone="warning">
          This removes all tags.
        </Text>
      )}
      {(["title", "description", "categoryId"] as const).map((field) => {
        const label =
          field === "title"
            ? "Title"
            : field === "categoryId"
              ? "Category ID"
              : "Description";
        const value = op[field];
        return (
          <div key={field}>
            <CheckboxField
              label={`Change ${field === "categoryId" ? "category" : field}`}
              checked={value !== undefined}
              onCheckedChange={(checked) => {
                if (value !== undefined) drafts.current[field] = value;
                const { [field]: _previous, ...rest } = op;
                change(
                  checked ? { ...rest, [field]: drafts.current[field] } : rest,
                );
              }}
            />
            {value !== undefined && (
              <Field label={label}>
                <TemplateInput
                  label={label}
                  multiline={field === "description"}
                  maxLength={field === "description" ? 5000 : 2000}
                  value={value}
                  onChange={(value) => change({ ...op, [field]: value })}
                />
              </Field>
            )}
          </div>
        );
      })}
      {op.description === "" && (
        <Text size="small" tone="warning">
          This clears the description.
        </Text>
      )}
      {error && (
        <Text size="small" tone="warning">
          {error}
        </Text>
      )}
    </>
  );
}
