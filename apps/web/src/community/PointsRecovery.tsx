import { useEffect, useRef, useState } from "react";
import { Coins } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { ApiInput, ApiOutput } from "@stream3/contracts";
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

const list = "/api/automations/reservations";
const settle = "/api/automations/reservations/settle";
type Order = ApiOutput<typeof list>["pending"][number];
type Selection = ApiInput<typeof settle>;
const describe = (item: Order) =>
  item.appId +
  " · " +
  item.platform +
  " viewer " +
  item.userId +
  " · Order " +
  item.transactionId;

export function PointsRecovery({
  client,
  disabled,
}: {
  client: Stream3Client;
  disabled: boolean;
}) {
  const [owner, setOwner] = useState<Stream3Client>();
  return (
    <>
      <Button
        size="small"
        variant="quiet"
        aria-label="Review reserved points"
        title="Review reserved points"
        disabled={disabled}
        onClick={() => setOwner(client)}
      >
        <Coins size={14} />
      </Button>
      {owner === client && (
        <Orders
          client={client}
          disabled={disabled}
          close={() => setOwner(undefined)}
        />
      )}
    </>
  );
}
function Orders({
  client,
  disabled,
  close,
}: {
  client: Stream3Client;
  disabled: boolean;
  close: () => void;
}) {
  const [query, load] = useState({ offset: 0 });
  const [result, setResult] = useState<{
    query: typeof query;
    page?: ApiOutput<typeof list>;
    error?: string;
  }>();
  const [selected, select] = useState<Selection>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const refresh = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void client
      .request(list, query, { signal: controller.signal })
      .then((page) => {
        if (!controller.signal.aborted) setResult({ query, page });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setResult({
            query,
            error:
              cause instanceof Error ? cause.message : "Could not load orders.",
          });
      });
    return () => controller.abort();
  }, [client, query]);
  const loaded = result?.query === query ? result : undefined;
  const page = loaded?.page;
  const locked = disabled || busy || !loaded;
  async function confirm() {
    if (!selected || locked || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const { replayed } = await client.request(settle, selected);
      const action = selected.decision === "commit" ? "committed" : "refunded";
      setNotice(
        "Order " +
          selected.transactionId +
          (replayed ? " was already " : " ") +
          action +
          ".",
      );
      select(undefined);
      load({ offset: 0 });
    } catch (cause) {
      setError(
        (cause instanceof Error
          ? cause.message
          : "Could not confirm this order.") +
          " Cancel and refresh the list to check its status.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Reserved points"
      onClose={close}
      busy={busy}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <Text size="small" tone="muted">
          Includes orders from removed apps. Check whether the viewer received
          the reward before settling. This changes the local balance only.
        </Text>
        {notice && (
          <Text as="output" xstyle={styles.wrap}>
            {notice}
          </Text>
        )}
        {!loaded && <Text as="output">Loading orders…</Text>}
        {loaded?.error && (
          <Text role="alert" tone="danger">
            {loaded.error}
          </Text>
        )}
        {page?.pending.length === 0 && (
          <Text>{query.offset ? "No more orders." : "No pending orders."}</Text>
        )}
        {page?.pending.map((item) => (
          <section
            key={JSON.stringify([
              item.definition,
              item.appId,
              item.transactionId,
            ])}
            {...stylex.props(styles.order)}
          >
            <Text xstyle={styles.wrap}>
              {item.amount} {item.definition} reserved
            </Text>
            <Text size="small" tone="muted" xstyle={styles.wrap}>
              {describe(item)}
            </Text>
            <ActionGroup>
              <Button
                size="small"
                disabled={locked}
                onClick={() => select({ ...item, decision: "refund" })}
              >
                Refund
              </Button>
              <Button
                size="small"
                disabled={locked}
                onClick={() => select({ ...item, decision: "commit" })}
              >
                Commit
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
            onClick={() => load({ offset: Math.max(0, query.offset - 20) })}
          >
            Previous
          </Button>
        )}
        {page?.hasMore && (
          <Button
            size="small"
            disabled={locked}
            onClick={() => load({ offset: query.offset + page.pending.length })}
          >
            Next
          </Button>
        )}
        <Button size="small" disabled={busy} onClick={close}>
          Done
        </Button>
      </DialogActions>
      {selected && (
        <ConfirmDialog
          title={
            selected.decision === "refund"
              ? "Refund reserved points?"
              : "Commit reserved points?"
          }
          description={
            describe(selected) +
            ". " +
            (selected.decision === "refund"
              ? "Return "
              : "Permanently spend ") +
            selected.amount +
            " " +
            selected.definition +
            ". This cannot be undone."
          }
          confirmLabel={
            selected.decision === "refund" ? "Refund points" : "Commit points"
          }
          disabled={locked || !!error}
          busy={busy}
          error={error}
          finalFocus={refresh}
          onClose={() => {
            setError("");
            select(undefined);
          }}
          onConfirm={() => void confirm()}
        />
      )}
    </Dialog>
  );
}
const styles = stylex.create({
  wrap: { overflowWrap: "anywhere", whiteSpace: "pre-wrap" },
  order: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.lg,
  },
});
