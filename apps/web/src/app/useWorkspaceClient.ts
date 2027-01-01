import { useEffect, useState } from "react";
import { Stream3Client } from "@stream3/client";

export function workspaceClient(token: string) {
  return new Stream3Client({
    url: import.meta.env.DEV ? `${location.origin}/studio` : location.origin,
    token,
    name: "Local studio",
  });
}

/** Renderer authentication boundary; the client owns protocol/runtime execution. */
export function useWorkspaceClient(onError: (message: string) => void) {
  const [client, setClient] = useState<Stream3Client | null>(null);
  const [lookup, setLookup] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    const connect = async () => {
      if (window.stream3) {
        const connection = await window.stream3.connection();
        if (alive && connection.token)
          setClient(
            import.meta.env.DEV
              ? workspaceClient(connection.token)
              : new Stream3Client({ ...connection, name: "Local studio" }),
          );
        return;
      }
      const token =
        new URLSearchParams(location.hash.slice(1)).get("token") ||
        sessionStorage.getItem("stream3-token") ||
        "";
      if (token) {
        sessionStorage.setItem("stream3-token", token);
        history.replaceState(null, "", location.pathname);
        if (alive) setClient(workspaceClient(token));
      }
    };
    void connect()
      .catch((error) => {
        if (alive)
          onError(
            error instanceof Error
              ? error.message
              : "Could not connect to the desktop host",
          );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [onError, lookup]);
  function refreshDesktop() {
    onError("");
    setClient(null);
    setLoading(true);
    setLookup((attempt) => attempt + 1);
  }
  return { client, setClient, loading, refreshDesktop };
}
