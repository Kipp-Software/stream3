import { CommunityRequestBodySchema } from "../community/requests";
import * as Schema from "effect/Schema";
import * as Issue from "effect/SchemaIssue";
import * as AST from "effect/SchemaAST";
import { automationOperationCatalog } from "../automation/automation-operation-catalog";
import {
  AutomationRuntimeTextSchema,
  AutomationValueSchema,
} from "../automation/automation-value";
import { developerOperationUsesConnection } from "./developer-types";
import type { DeveloperOperationId } from "./developer-operation-ids";
import type { AutomationStep } from "../automation/automation";
import type { DeveloperOperationDescriptor } from "./developer-operation-types";

const wholeStepTypes: Partial<
  Record<DeveloperOperationId, AutomationStep["type"]>
> = {
  "chat.send": "chat",
  "http.request": "http",
  "obs.request": "obs-request",
  "discord.send": "discord",
  "midi.send": "midi",
  "streamlabs-wheel.spin": "streamlabs-wheel",
  "first-words.reset": "first-words-reset",
  "alert.play": "alert",
};
/** Shared by discovery and the runner's single-step admission boundary. */
export const developerWholeStepType = (id: DeveloperOperationId) =>
  wholeStepTypes[id];
/** The public envelope supplies these fields; they are never caller parameters. */
export function developerOperationInputAst(id: DeveloperOperationId): AST.AST {
  const omitted = new Set(
    developerWholeStepType(id) !== undefined
      ? [
          "type",
          "output",
          "enabled",
          "comment",
          "stepId",
          "connectionId",
          "bindings",
        ]
      : ["type"],
  );
  const omit = (ast: AST.AST): AST.AST => {
    if (ast._tag === "Union") return new AST.Union(ast.types.map(omit));
    if (ast._tag !== "Objects")
      throw new Error(`Operation ${id} needs an object input`);
    return new AST.Objects(
      ast.propertySignatures.filter((p) => !omitted.has(String(p.name))),
      ast.indexSignatures,
    );
  };
  return omit(automationOperationCatalog[id].input.ast);
}
// Literal calls share one strict shape in fixtures, Live and the script broker.
// Format only the field path. Effect diagnostics can include private input values.
const inputChecks = new Map<
  DeveloperOperationId,
  (input: unknown) => string | undefined
>();
const inputIssues = Issue.makeFormatterStandardSchemaV1();
export function developerOperationInputError(
  id: DeveloperOperationId,
  input: unknown,
): string | undefined {
  let check = inputChecks.get(id);
  if (!check) {
    const decode = Schema.decodeUnknownSync(
      Schema.make<Schema.Codec<unknown, unknown>>(
        developerOperationInputAst(id),
      ),
      { onExcessProperty: "error" },
    );
    check = (value) => {
      try {
        decode(value);
      } catch (error) {
        if (!Schema.isSchemaError(error)) throw error;
        const issues = inputIssues(error.issue).issues;
        const issue =
          issues.find((x) => x.message === "Expected no excess property") ??
          issues.find((x) => x.path?.length);
        const path = issue?.path
          ?.map((key) =>
            typeof key === "number"
              ? String(key)
              : typeof key === "string" &&
                  /^[A-Za-z_][A-Za-z0-9_-]{0,99}$/.test(key)
                ? key
                : "?",
          )
          .join(".");
        return (
          "Invalid operation input for " +
          id +
          (path ? " at " + path : "") +
          (issue?.message === "Expected no excess property"
            ? ". Unknown field."
            : ". Check required fields and value types.")
        );
      }
    };
    inputChecks.set(id, check);
  }
  return check(input);
}

export function developerOperationInputFields(
  id: DeveloperOperationId,
): readonly string[] {
  const fields = new Set<string>();
  const visit = (ast: AST.AST) => {
    if (ast._tag === "Union") ast.types.forEach(visit);
    else if (ast._tag === "Objects")
      for (const property of ast.propertySignatures)
        if (
          (AST.isUnion(property.type)
            ? property.type.types
            : [property.type]
          ).some((t) => t._tag !== "Never" && t._tag !== "Undefined")
        )
          fields.add(String(property.name));
  };
  visit(developerOperationInputAst(id));
  return [...fields];
}
export function developerOperationOutputAst(id: DeveloperOperationId): AST.AST {
  const output = automationOperationCatalog[id].output;
  if (id.startsWith("calculate.")) return Schema.Struct({ value: output }).ast;
  return output.ast._tag === "Void" ? Schema.Struct({}).ast : output.ast;
}
/** Structural discovery does not replace the owner's semantic validation. */
function jsonAst(ast: AST.AST): AST.AST {
  switch (ast._tag) {
    case "Declaration": {
      if (ast.run === AutomationRuntimeTextSchema.ast.run)
        return new AST.String(undefined, undefined, undefined, ast.context);
      if (
        ast.run === AutomationValueSchema.ast.run ||
        ast.run === CommunityRequestBodySchema.ast.run
      )
        return Schema.Json.ast;
      throw new Error(
        "Public catalog declaration requires a JSON representation",
      );
    }
    case "Number":
      return new AST.Number(
        ast.annotations,
        [Schema.isFinite(), ...(ast.checks ?? [])],
        undefined,
        ast.context,
      );
    case "Undefined":
      return Schema.Never.ast;
    case "Objects":
      return new AST.Objects(
        ast.propertySignatures.map(
          (p) => new AST.PropertySignature(p.name, jsonAst(p.type)),
        ),
        ast.indexSignatures.map(
          (p) => new AST.IndexSignature(p.parameter, jsonAst(p.type)),
        ),
        ast.annotations,
        ast.checks,
        undefined,
        ast.context,
      );
    case "Arrays":
      return new AST.Arrays(
        ast.isMutable,
        ast.elements.map(jsonAst),
        ast.rest.map(jsonAst),
        ast.annotations,
        ast.checks,
        undefined,
        ast.context,
      );
    case "Union":
      return new AST.Union(
        ast.types.map(jsonAst),
        ast.options,
        ast.annotations,
        ast.checks,
        undefined,
        ast.context,
      );
    case "Suspend":
      return new AST.Suspend(
        () => jsonAst(ast.thunk()),
        ast.annotations,
        undefined,
        undefined,
        ast.context,
      );
    default:
      return ast;
  }
}
function jsonSchema(ast: AST.AST): Record<string, unknown> {
  const doc = Schema.toJsonSchemaDocument(Schema.make(jsonAst(ast)));
  return {
    ...doc.schema,
    ...(Object.keys(doc.definitions).length ? { $defs: doc.definitions } : {}),
  };
}
export function describeDeveloperOperation(
  id: DeveloperOperationId,
): DeveloperOperationDescriptor {
  return {
    id,
    inputSchema: jsonSchema(developerOperationInputAst(id)),
    outputSchema: jsonSchema(developerOperationOutputAst(id)),
    policy: automationOperationCatalog[id].policy,
    connectionRequired: developerOperationUsesConnection(id),
  };
}
