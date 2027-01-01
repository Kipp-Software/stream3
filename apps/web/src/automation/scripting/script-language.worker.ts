import { developerOperationDeclarations } from "../../../../../packages/contracts/src/developer/developer-operation-declarations";
import {
  createScriptLanguageService,
  type ScriptLanguageRequest,
  type ScriptLanguageResponse,
} from "./script-language";
import { scriptLanguageLibraries } from "./script-language-libs";

const language = createScriptLanguageService(
  scriptLanguageLibraries,
  developerOperationDeclarations,
);
self.onmessage = ({ data }: MessageEvent<ScriptLanguageRequest>) => {
  let response: ScriptLanguageResponse;
  try {
    switch (data.type) {
      case "check":
        response = {
          id: data.id,
          type: "check",
          diagnostics: language.check(data.source),
        };
        break;
      case "complete":
        response = {
          id: data.id,
          type: "complete",
          completions: language.complete(data.source, data.position),
        };
        break;
    }
  } catch (error) {
    response = {
      id: data.id,
      type: "error",
      message:
        error instanceof Error ? error.message : "TypeScript analysis failed",
    };
  }
  self.postMessage(response);
};
