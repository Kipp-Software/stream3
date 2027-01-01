import * as Schema from "effect/Schema";
import {
  parseExpression,
  validateImageSource,
  type Overlay,
  type OverlayLayer,
} from "@stream3/contracts";
import { variableBindingPatch } from "./variable-builder";

export const FieldInputSchema = Schema.Struct({
  layerId: Schema.String.check(Schema.isMaxLength(100)),
  path: Schema.Literals(["expression", "source"]),
  raw: Schema.String.check(Schema.isMaxLength(4096)),
  // A legacy partial expression may be the only place a goal's target exists.
  target: Schema.optional(
    Schema.Number.check(
      Schema.isGreaterThan(0),
      Schema.isLessThanOrEqualTo(1_000_000_000),
    ),
  ),
  baseRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
type Input = typeof FieldInputSchema.Type;
export type FieldInput = Input & { diagnostic: string | null };
export type FieldSession = {
  input?: FieldInput;
  change: (path: Input["path"], raw: string) => void;
  finish: () => void;
  discard: () => void;
};

export function fieldValue(layer: OverlayLayer, path: Input["path"]) {
  if (
    path === "expression" &&
    (layer.kind === "text" || layer.kind === "progress")
  )
    return layer.binding?.expression ?? "";
  if (path === "source" && (layer.kind === "image" || layer.kind === "alert"))
    return layer.source ?? "";
  return undefined;
}

// Recompute diagnostics from untrusted recovery text before it can affect a layer.
export function checkField(input: Input): FieldInput {
  let diagnostic: string | null = null;
  try {
    if (input.path === "source") validateImageSource(input.raw);
    else if (input.raw.trim()) parseExpression(input.raw);
  } catch (error) {
    diagnostic = error instanceof Error ? error.message : "Invalid value";
  }
  return { ...input, diagnostic };
}

export function previewFields(
  document: Overlay,
  fields: readonly FieldInput[],
): Overlay {
  if (!fields.some((field) => !field.diagnostic)) return document;
  const layers = document.layers.map((layer) => {
    const input = fields.find((entry) => entry.layerId === layer.id);
    if (
      !input ||
      input.diagnostic ||
      fieldValue(layer, input.path) === undefined
    )
      return layer;
    if (input.path === "source") return { ...layer, source: input.raw };
    if (layer.kind === "progress" || layer.kind === "text")
      return {
        ...layer,
        ...variableBindingPatch(layer, input.raw, input.target),
      };
    return layer;
  });
  return { ...document, layers };
}

/** Old drafts could put partial text in the document. Move only supported fields
 * back to inert input, then validate the entire repaired document normally. */
export function restoreFieldInputs(
  document: Overlay,
  fallback: Overlay,
  revision: number,
) {
  const fields: FieldInput[] = [];
  const layers = document.layers.map((layer) => {
    const path = layer.binding ? "expression" : "source";
    const raw = fieldValue(layer, path);
    if (!raw) return layer;
    const input = checkField({
      layerId: layer.id,
      path,
      raw,
      baseRevision: revision,
    });
    if (!input.diagnostic) return layer;
    // Never reinterpret an unsafe saved URL as an ordinary incomplete URL.
    if (
      raw.length > (path === "source" ? 4096 : 500) ||
      (path === "source" &&
        /^[a-z][a-z\d+.-]*:/i.test(raw.trim()) &&
        !/^https?:/i.test(raw.trim()))
    )
      throw new Error(input.diagnostic);
    const saved = fallback.layers.find(
      (entry) => entry.id === layer.id && entry.kind === layer.kind,
    );
    if (layer.kind === "progress" || layer.kind === "text") {
      const target = layer.binding?.target;
      if (saved?.binding) {
        fields.push(input);
        return { ...layer, binding: { ...saved.binding, target } };
      }
      fields.push(
        checkField(
          Schema.decodeUnknownSync(FieldInputSchema)({ ...input, target }),
        ),
      );
      return { ...layer, binding: undefined };
    }
    fields.push(input);
    return { ...layer, source: saved?.source };
  });
  return { fields, document: { ...document, layers } };
}
