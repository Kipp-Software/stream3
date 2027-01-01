import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { useState, type ComponentProps } from "react";
import type { Stream3Client } from "@stream3/client";
import { VersionsPanel } from "./VersionsPanel";

export function VersionBrowser({
  client,
  overlayId,
  nextCursor,
  ...props
}: ComponentProps<typeof VersionsPanel> & {
  client: Stream3Client;
  overlayId: string;
  nextCursor: number | null;
}) {
  const [page, setPage] = useState({ items: props.history, nextCursor });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // A new publication changes the head. Selection-only updates keep older pages.
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], overlayId) ||
    !Object.is(previousInputs[1], props.history[0]?.version)
  ) {
    setPreviousInputs([overlayId, props.history[0]?.version]);
    setPage({ items: props.history, nextCursor });
    setError("");
  }
  async function more() {
    if (page.nextCursor === null || loading) return;
    setLoading(true);
    setError("");
    try {
      const next = await client.request("/api/overlay/versions", {
        id: overlayId,
        before: page.nextCursor,
      });
      setPage((page) => ({
        items: [...page.items, ...next.items],
        nextCursor: next.nextCursor,
      }));
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not load versions",
      );
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <VersionsPanel {...props} history={page.items} />
      {error && (
        <Text role="alert" as="p" tone="danger" size="small">
          {error}
        </Text>
      )}
      {page.nextCursor !== null && (
        <Button
          loading={loading}
          type="button"
          variant="quiet"
          size="small"

          disabled={loading}
          onClick={() => void more()}
        >
          Load older versions
        </Button>
      )}
    </>
  );
}
