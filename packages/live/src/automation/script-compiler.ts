import { stripTypeScriptTypes } from "node:module";
import { createHash } from "node:crypto";
import type { ScriptArtifact } from "@stream3/contracts";
import { scriptLimits } from "@stream3/contracts/automation-script-limits";
import { RequestError } from "@stream3/workflows/errors";
export function compileScript(source: string): ScriptArtifact {
  if (Buffer.byteLength(source) > scriptLimits.source)
    throw new RequestError("Script exceeds 64 KB", 422);
  try {
    // A function body deliberately excludes static imports and module declarations.
    const code = stripTypeScriptTypes(
      `(async function(ctx) {\n"use strict";\n${source}\n})`,
      { mode: "strip" },
    )
      .trim()
      .replace(/;$/, "");
    if (Buffer.byteLength(code) > scriptLimits.artifact)
      throw new Error("Compiled script exceeds 128 KB");
    return {
      version: 1,
      code,
      digest: createHash("sha256").update(code).digest("hex"),
    };
  } catch (error) {
    throw new RequestError(
      `TypeScript: ${
        error instanceof Error &&
        error.message.includes("outside of module code")
          ? "Build TypeScript modules with stream3 build before submitting a script to Live."
          : error instanceof Error
            ? error.message
            : "Compilation failed"
      }`.slice(0, 2000),
      422,
    );
  }
}
