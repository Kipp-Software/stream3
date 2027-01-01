import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { ObsManagedImages as ImageState } from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { space } from "../ui/tokens.stylex";
export function ObsManagedImages({
  client,
  active,
}: {
  client: Stream3Client;
  active: boolean;
}) {
  const [state, setState] = useState<ImageState | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [fresh, setFresh] = useState(false);
  const [selection, setSelection] = useState<{
    hostToken: string;
    digest: string;
  } | null>(null);
  const revision = useRef(0),
    pending = useRef(false);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active)
  ) {
    setPreviousInputs([client, active]);
    setBusy(active);
    setState(null);
    setSelection(null);
    setError("");
    setNotice("");
    setFresh(false);
  }
  useEffect(() => {
    const version = ++revision.current;
    pending.current = false;

    if (active) {
      pending.current = true;
      void client
        .request("/api/obs/images", {})
        .then((next) => {
          if (revision.current === version) {
            setState(next);
            setFresh(true);
          }
        })
        .catch(() => {
          if (revision.current === version)
            setError("Could not read managed images. Refresh to try again.");
        })
        .finally(() => {
          if (revision.current === version) {
            pending.current = false;
            setBusy(false);
          }
        });
    }
    return () => {
      revision.current = revision.current + 1;
    };
  }, [client, active]);
  const apply = (next: ImageState) => {
    setState(next);
    setFresh(true);
    setSelection((current) =>
      next.status === "ready" &&
      current?.hostToken === next.hostToken &&
      next.assets.some((asset) => asset.digest === current.digest)
        ? current
        : null,
    );
  };
  async function refresh() {
    if (!active || pending.current) return;
    const version = revision.current;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await client.request("/api/obs/images", {});
      if (revision.current === version) apply(next);
    } catch {
      if (revision.current === version) {
        setFresh(false);
        setError(
          "Could not refresh. Displayed images may be outdated; refresh before making changes.",
        );
      }
    } finally {
      if (revision.current === version) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function mutate(kind: "delete" | "abort") {
    if (!active || pending.current || !fresh || state?.status !== "ready")
      return;
    const selected = selection;
    const transfer = state.transfer;
    const hostToken = state.hostToken;
    if (kind === "delete" && (!selected || selected.hostToken !== hostToken))
      return;
    if (kind === "abort" && !transfer) return;
    const version = revision.current;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result =
        kind === "delete"
          ? await client.request("/api/obs/images/delete", {
              hostToken,
              digest: selected!.digest,
              confirmed: true,
            })
          : await client.request("/api/obs/images/abort", {
              hostToken,
              transferId: transfer!.transferId,
            });
      if (revision.current !== version) return;
      setSelection(null);
      setNotice(
        "deleted" in result
          ? result.deleted
            ? "Managed image removed."
            : "That managed image was already absent."
          : result.aborted
            ? "Image transfer aborted."
            : "That transfer was already absent.",
      );
      try {
        const next = await client.request("/api/obs/images", {});
        if (revision.current === version) apply(next);
      } catch {
        if (revision.current === version) {
          setFresh(false);
          setError(
            "The change was acknowledged, but status could not refresh. Refresh before another change.",
          );
        }
      }
    } catch (reason) {
      if (revision.current === version) {
        setFresh(false);
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not change managed images. Refresh before trying again.",
        );
      }
    } finally {
      if (revision.current === version) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <ContentSection>
      <div {...stylex.props(styles.stack)}>
        <SectionActions>
          <Button
            aria-label="Refresh images"
            title="Refresh images"
            size="small"
            variant="secondary"
            disabled={busy || !active}
            onClick={() => void refresh()}
          >
            <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
          </Button>
        </SectionActions>
        {!state && !error && <Text size="small">Loading image storage…</Text>}
        {state?.status === "disconnected" && (
          <Text size="small">
            Start the production engine to manage downloaded images.
          </Text>
        )}
        {state?.status === "unavailable" && (
          <Text size="small">{state.message}</Text>
        )}
        {state?.status === "ready" && (
          <>
            <Text size="small">
              {state.assets.length} managed images ·{" "}
              {(
                state.assets.reduce((sum, asset) => sum + asset.size, 0) /
                1048576
              ).toFixed(1)}{" "}
              MiB
            </Text>
            {!state.assets.length && (
              <Text size="small" tone="muted">
                No managed images on this computer.
              </Text>
            )}
            {state.assets.map((asset) => (
              <div key={asset.digest} {...stylex.props(styles.row)}>
                <Text size="small" title={asset.digest}>
                  {asset.digest.slice(0, 12)} · {asset.format.toUpperCase()} ·{" "}
                  {(asset.size / 1024).toFixed(1)} KiB
                </Text>
                <Button
                  size="small"
                  variant="secondary"
                  aria-label={`Remove image ${asset.digest.slice(0, 12)}`}
                  disabled={busy || !fresh}
                  onClick={() =>
                    setSelection({
                      hostToken: state.hostToken,
                      digest: asset.digest,
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            {selection?.hostToken === state.hostToken && (
              <div {...stylex.props(styles.stack)}>
                <Text size="small">
                  Remove image {selection.digest.slice(0, 12)}? Saved or
                  inactive scenes may still use this file. Removing it can make
                  those sources unavailable.
                </Text>
                <div {...stylex.props(styles.row)}>
                  <Button
                    size="small"
                    disabled={busy || !fresh}
                    onClick={() => void mutate("delete")}
                  >
                    Confirm removal
                  </Button>
                  <Button
                    size="small"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setSelection(null)}
                  >
                    Cancel removal
                  </Button>
                </div>
              </div>
            )}
            {state.transfer && (
              <div {...stylex.props(styles.stack)}>
                <Text size="small">
                  Transfer {state.transfer.digest.slice(0, 12)}:{" "}
                  {state.transfer.received} / {state.transfer.size} bytes.
                  Temporary transfers expire after 30 seconds without activity.
                </Text>
                <Button
                  size="small"
                  variant="secondary"
                  disabled={busy || !fresh}
                  onClick={() => void mutate("abort")}
                >
                  Abort image transfer
                </Button>
              </div>
            )}
          </>
        )}
        {notice && (
          <Text as="output" size="small">
            {notice}
          </Text>
        )}
        {error && (
          <Text role="alert" tone="danger" size="small">
            {error}
          </Text>
        )}
      </div>
      <Inspector title="Image storage details" label="Details">
        <Text size="small" tone="muted">
          Downloaded images stay on this computer. Keep up to 128 images of 8
          MiB each, with a total limit of 256 MiB. Files are never removed
          automatically.
        </Text>
      </Inspector>
    </ContentSection>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.sm },
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    flexWrap: "wrap",
  },
});
