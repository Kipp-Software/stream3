import type { ApiPath } from "../infrastructure/protocol";

type RemoteMethod = "GET" | "POST";

/** Public relay surface. Administration remains local even with a desktop token. */
const remoteRoutes = {
  "/api/remote/state": ["GET", "POST"],
  "/api/pair": ["POST"],
  "/api/command": ["POST"],
  "/api/remote/sync": ["POST"],
  "/api/host/descriptor": ["POST"],
  "/api/controls/actions": ["POST"],
  "/api/controls/invoke": ["POST"],
  "/api/controls/status": ["POST"],
  "/api/controls/stream-deck/poll": ["POST"],
  "/api/controls/stream-deck/close": ["POST"],
} as const satisfies Partial<Record<ApiPath, readonly RemoteMethod[]>>;

export type RemoteApiPath = keyof typeof remoteRoutes;
/** Cancelling a read can release a relay slot. Dispatch and acknowledgement
 * for a command or a Stream Deck poll can outlive the HTTP caller. */
export const isRemoteRead = (path: RemoteApiPath) =>
  path === "/api/remote/sync" ||
  path === "/api/remote/state" ||
  path === "/api/host/descriptor" ||
  path === "/api/controls/actions" ||
  path === "/api/controls/status";

export type RemoteRequestPolicy =
  | {
      readonly _tag: "Allowed";
      readonly path: RemoteApiPath;
      readonly method: RemoteMethod;
    }
  | { readonly _tag: "NotFound" }
  | { readonly _tag: "MethodNotAllowed" };

/** Both HTTP admission and host relay intake apply the same closed policy. */
export function remoteRequestPolicy(
  path: unknown,
  method: unknown,
): RemoteRequestPolicy {
  if (typeof path !== "string" || !Object.hasOwn(remoteRoutes, path))
    return { _tag: "NotFound" };
  const route = path as RemoteApiPath;
  const methods: readonly string[] = remoteRoutes[route];
  if ((method !== "GET" && method !== "POST") || !methods.includes(method))
    return { _tag: "MethodNotAllowed" };
  return { _tag: "Allowed", path: route, method };
}
