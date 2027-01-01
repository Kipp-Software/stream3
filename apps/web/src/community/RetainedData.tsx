import { useEffect, useRef, useState } from "react";
import { Database } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import {
  Dialog,
  DialogActions,
  ConfirmDialog,
  dialogLayout,
} from "../ui/Dialog";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";
const list = "/api/automations/retained";
type Page = ApiOutput<typeof list>;
type Item = Page["items"][number];
type Props = { client: Stream3Client; disabled: boolean };
export function RetainedData({ client, disabled }: Props) {
  const [owner, setOwner] = useState<Stream3Client>();
  return (
    <>
      <Button
        size="small"
        variant="quiet"
        disabled={disabled}
        aria-label="Review retained app data"
        title="Review retained app data"
        onClick={() => setOwner(client)}
      >
        <Database size={14} />
      </Button>
      {owner === client && (
        <Review
          client={client}
          disabled={disabled}
          close={() => setOwner(undefined)}
        />
      )}
    </>
  );
}
function Review({ client, disabled, close }: Props & { close: () => void }) {
  const [query, load] = useState({ offset: 0 });
  const [result, setResult] = useState<{
    query: typeof query;
    page?: Page;
    error?: string;
  }>();
  const [selected, select] = useState<Item>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useRef<HTMLButtonElement>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void client
      .request(list, query, { signal: controller.signal })
      .then((page) => {
        if (!controller.signal.aborted) setResult({ query, page });
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setResult({
            query,
            error:
              reason instanceof Error
                ? reason.message
                : "Could not load app data.",
          });
      });
    return () => {
      controller.abort();
      current.current?.abort();
    };
  }, [client, query]);
  const ready = result?.query === query ? result : undefined;
  const locked = disabled || !ready || busy;
  async function run(item: Item, action: "export" | "purge") {
    if (locked || current.current) return;
    current.current = new AbortController();
    const signal = current.current.signal;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "export") {
        const parts: BlobPart[] = [];
        let after = "",
          count = 0;
        for (;;) {
          const page = await client.request(
            "/api/automations/retained/export",
            { ...item, after },
            { signal },
          );
          if (signal.aborted) return;
          parts.push(
            new Blob([
              page.rows.map((row) => JSON.stringify(row) + "\n").join(""),
            ]),
          );
          count += page.rows.length;
          setNotice("Preparing " + count + " of " + item.entries + " records…");
          if (!page.more) break;
          after = page.rows.at(-1)!.key;
        }
        const url = URL.createObjectURL(
          new Blob(parts, { type: "application/x-ndjson" }),
        );
        const link = document.createElement("a");
        link.download =
          "stream3-" +
          item.collection.replace(/[^a-z0-9_.-]/gi, "-") +
          ".jsonl";
        link.href = url;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        setNotice(
          "Prepared " +
            count +
            " records. Check the downloaded file before deleting data.",
        );
      } else {
        const { removed } = await client.request(
          "/api/automations/retained/purge",
          item,
          { signal },
        );
        select(undefined);
        setNotice(
          "Deleted " +
            removed +
            " records and " +
            item.batches +
            " batches from " +
            item.collection +
            ".",
        );
        load({ offset: 0 });
      }
    } catch (reason) {
      if (!signal.aborted)
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not access retained data.",
        );
    } finally {
      current.current = null;
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Retained app data"
      onClose={close}
      busy={busy}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <Text size="small" tone="muted">
          Removed apps can leave records and unfinished batches. Export saves
          the current records as JSON Lines. Keep the file private. Batch
          snapshots and shared balances are excluded.
        </Text>
        {notice && (
          <Text as="output" xstyle={styles.wrap}>
            {notice}
          </Text>
        )}
        {!ready && <Text as="output">Loading collections…</Text>}
        {(ready?.error || (!selected && error)) && (
          <Text role="alert" tone="danger">
            {ready?.error || error}
          </Text>
        )}
        {ready?.page?.items.length === 0 && (
          <Text>
            {query.offset ? "No more collections." : "No retained collections."}
          </Text>
        )}
        {ready?.page?.items.map((item) => (
          <section key={item.collection} {...stylex.props(styles.row)}>
            <Text xstyle={styles.wrap}>
              {item.appId} · {item.collection}
            </Text>
            <Text size="small" tone="muted">
              {item.entries} records · {item.bytes.toLocaleString()} bytes ·{" "}
              {item.batches} batches
            </Text>
            <ActionGroup>
              <Button
                size="small"
                disabled={locked || !item.entries}
                onClick={() => void run(item, "export")}
              >
                Export records
              </Button>
              <Button
                size="small"
                disabled={locked}
                onClick={() => {
                  setError("");
                  select(item);
                }}
              >
                Delete data
              </Button>
            </ActionGroup>
          </section>
        ))}
      </div>
      <DialogActions>
        <Button
          ref={refresh}
          size="small"
          disabled={locked}
          onClick={() => {
            setError("");
            setNotice("");
            load({ offset: 0 });
          }}
        >
          Refresh
        </Button>
        {query.offset > 0 && (
          <Button
            size="small"
            disabled={locked}
            onClick={() => load({ offset: query.offset - 20 })}
          >
            Previous
          </Button>
        )}
        {ready?.page?.hasMore && (
          <Button
            size="small"
            disabled={locked}
            onClick={() => load({ offset: query.offset + 20 })}
          >
            Next
          </Button>
        )}
        {busy && !selected ? (
          <Button
            size="small"
            onClick={() => {
              current.current?.abort();
              setNotice("Export cancelled.");
            }}
          >
            Stop export
          </Button>
        ) : (
          <Button size="small" disabled={busy} onClick={close}>
            Done
          </Button>
        )}
      </DialogActions>
      {selected && (
        <ConfirmDialog
          title="Permanently delete retained data?"
          description={
            "Delete " +
            selected.entries +
            " records and " +
            selected.batches +
            " batches from " +
            selected.collection +
            " for " +
            selected.appId +
            "? This cannot be undone."
          }
          confirmLabel="Permanently delete"
          disabled={locked || !!error}
          busy={busy}
          error={error}
          finalFocus={refresh}
          onClose={() => {
            setError("");
            select(undefined);
          }}
          onConfirm={() => void run(selected, "purge")}
        />
      )}
    </Dialog>
  );
}
const styles = stylex.create({
  wrap: { overflowWrap: "anywhere", whiteSpace: "pre-wrap" },
  row: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.lg,
  },
});
