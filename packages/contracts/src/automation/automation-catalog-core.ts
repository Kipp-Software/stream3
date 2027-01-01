import type { AST } from "effect/SchemaAST";
import * as Schema from "effect/Schema";

/** A closed, schema-derived catalog. Entries are data; runtimes and UI bind separately. */
export function defineCatalog<const Entries extends Record<string, unknown>>(
  entries: Entries,
): Readonly<Entries> {
  return Object.freeze(entries);
}

/** Bind metadata/handlers exhaustively without widening any entry's contract. */
export function extendCatalog<
  const Entries extends Record<string, object>,
  const Extension extends { [K in keyof Entries]: object },
>(entries: Entries, extension: Extension) {
  return Object.freeze(
    Object.fromEntries(
      Object.keys(entries).map((id) => [
        id,
        { ...entries[id], ...extension[id] },
      ]),
    ),
  ) as { readonly [K in keyof Entries]: Entries[K] & Extension[K] };
}

export type VariantHandlers<Value extends { type: string }, Context, Result> = {
  [Kind in Value["type"]]: (
    value: Extract<Value, { type: Kind }>,
    context: Context,
  ) => Result;
};

/** The only erased dispatch boundary: the discriminant selects its own handler. */
export function dispatchVariant<
  Value extends { type: string },
  Context,
  Result,
>(
  handlers: VariantHandlers<Value, Context, Result>,
  value: Value,
  context: Context,
): Result {
  const handler = handlers[value.type as Value["type"]] as (
    value: Value,
    context: Context,
  ) => Result;
  return handler(value, context);
}

export function catalogSchema<const Entries extends Record<string, Schema.Top>>(
  entries: Entries,
) {
  return Schema.Union(Object.values(entries) as Entries[keyof Entries][]);
}

export type CatalogInput<
  C extends Record<string, { input: Schema.Top }>,
  K extends keyof C,
> = C[K]["input"]["Type"];
export type CatalogOutput<
  C extends Record<string, { output: Schema.Top }>,
  K extends keyof C,
> = C[K]["output"]["Type"];

export type OperationPolicy = {
  effect: "read" | "write" | "local";
  /** A lost acknowledgement is not permission to repeat a write. */
  retry: "never" | "safe";
};
export function defineOperation<
  const Input extends Schema.Top,
  const Output extends Schema.Top,
>(definition: { input: Input; output: Output; policy: OperationPolicy }) {
  return Object.freeze(definition);
}

/** Correlates names, parameters and results for SDK and host implementations. */
export type OperationInvoker<
  C extends Record<string, { input: Schema.Top; output: Schema.Top }>,
> = <K extends keyof C>(
  id: K,
  input: CatalogInput<C, K>,
) => Promise<CatalogOutput<C, K>>;

/** A single join preserves each entry's schema instead of widening to Schema.Top. */
export function bindCatalog<
  const Inputs extends Record<string, Schema.Top>,
  const Definitions extends { [K in keyof Inputs]: object },
>(inputs: Inputs, definitions: Definitions) {
  const entries = Object.fromEntries(
    Object.keys(inputs).map((id) => [
      id,
      { ...definitions[id], input: inputs[id] },
    ]),
  ) as {
    readonly [K in keyof Inputs]: Definitions[K] & {
      readonly input: Inputs[K];
    };
  };
  return Object.freeze(entries);
}

export function catalogProperty<
  const Entries extends Record<string, object>,
  const Key extends keyof Entries[keyof Entries],
>(entries: Entries, key: Key) {
  return Object.fromEntries(
    Object.keys(entries).map((id) => [id, entries[id as keyof Entries][key]]),
  ) as { readonly [K in keyof Entries]: Entries[K][Key] };
}
export function catalogInputs<
  const Entries extends Record<string, { input: Schema.Top }>,
>(entries: Entries) {
  return catalogProperty(entries, "input");
}

export function namespaceCatalog<
  const Prefix extends string,
  const Entries extends Record<string, unknown>,
>(prefix: Prefix, entries: Entries) {
  return Object.fromEntries(
    Object.entries(entries).map(([id, entry]) => [`${prefix}.${id}`, entry]),
  ) as {
    readonly [K in keyof Entries & string as `${Prefix}.${K}`]: Entries[K];
  };
}

/** Field discovery follows the declared schema, including all acknowledged result variants. */
export function schemaFieldNames(schema: Schema.Constraint): string[] {
  const names = new Set<string>();
  const visit = (ast: AST) => {
    if (ast._tag === "Objects")
      for (const field of ast.propertySignatures) {
        if (typeof field.name === "string") names.add(field.name);
      }
    else if (ast._tag === "Union")
      for (const member of ast.types) visit(member);
  };
  visit(schema.ast);
  return [...names];
}

/** Apply semantic validation to every entry so union and direct SDK decoding agree. */
export function checkCatalog<const Inputs extends Record<string, Schema.Top>>(
  inputs: Inputs,
  check: (value: Inputs[keyof Inputs]["Type"]) => boolean | string | undefined,
) {
  return Object.fromEntries(
    Object.entries(inputs).map(([id, input]) => [
      id,
      input.check(Schema.makeFilter(check)),
    ]),
  ) as Inputs;
}

/** Enumerate a literal field across schema variants, e.g. an operation's supported providers. */
export function catalogLiteralField<
  const Catalog extends Record<string, Schema.Top>,
  const Field extends string,
>(catalog: Catalog, field: Field) {
  const values = (schema: Schema.Top) => {
    const literals = new Set<string>();
    const literal = (ast: AST) => {
      if (ast._tag === "Literal" && typeof ast.literal === "string")
        literals.add(ast.literal);
      else if (ast._tag === "Union") ast.types.forEach(literal);
    };
    const visit = (ast: AST) => {
      if (ast._tag === "Union") ast.types.forEach(visit);
      else if (ast._tag === "Objects")
        for (const property of ast.propertySignatures)
          if (property.name === field) literal(property.type);
    };
    visit(schema.ast);
    return [...literals];
  };
  return Object.fromEntries(
    Object.entries(catalog).map(([id, schema]) => [id, values(schema)]),
  ) as unknown as {
    readonly [K in keyof Catalog]: readonly (Catalog[K]["Type"] extends Record<
      Field,
      infer Value
    >
      ? Extract<Value, string>
      : never)[];
  };
}
