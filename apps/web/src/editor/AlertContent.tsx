import type { LayerPatch } from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import { TokenButton, TokenList } from "../ui/TokenButton";
import { Section } from "../ui/Section";
import { Text } from "../ui/Text";
import { space } from "../ui/tokens.stylex";
import { useRef } from "react";
import {
  alertFields,
  defaultVariables,
  type LayerOf,
  type MetricsSnapshot,
} from "@stream3/contracts";
import { ReferenceEditor, type ReferenceEditorHandle } from "./ReferenceEditor";
import { referenceCatalog } from "./reference-editing";

export function AlertContent({
  layer,
  edit,
  metrics,
  disabled = false,
}: {
  layer: LayerOf<"alert">;
  edit: (patch: LayerPatch<"alert">) => void;
  metrics?: MetricsSnapshot;
  disabled?: boolean;
}) {
  const textarea = useRef<ReferenceEditorHandle>(null);
  const fields = alertFields(layer.alert ?? { event: "all" }, metrics);
  const variables = fields.map((field) => field.name);
  const insert = (variable: string) => {
    const input = textarea.current;
    const start = input?.getSelection().start ?? layer.text.length;
    const end = input?.getSelection().end ?? start;
    const token = `{${variable}}`;
    const text = layer.text.slice(0, start) + token + layer.text.slice(end);
    if (text.length > 2000) return;
    edit({ text });
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + token.length, start + token.length);
    });
  };
  const fieldButton = (variable: string) => (
    <TokenButton
      key={variable}
      type="button"
      disabled={disabled}
      title={fields.find((field) => field.name === variable)?.label}
      aria-label={`Insert {${variable}}`}
      onClick={() => insert(variable)}
    >{`{${variable}}`}</TokenButton>
  );
  return (
    <div {...stylex.props(styles.root)}>
      <Text size="small">Content variables</Text>
      <TokenList label="Available alert variables">
        {variables.slice(0, 6).map(fieldButton)}
      </TokenList>
      {variables.length > 6 && (
        <Section
          title="More fields"
          hint={String(variables.length - 6)}
          open={false}
        >
          <TokenList label="More alert variables">
            {variables.slice(6).map(fieldButton)}
          </TokenList>
        </Section>
      )}
      <div {...stylex.props(styles.field)}>
        <Text size="small">Content</Text>
        <ReferenceEditor
          ref={textarea}
          label="Layer text"
          value={layer.text}
          disabled={disabled}
          maxLength={2000}
          mode="template"
          multiline
          references={referenceCatalog(
            metrics,
            metrics?.definitions ?? defaultVariables,
            variables,
          ).map((reference) => {
            const field = fields.find(
              (field) =>
                reference.kind === "local" && field.name === reference.name,
            );
            return field
              ? {
                  ...reference,
                  detail: `${field.label} | ${field.type}${field.optional ? " | optional" : ""}${field.example != null ? ` | ${field.example}` : ""}`,
                }
              : reference;
          })}
          onChange={(text) => edit({ text })}
          placeholder="Write something…"
        />
      </div>
      <Text as="p" size="caption" tone="muted" xstyle={styles.note}>
        Optional fields may be absent. Use{" "}
        {variables.includes("message")
          ? "{message|Thanks for the support!}"
          : `{${fields.find((field) => field.optional)?.name ?? "name"}|—}`}{" "}
        to provide fallback text.
      </Text>
    </div>
  );
}

const styles = stylex.create({
  root: { display: "grid", gap: space.sm, paddingBlock: space.xs },
  field: { position: "relative", display: "grid", gap: space.xs },
  note: { marginBlock: 0, marginInline: 0 },
});
