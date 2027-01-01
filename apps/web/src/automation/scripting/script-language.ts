import { developerOperationIds } from "../../../../../packages/contracts/src/developer/developer-operation-ids";
import { guestDeclarations } from "../../../../../packages/contracts/src/community/guest";
import { scriptLimits } from "../../../../../packages/contracts/src/automation/automation-script-limits";
import ts from "typescript-language-service";

export type ScriptDiagnostic = {
  from: number;
  to: number;
  message: string;
};
export type ScriptCompletion = {
  label: string;
  type: "function" | "variable" | "property" | "keyword" | "text";
  detail: string;
  from: number;
  to: number;
};
export type ScriptLanguageRequest =
  | { id: number; type: "check"; source: string }
  | { id: number; type: "complete"; source: string; position: number };
export type ScriptLanguageResponse =
  | { id: number; type: "check"; diagnostics: ScriptDiagnostic[] }
  | { id: number; type: "complete"; completions: ScriptCompletion[] }
  | { id: number; type: "error"; message: string };

const filename = "/automation.ts";
const prefix =
  "async function action(ctx: ScriptContext): Promise<ScriptResult> {\n";
/** One editor owns one service; only in-memory guest files are visible to it. */
export function createScriptLanguageService(
  libraries: Readonly<Record<string, string>>,
  operationDeclarations: string,
) {
  const files: Record<string, string> = {
    ...libraries,
    "/context.d.ts": operationDeclarations + "\n" + guestDeclarations,
    [filename]: prefix + "\n}",
  };
  let version = 0;
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.None,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    }),
    getScriptFileNames: () => [filename, "/context.d.ts"],
    getScriptVersion: (name) => (name === filename ? String(version) : "0"),
    getScriptSnapshot: (name) =>
      files[name] === undefined
        ? undefined
        : ts.ScriptSnapshot.fromString(files[name]),
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "/lib.es2023.d.ts",
    fileExists: (name) => files[name] !== undefined,
    readFile: (name) => files[name],
    readDirectory: () => [],
  });
  function update(source: string) {
    if (new TextEncoder().encode(source).byteLength > scriptLimits.source)
      throw new Error("Script exceeds 64 KB");
    const wrapped = prefix + source + "\n}";
    if (files[filename] !== wrapped) {
      files[filename] = wrapped;
      version++;
    }
  }
  return {
    check(source: string): ScriptDiagnostic[] {
      update(source);
      return [
        ...service.getSyntacticDiagnostics(filename),
        ...service.getSemanticDiagnostics(filename),
      ]
        .filter(
          (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
        )
        .slice(0, 50)
        .map((diagnostic) => {
          const from = Math.max(
            0,
            Math.min(
              source.length,
              (diagnostic.start ?? prefix.length) - prefix.length,
            ),
          );
          return {
            from,
            to: Math.min(
              source.length,
              from + Math.max(1, diagnostic.length ?? 1),
            ),
            message: ts.flattenDiagnosticMessageText(
              diagnostic.messageText,
              "\n",
            ),
          };
        });
    },
    complete(source: string, position: number): ScriptCompletion[] {
      update(source);
      const offset = prefix.length + position;
      const completions = service.getCompletionsAtPosition(filename, offset, {
        includeCompletionsForModuleExports: false,
        includeCompletionsWithInsertText: false,
      });
      // CodeMirror filters locally. Keep the complete operation union available
      // even when TypeScript returns the matching prefix late in the list.
      const limit = Math.max(400, developerOperationIds.length);
      return (completions?.entries ?? []).slice(0, limit).map((entry) => {
        const span =
          entry.replacementSpan ?? completions?.optionalReplacementSpan;
        const from = span
          ? span.start - prefix.length
          : position -
            (source.slice(0, position).match(/[\w$]*$/)?.[0].length ?? 0);
        return {
          label: entry.name,
          type:
            entry.kind === ts.ScriptElementKind.memberFunctionElement ||
            entry.kind === ts.ScriptElementKind.functionElement
              ? "function"
              : entry.kind === ts.ScriptElementKind.memberVariableElement
                ? "property"
                : entry.kind === ts.ScriptElementKind.keyword
                  ? "keyword"
                  : entry.kind === ts.ScriptElementKind.string
                    ? "text"
                    : "variable",
          detail: entry.kind,
          from: Math.max(0, from),
          to: span ? span.start + span.length - prefix.length : position,
        };
      });
    },
    dispose: () => service.dispose(),
  };
}
