import type {
  ScriptLanguageRequest,
  ScriptLanguageResponse,
} from "./script-language";

type Request = ScriptLanguageRequest extends infer R
  ? R extends ScriptLanguageRequest
    ? Omit<R, "id">
    : never
  : never;
/** Scoped to an open editor. A stalled checker never blocks Studio or Live. */
export function createScriptLanguageClient() {
  let worker: Worker | undefined;
  let nextId = 0;
  let disposed = false;
  const pending = new Map<
    number,
    {
      resolve: (response: ScriptLanguageResponse) => void;
      reject: (error: Error) => void;
      timeout: ReturnType<typeof setTimeout>;
    }
  >();
  function stop(message: string) {
    worker?.terminate();
    worker = undefined;
    for (const request of pending.values()) {
      clearTimeout(request.timeout);
      request.reject(new Error(message));
    }
    pending.clear();
  }
  return {
    request(request: Request): Promise<ScriptLanguageResponse> {
      if (disposed)
        return Promise.reject(new Error("TypeScript editor closed"));
      if (pending.size >= 2)
        return Promise.reject(new Error("TypeScript analysis is busy"));
      if (!worker) {
        worker = new Worker(
          new URL("./script-language.worker.ts", import.meta.url),
          { type: "module" },
        );
        worker.onmessage = ({ data }: MessageEvent<ScriptLanguageResponse>) => {
          const request = pending.get(data.id);
          if (!request) return;
          clearTimeout(request.timeout);
          pending.delete(data.id);
          if (data.type === "error") request.reject(new Error(data.message));
          else request.resolve(data);
        };
        worker.onerror = () =>
          stop("TypeScript analysis stopped. Edit the source to retry.");
      }
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, {
          resolve,
          reject,
          timeout: setTimeout(
            () =>
              stop(
                "TypeScript analysis exceeded 5 seconds. Simplify the types and retry.",
              ),
            5000,
          ),
        });
        worker!.postMessage({ ...request, id });
      });
    },
    dispose() {
      disposed = true;
      stop("TypeScript editor closed");
    },
  };
}
