import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { ApiInput, ApiOutput } from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/Dialog";
import { OperationError } from "../../ui/OperationError";
import { Text } from "../../ui/Text";
import { colors, space } from "../../ui/tokens.stylex";
export const dashboard = "/api/audience/dashboard";
export const viewerInfo = "/api/audience/viewer";
export const walletInfo = "/api/audience/wallet";
const manage = "/api/audience/manage";
type Query = typeof dashboard | typeof viewerInfo | typeof walletInfo;
export type Channel = Pick<
  ApiInput<typeof dashboard>,
  "platform" | "accountId"
>;
export type Currency = ApiOutput<typeof dashboard>["currencies"][number];
export type Member = ApiOutput<typeof dashboard>["members"][number];
export type Detail = ApiOutput<typeof viewerInfo>;
type Command = ApiInput<typeof manage>["action"];
type Review = {
  action: Command;
  label: string;
  description: string;
  primary?: boolean;
};
export type Client = { client: Stream3Client };
export const time = (ms: number | null) =>
  ms === null ? "—" : new Date(ms).toLocaleString();
export const amount = (n: number, unit: string) =>
  n.toLocaleString() + " " + unit + (n === 1 ? "" : "s");
export const describe = (member: Member) =>
  member.name ? member.name + " · " + member.userId : member.userId;

export function useOwnerData<P extends Query>(
  client: Stream3Client,
  path: P,
  input: ApiInput<P>,
  revision = 0,
) {
  const [generation, bump] = useState(0);
  const [result, setResult] = useState<{
    client: Stream3Client;
    input: ApiInput<P>;
    generation: number;
    revision: number;
    value?: ApiOutput<P>;
    error?: string;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    void client.request(path, input, { signal: controller.signal }).then(
      (value) => {
        if (!controller.signal.aborted)
          setResult({ client, input, generation, revision, value });
      },
      (reason: unknown) => {
        if (!controller.signal.aborted)
          setResult({
            client,
            input,
            generation,
            revision,
            error:
              reason instanceof Error
                ? reason.message
                : "Could not load audience history.",
          });
      },
    );
    return () => controller.abort();
  }, [client, path, input, generation, revision]);
  const current =
    result?.client === client &&
    result.input === input &&
    result.generation === generation &&
    result.revision === revision
      ? result
      : undefined;
  const refresh = () => bump((g) => g + 1);
  return {
    value: current?.value,
    refresh,
    status: !current ? (
      <Text as="output">Loading…</Text>
    ) : current.error ? (
      <OperationError message={current.error} retry={refresh} />
    ) : null,
  };
}

// Hold exactly what was reviewed, including the account and policy or balance.
// A failed command must be reconciled by refreshing before another decision.
export function useReview(
  client: Stream3Client,
  refresh: () => void,
  onSuccess?: (action: Command) => void,
) {
  const [pending, setPending] = useState<Review & Client>();
  const selection = pending?.client === client ? pending : undefined;
  const review = (next?: Review) => {
    setPending(next ? { ...next, client } : undefined);
    setFailure("");
  };
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const confirm = async () => {
    if (!selection || inFlight.current || failure) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await client.request(manage, {
        id: crypto.randomUUID(),
        issuedAt: Date.now(),
        action: selection.action,
      });
      onSuccess?.(selection.action);
      review(undefined);
      refresh();
    } catch (e) {
      setFailure(
        (e instanceof Error ? e.message : "Could not confirm this change.") +
          " Cancel to refresh and review.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const dialog = selection && (
    <ConfirmDialog
      title={selection.label + "?"}
      description={selection.description}
      variant={selection.primary ? "primary" : "danger"}
      confirmLabel={selection.label}
      busy={busy}
      disabled={!!failure}
      error={failure}
      onClose={() => {
        review(undefined);
        if (failure) refresh();
      }}
      onConfirm={confirm}
    />
  );
  return { review, dialog };
}

export function PageLinks({
  cursor,
  next,
  onChange,
}: {
  cursor?: number;
  next: number | null;
  onChange: (n?: number) => void;
}) {
  return (
    <div {...stylex.props(styles.row)}>
      {cursor !== undefined && (
        <Button size="small" onClick={() => onChange()}>
          Newest
        </Button>
      )}
      {next !== null && (
        <Button size="small" onClick={() => onChange(next)}>
          Older
        </Button>
      )}
    </div>
  );
}

export const styles = stylex.create({
  root: {
    minWidth: 0,
    minHeight: 0,
    display: "flex",
    flex: 1,
    flexDirection: "column",
    gap: space.md,
    paddingTop: space.md,
  },
  scroll: { minHeight: 0, overflowY: "auto", paddingInlineEnd: space.xs },
  wrap: { overflowWrap: "anywhere" },
  grow: { flex: 1, minWidth: 0, overflowWrap: "anywhere" },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    minWidth: 0,
    flexWrap: "wrap",
  },
  entry: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    minWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.md,
  },
  lookup: { flex: 1, minWidth: 0, width: 0 },
});
