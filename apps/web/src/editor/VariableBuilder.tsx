import * as stylex from "@stylexjs/stylex";
import { TokenButton, TokenList } from "../ui/TokenButton";
import { Text } from "../ui/Text";
import { space, type } from "../ui/tokens.stylex";
import type { FieldSession } from "./field-input";
import { Button } from "../ui/Button";
import { useEffect, useId, useRef } from "react";
import {
  defaultVariables,
  resolveBinding,
  type MetricsSnapshot,
  type OverlayLayer,
} from "@stream3/contracts";
import { insertExpressionToken } from "./variable-builder";
import { ReferenceEditor, type ReferenceEditorHandle } from "./ReferenceEditor";
import { referenceCatalog } from "./reference-editing";

export function VariableBuilder({
  layer,
  fields,
  reviewField,
  snapshot,
  disabled = false,
}: {
  layer: OverlayLayer;
  fields?: FieldSession;
  reviewField?: boolean;
  snapshot?: MetricsSnapshot;
  disabled?: boolean;
}) {
  const errorId = useId();
  const input = useRef<ReferenceEditorHandle>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  const expression = fields?.input?.raw ?? layer.binding?.expression ?? "";
  const change = (text: string) => fields?.change("expression", text);
  useEffect(() => {
    if (reviewField) input.current?.focus();
  }, [reviewField]);
  const definitions = snapshot?.definitions ?? defaultVariables;
  const value = expression.trim()
    ? resolveBinding(
        expression,
        snapshot?.variables ?? {},
        snapshot?.metrics ?? {},
      )
    : null;
  const error =
    value?.error ??
    (layer.kind === "progress" &&
    value?.value != null &&
    typeof value.value !== "number"
      ? "Progress bars require a numeric value"
      : null);
  const insert = (token: string) => {
    const next = insertExpressionToken(
      expression,
      token,
      selection.current?.start,
      selection.current?.end,
    );
    if (next.text.length > 500) return;
    change(next.text);
    selection.current = { start: next.cursor, end: next.cursor };
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(next.cursor, next.cursor);
    });
  };
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.field)}>
        <Text size="small">Expression</Text>
        <ReferenceEditor
          ref={input}
          label="Layer variable expression"
          describedBy={error ? errorId : undefined}
          value={expression}
          disabled={disabled}
          maxLength={500}
          allowEmpty
          placeholder="Choose variables…"
          references={referenceCatalog(snapshot, definitions)}
          onSelectionChange={(range) => {
            selection.current = range;
          }}
          onChange={change}
          onCommit={fields?.finish}
        />
      </div>
      <TokenList label="Expression operators">
        {[
          ["+", "Add"],
          ["-", "Subtract"],
          ["*", "Multiply"],
          ["/", "Divide"],
          ["(", "Open parenthesis"],
          [")", "Close parenthesis"],
        ].map(([token, label]) => (
          <TokenButton
            key={token}
            operator
            disabled={disabled}
            type="button"
            title={label}
            aria-label={label}
            onClick={() => insert(token)}
          >
            {token === "*"
              ? "×"
              : token === "/"
                ? "÷"
                : token === "-"
                  ? "−"
                  : token}
          </TokenButton>
        ))}
      </TokenList>
      {error ? (
        <Text
          as="p"
          size="caption"
          tone="danger"
          xstyle={styles.note}
          id={errorId}
          role="alert"
        >
          {error}
        </Text>
      ) : (
        layer.kind === "text" &&
        value && (
          <div {...stylex.props(styles.result)}>
            <span>Current</span>
            <output title={value.status} {...stylex.props(styles.output)}>
              {value.value == null ? "—" : String(value.value)}
            </output>
          </div>
        )
      )}
      {fields?.input?.diagnostic && (
        <Button
          variant="quiet"
          size="small"
          type="button"
          onClick={fields.discard}
        >
          Discard expression edit
        </Button>
      )}
      {definitions.length > 0 && (
        <div>
          <Text size="small">Variables</Text>
          <TokenList label="Expression variables">
            {definitions.map((variable) => (
              <TokenButton
                key={variable.name}
                disabled={disabled}
                type="button"
                title={`${variable.name} = ${variable.expression}`}
                aria-label={`Add variable ${variable.name}`}
                onClick={() => insert(variable.name)}
              >
                {variable.name}
              </TokenButton>
            ))}
          </TokenList>
        </div>
      )}
    </div>
  );
}

const styles = stylex.create({
  root: { display: "grid", gap: space.md },
  field: { display: "grid", gap: space.xs },
  result: {
    display: "grid",
    gridTemplateColumns: "66px minmax(0, 1fr)",
    gap: space.md,
    alignItems: "center",
    fontSize: type.label,
  },
  output: { overflowWrap: "anywhere", textAlign: "right" },
  note: { marginBlock: 0, marginInline: 0 },
});
