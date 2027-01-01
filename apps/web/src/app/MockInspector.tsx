import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, FlaskConical } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import type { MockReceipt } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Popover, PopoverPanel, PopoverTrigger } from "../ui/Popover";
import { StatusDot } from "../ui/StatusDot";
import { Text } from "../ui/Text";
import { colors, space, type } from "../ui/tokens.stylex";

type MockLab = NonNullable<NonNullable<Window["stream3"]>["mockLab"]>;
type Results =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "ready"; receipts: readonly MockReceipt[] };

function RecentEvents({ lab }: { lab: MockLab }) {
  const [result, setResult] = useState<Results>({ state: "loading" });
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (!document.hidden) {
        try {
          const receipts = await lab.recent();
          if (!closed) setResult({ state: "ready", receipts });
        } catch {
          if (!closed) setResult({ state: "unavailable" });
        }
      }
      if (!closed) timer = setTimeout(poll, 1000);
    }
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [lab]);
  if (result.state === "loading")
    return (
      <Text as="output" tone="muted" xstyle={styles.message}>
        Loading events…
      </Text>
    );
  if (result.state === "unavailable")
    return (
      <Text as="output" tone="warning" xstyle={styles.message}>
        Waiting for the mock receiver…
      </Text>
    );
  if (!result.receipts.length)
    return (
      <Text as="output" tone="muted" xstyle={styles.message}>
        No events received. Run a trigger in the Lab.
      </Text>
    );
  return (
    <ol {...stylex.props(styles.list)} aria-label="Recent mock events">
      {result.receipts.map((receipt) => (
        <li key={receipt.id + "-" + receipt.at} {...stylex.props(styles.row)}>
          <div {...stylex.props(styles.line)}>
            <StatusDot
              tone={
                receipt.duplicate
                  ? "muted"
                  : receipt.accepted
                    ? "ready"
                    : "warning"
              }
            />
            <strong {...stylex.props(styles.label)} title={receipt.label}>
              {receipt.label}
            </strong>
            <time {...stylex.props(styles.time)}>
              {new Date(receipt.at).toLocaleTimeString()}
            </time>
          </div>
          <Text tone="muted" size="small" xstyle={styles.details}>
            {receipt.source} · {receipt.event}
          </Text>
          <Text size="small">
            {receipt.duplicate
              ? "Duplicate"
              : receipt.accepted
                ? "Accepted"
                : "Rejected"}{" "}
            · {receipt.matched} matched · {receipt.runs.length}{" "}
            {receipt.runs.length === 1 ? "run" : "runs"}
          </Text>
        </li>
      ))}
    </ol>
  );
}

export function MockInspector({ lab }: { lab: MockLab }) {
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  async function open() {
    setFailed(false);
    setOpening(true);
    try {
      await lab.open();
    } catch {
      setFailed(true);
    } finally {
      setOpening(false);
    }
  }
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="quiet" size="small" xstyle={styles.trigger} />}
        title="Inspect mock events"
      >
        <FlaskConical size={13} /> Mock mode <ChevronDown size={12} />
      </PopoverTrigger>
      <PopoverPanel title="Mock events" width={350}>
        <RecentEvents lab={lab} />
        <div {...stylex.props(styles.footer)}>
          {failed && (
            <Text size="small" role="alert" tone="danger">
              Could not open the Lab.
            </Text>
          )}
          <Button size="small" loading={opening} onClick={() => void open()}>
            Open Lab <ArrowUpRight size={13} />
          </Button>
        </div>
      </PopoverPanel>
    </Popover>
  );
}
const styles = stylex.create({
  trigger: {
    marginInlineStart: space.sm,
    marginInlineEnd: "auto",
    WebkitAppRegion: "no-drag",
    color: colors["--accent"],
  },
  message: {
    paddingBlock: space.lg,
    paddingInline: space.lg,
    fontSize: type.label,
  },
  list: {
    listStyle: "none",
    marginBlock: 0,
    paddingInline: 0,
    maxHeight: 340,
    overflowY: "auto",
    overscrollBehavior: "contain",
  },
  row: {
    display: "flex",
    flexDirection: "column",
    paddingBlock: space.md,
    paddingInline: space.lg,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  line: { display: "flex", alignItems: "center", gap: space.sm },
  label: {
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontWeight: 550,
  },
  time: {
    fontSize: type.caption,
    marginInlineStart: "auto",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    color: colors["--muted"],
  },
  details: { overflowWrap: "anywhere" },
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: space.md,
    paddingBlock: space.md,
    paddingInline: space.lg,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
});
