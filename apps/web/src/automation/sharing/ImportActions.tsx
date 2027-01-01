import { useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Upload, FileUp } from "lucide-react";
import {
  parseAutomationBundle,
  automationImportBytes,
  automationImportSelection,
  automationImportConflicts,
  type AutomationDraft,
  type AutomationImportMode,
  type ApiInput,
} from "@stream3/contracts";
import { Field, Input, Textarea } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { ActionSelection } from "./ActionSelection";
import { Select } from "../../ui/Select";
import { sharingStyles } from "./sharing.styles";
const maxBytes = automationImportBytes;
export function ImportActions({
  text,
  change,
  disabled,
  importBundle,
  drafts = [],
}: {
  text: string;
  change: (text: string) => void;
  disabled: boolean;
  drafts?: readonly AutomationDraft[];
  importBundle: (bundle: ApiInput<"/api/automation-drafts/import">) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState("");
  const [selection, setSelection] = useState<{
    text: string;
    ids: string[];
  } | null>(null);
  const [mode, setMode] = useState<AutomationImportMode>("copy");
  const parsed = useMemo(() => {
    if (!text.trim()) return { status: "empty" } as const;
    try {
      if (new TextEncoder().encode(text).length > maxBytes)
        throw new Error("Use an action package up to 2 MB.");
      return {
        status: "ready",
        bundle: parseAutomationBundle(JSON.parse(text)),
      } as const;
    } catch (error) {
      return {
        status: "invalid",
        message:
          error instanceof Error &&
          error.message === "Use an action package up to 2 MB."
            ? error.message
            : "Enter a valid stream3 action package. Streamer.bot import codes use a different format.",
      } as const;
    }
  }, [text]);
  const ids = useMemo(
    () =>
      parsed.status === "ready"
        ? selection?.text === text
          ? selection.ids
          : parsed.bundle.definitions.map((item) => item.id)
        : [],
    [parsed, selection, text],
  );
  const preview = useMemo(() => {
    if (parsed.status !== "ready") return null;
    try {
      const definitions = automationImportSelection(
        parsed.bundle.definitions,
        ids,
      );
      return {
        status: "ready",
        definitions,
        conflicts: automationImportConflicts(definitions, drafts),
      } as const;
    } catch (error) {
      return {
        status: "invalid",
        message: error instanceof Error ? error.message : "Invalid selection.",
      } as const;
    }
  }, [parsed, ids, drafts]);
  async function read(file: File) {
    setFileError("");
    try {
      if (file.size > maxBytes)
        throw new Error("Use an action package up to 2 MB.");
      change(await file.text());
    } catch (error) {
      setFileError(
        error instanceof Error ? error.message : "Could not read package.",
      );
    }
  }
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (!disabled && event.dataTransfer.files[0])
          void read(event.dataTransfer.files[0]);
      }}
    >
      <div {...stylex.props(sharingStyles.group)}>
        <div {...stylex.props(sharingStyles.toolbar)}>
          <Button
            size="small"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            <FileUp size={13} />
            Choose file
          </Button>
          <Text size="small" tone="muted">
            Drop a stream3 package here or paste JSON.
          </Text>
        </div>
        <Input
          type="file"
          ref={input}
          hidden
          accept=".json,application/json"
          aria-label="Import action file"
          disabled={disabled}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void read(file);
          }}
        />
        {fileError && (
          <Text role="alert" tone="danger">
            {fileError}
          </Text>
        )}
        <Field
          label="Package JSON"
          error={parsed.status === "invalid" ? parsed.message : undefined}
        >
          <Textarea
            rows={parsed.status === "ready" ? 3 : 8}
            value={text}
            disabled={disabled}
            placeholder="Paste an exported action package…"
            onChange={(event) => change(event.target.value)}
          />
        </Field>
        {parsed.status === "ready" && (
          <>
            {parsed.bundle.metadata && (
              <div {...stylex.props(sharingStyles.content)}>
                <Text>{parsed.bundle.metadata.name}</Text>
                <Text size="small" tone="muted">
                  {parsed.bundle.metadata.author}
                  {parsed.bundle.metadata.version
                    ? ` / ${parsed.bundle.metadata.version}`
                    : ""}
                </Text>
                <Text size="small" tone="muted">
                  {parsed.bundle.metadata.description}
                </Text>
              </div>
            )}
            <ActionSelection
              definitions={parsed.bundle.definitions}
              drafts={drafts}
              disabled={disabled}
              value={ids}
              onValueChange={(ids) => setSelection({ text, ids })}
            />
            <Field label="Existing action IDs" layout="row">
              <Select
                value={mode}
                disabled={disabled}
                options={[
                  { value: "copy", label: "Create copies" },
                  { value: "skip", label: "Keep existing" },
                  { value: "replace", label: "Replace drafts" },
                ]}
                onValueChange={(value) => {
                  if (
                    value === "copy" ||
                    value === "skip" ||
                    value === "replace"
                  )
                    setMode(value);
                }}
              />
            </Field>
            {preview?.status === "invalid" && (
              <Text role="alert" tone="danger">
                {preview.message}
              </Text>
            )}
            {preview?.status === "ready" && (
              <Text as="output" size="small" tone="muted">
                {preview.definitions.length} selected /{" "}
                {preview.conflicts.length} existing.{" "}
                {mode === "replace"
                  ? "Selected matching drafts will be replaced."
                  : mode === "skip"
                    ? "Matching drafts stay unchanged."
                    : "New IDs keep existing actions unchanged."}
              </Text>
            )}
          </>
        )}
        <div {...stylex.props(sharingStyles.toolbar)}>
          <Button
            size="small"
            disabled={disabled || preview?.status !== "ready"}
            onClick={() => {
              if (parsed.status === "ready" && preview?.status === "ready")
                importBundle({
                  ...parsed.bundle,
                  selection: ids,
                  duplicates: mode,
                  expectedRevisions: Object.fromEntries(
                    drafts.map((draft) => [
                      draft.definition.id,
                      draft.revision,
                    ]),
                  ),
                });
            }}
          >
            <Upload size={13} />
            Import selected
          </Button>
          <Text size="small" tone="muted">
            Imports are saved to live. New actions start disabled.
          </Text>
        </div>
      </div>
    </div>
  );
}
