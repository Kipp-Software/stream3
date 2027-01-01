import * as Schema from "effect/Schema";
import { EngineRequestError } from "./client.ts";
import {
  AutomationRuntimeFieldsSchema,
  obsReviewedRequests,
  ResolvedAutomationObsRequestSchema,
  isCustomObsRequest,
  type AutomationObsRequest,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import { ObsAutomationError } from "./automation-command.ts";
import type { ObsRequests } from "./client.ts";

const text = Schema.String.check(Schema.isMaxLength(2000));
const uuid = Schema.optional(
  Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
);
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const scenes = Schema.Struct({
  currentProgramSceneName: text,
  currentPreviewSceneName: Schema.NullOr(text),
  currentProgramSceneUuid: uuid,
  currentPreviewSceneUuid: uuid,
  scenes: Schema.Array(
    Schema.Struct({ sceneIndex: integer, sceneName: text, sceneUuid: uuid }),
  ).check(Schema.isMaxLength(100)),
});
const items = Schema.Struct({
  sceneItems: Schema.Array(
    Schema.Struct({
      sceneItemId: integer,
      sceneItemIndex: integer,
      sourceName: text,
      sourceUuid: uuid,
      sceneItemEnabled: Schema.Boolean,
      sceneItemLocked: Schema.Boolean,
    }),
  ).check(Schema.isMaxLength(100)),
});
function publicResult(
  request: AutomationObsRequest,
  value: unknown,
): AutomationRuntimeFields {
  const data =
    request.requestType === "GetStudioModeEnabled"
      ? Schema.decodeUnknownSync(
          Schema.Struct({ studioModeEnabled: Schema.Boolean }),
        )(value)
      : request.requestType === "GetSceneList"
        ? Schema.decodeUnknownSync(scenes)(value)
        : Schema.decodeUnknownSync(items)(value);
  // Decode the selected projection to enforce the shared aggregate/depth/node limits.
  return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)({ data });
}
/** Finite reviewed protocol requests; lifetime/socket ownership remains in ObsController/ObsClient. */
export async function executeReviewedObsRequest(
  client: ObsRequests,
  request: AutomationObsRequest,
  checkConnection: () => void,
  cancellation?: AbortSignal,
): Promise<AutomationRuntimeFields> {
  const checked = Schema.decodeUnknownSync(ResolvedAutomationObsRequestSchema)(
    request,
  );
  if (isCustomObsRequest(checked))
    throw new Error("Use the custom production request owner.");
  const mutation = obsReviewedRequests[checked.requestType].kind === "write";
  const deadline = new AbortController();
  const timer = setTimeout(
    () => deadline.abort(new Error("Production request deadline exceeded")),
    8000,
  );
  const signal = AbortSignal.any([
    deadline.signal,
    ...(cancellation ? [cancellation] : []),
  ]);
  let attempted = false;
  let acknowledged = false;
  let rejected = false;
  let abort!: () => void;
  try {
    signal.throwIfAborted();
    checkConnection();
    const pending = client
      .call(checked.requestType, checked.data, () => {
        signal.throwIfAborted();
        checkConnection();
        attempted = true;
      })
      .then(
        (value) => {
          acknowledged = true;
          return value;
        },
        (error: unknown) => {
          rejected =
            error instanceof EngineRequestError &&
            error.code >= 200 &&
            error.code < 1000;
          throw error;
        },
      );
    const interrupted = new Promise<never>((_resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
    const value = await Promise.race([pending, interrupted]);
    if (mutation) return { acknowledged: true };
    signal.throwIfAborted();
    checkConnection();
    try {
      return publicResult(checked, value);
    } catch {
      throw new ObsAutomationError(
        "failure",
        "The production engine returned an unavailable or oversized result. No result was stored.",
      );
    }
  } catch (error) {
    if (mutation && acknowledged) return { acknowledged: true };
    if (error instanceof ObsAutomationError) throw error;
    if (
      rejected ||
      (error instanceof EngineRequestError &&
        error.code >= 200 &&
        error.code < 1000)
    )
      throw new ObsAutomationError(
        "failure",
        "The production engine rejected the selected request. Check its target and supported parameters.",
      );
    throw new ObsAutomationError(
      mutation && attempted ? "unknown" : "failure",
      mutation && attempted
        ? "The production engine did not confirm the request. Check the production engine before retrying."
        : signal.aborted
          ? "Production request cancelled."
          : "Production request is unavailable. Check the connection and selected request.",
    );
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
  }
}
