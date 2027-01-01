import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { space } from "../ui/tokens.stylex";
import { useLayoutEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  TwitchRewardBaseline,
  TwitchRewardBaselineList,
  TwitchRewardBaselineSummary,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Field, Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
const settingLabels: Record<keyof TwitchRewardBaseline["settings"], string> = {
  title: "Title",
  prompt: "Prompt",
  cost: "Cost",
  background_color: "Background color",
  is_enabled: "Enabled",
  is_user_input_required: "Viewer input required",
  is_paused: "Paused",
  should_redemptions_skip_request_queue: "Skip Twitch request queue",
  is_max_per_stream_enabled: "Per-stream limit enabled",
  max_per_stream: "Stored per-stream limit",
  is_max_per_user_per_stream_enabled: "Per-viewer limit enabled",
  max_per_user_per_stream: "Stored per-viewer limit",
  is_global_cooldown_enabled: "Cooldown enabled",
  global_cooldown_seconds: "Stored cooldown (seconds)",
  local: "Local reward settings",
};
function settingValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  return typeof value === "string" ? value || "Empty" : "Unavailable";
}
export function TwitchRewardBaselines({
  client,
  active,
  accounts,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
}) {
  const account = accounts.find((row) => row.provider === "twitch");
  const accountKey = JSON.stringify([
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const generation = useRef(0);
  const [list, setList] = useState<TwitchRewardBaselineList | null>(null);
  const [rewardId, setRewardId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState<TwitchRewardBaseline | null>(null);
  const [confirm, setConfirm] = useState<{
    action: "replace" | "forget";
    row: TwitchRewardBaselineSummary;
  } | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], accountKey)
  ) {
    setPreviousInputs([client, active, accountKey]);
    setList(null);
    setBusy(active);
    setError("");
    setNotice("");
    setDetail(null);
    setConfirm(null);
  }
  useLayoutEffect(() => {
    const revision = ++generation.current;
    const controller = new AbortController();

    if (active)
      void client
        .request(
          "/api/accounts/twitch/reward-baselines/list",
          {},
          { signal: controller.signal },
        )
        .then(
          (value) => {
            if (generation.current === revision) setList(value);
          },
          () => {
            if (generation.current === revision)
              setError(
                "Reward baselines are unavailable. Refresh to try again.",
              );
          },
        )
        .finally(() => {
          if (generation.current === revision) setBusy(false);
        });
    return () => {
      generation.current = generation.current + 1;
      controller.abort();
    };
  }, [client, active, accountKey]);
  async function refresh() {
    const revision = ++generation.current;
    setBusy(true);
    try {
      const value = await client.request(
        "/api/accounts/twitch/reward-baselines/list",
        {},
      );
      if (revision !== generation.current) return;
      setList(value);
      setError("");
      setConfirm(null);
      setDetail(null);
    } catch {
      if (revision === generation.current) {
        setList(null);
        setError("Could not refresh baselines. Try again.");
      }
    } finally {
      if (revision === generation.current) setBusy(false);
    }
  }
  async function show(row: TwitchRewardBaselineSummary) {
    const revision = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const value = await client.request(
        "/api/accounts/twitch/reward-baselines/get",
        { baselineId: row.id, revision: row.revision },
      );
      if (revision === generation.current) setDetail(value);
    } catch {
      if (revision === generation.current)
        setError("This baseline changed or is unavailable. Refresh the list.");
    } finally {
      if (revision === generation.current) setBusy(false);
    }
  }
  async function mutate(
    action: "capture" | "replace" | "forget",
    row?: TwitchRewardBaselineSummary,
  ) {
    if (action !== "forget" && !list?.current) return;
    const revision = ++generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    const envelope = { id: crypto.randomUUID(), issuedAt: Date.now() };
    try {
      if (action === "forget" && row)
        await client.request("/api/accounts/twitch/reward-baselines/forget", {
          ...envelope,
          baselineId: row.id,
          expectedRevision: row.revision,
          confirmed: true,
        });
      else
        await client.request("/api/accounts/twitch/reward-baselines/capture", {
          ...envelope,
          capture: {
            expectedIdentity: list!.current!,
            rewardId: row?.rewardId ?? rewardId,
            expected: row
              ? { baselineId: row.id, revision: row.revision }
              : null,
          },
        });
      if (revision !== generation.current) return;
      setNotice(
        action === "forget"
          ? "Baseline forgotten."
          : "Baseline captured. Saved reset references were not changed.",
      );
      setConfirm(null);
      setDetail(null);
      try {
        const value = await client.request(
          "/api/accounts/twitch/reward-baselines/list",
          {},
        );
        if (revision === generation.current) setList(value);
      } catch {
        if (revision === generation.current) {
          setList(null);
          setError(
            "The change succeeded, but refreshing failed. Refresh to see current baselines.",
          );
        }
      }
    } catch (reason) {
      if (revision === generation.current)
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not change the baseline.",
        );
    } finally {
      if (revision === generation.current) setBusy(false);
    }
  }
  return (
    <ContentSection>
      <SectionActions>
        <Button
          aria-label="Refresh baselines"
          title="Refresh baselines"
          size="small"
          variant="secondary"
          disabled={!active || busy}
          onClick={() => void refresh()}
        >
          <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
        </Button>
      </SectionActions>
      <Field size="reading" label="Reward ID">
        <Input
          aria-label="Baseline reward ID"
          value={rewardId}
          maxLength={512}
          onChange={(event) => setRewardId(event.target.value)}
        />
      </Field>
      <Button
        size="small"
        disabled={
          busy ||
          !active ||
          !list?.canCapture ||
          !rewardId ||
          rewardId.includes("{{") ||
          list.records.length >= list.limit
        }
        onClick={() => void mutate("capture")}
      >
        Capture current settings
      </Button>
      {list && !list.canCapture && (
        <Text size="small" tone="muted">
          Connect Twitch with reward read or manage access to capture settings.
        </Text>
      )}
      {busy && !list && (
        <Text size="small" tone="muted">
          Loading reward baselines…
        </Text>
      )}
      {list && (
        <Text size="small" tone="muted">
          {list.records.length} / {list.limit} baselines
        </Text>
      )}
      {list?.records.map((row) => (
        <ContentSection
          key={row.id}
          title={`${row.title} · revision ${row.revision}`}
        >
          <Text size="small" tone="muted" title={row.rewardId}>
            Reward {row.rewardId}
          </Text>
          <Text size="small" tone="muted">
            Account {row.accountId} · Captured{" "}
            {new Date(row.capturedAt).toLocaleString()}
          </Text>
          {row.accountId === list.current?.accountId &&
            row.clientId !== list.current.clientId && (
              <Text size="small" tone="muted" title={row.clientId}>
                Captured with another Twitch application
              </Text>
            )}
          <Button
            size="small"
            variant="secondary"
            disabled={busy}
            onClick={() => void show(row)}
          >
            View captured settings
          </Button>
          <Button
            size="small"
            variant="secondary"
            disabled={
              busy ||
              !list.canCapture ||
              row.accountId !== list.current?.accountId ||
              row.clientId !== list.current.clientId
            }
            onClick={() => setConfirm({ action: "replace", row })}
          >
            Replace snapshot
          </Button>
          <Button
            size="small"
            variant="secondary"
            disabled={busy}
            onClick={() => setConfirm({ action: "forget", row })}
          >
            Forget baseline
          </Button>
          {detail?.id === row.id && (
            <div>
              {(
                Object.keys(
                  detail.settings,
                ) as (keyof TwitchRewardBaseline["settings"])[]
              ).map((key) => (
                <div key={key} {...stylex.props(styles.detailRow)}>
                  <Text size="small" tone="muted">
                    {settingLabels[key]}
                  </Text>
                  <Text size="small" xstyle={styles.value}>
                    {key === "local" && detail.settings.local
                      ? `Total ${detail.settings.local.persistTotal ? "kept" : "clears"}; viewers ${detail.settings.local.persistUsers ? "kept" : "clear"}; ${detail.settings.local.subscriberOnly ? "subscribers only" : "all viewers"}; queue ${detail.settings.local.bypassQueue ? "bypassed" : "respected"}; ${detail.settings.local.groups.length} group reference(s)`
                      : settingValue(detail.settings[key])}
                  </Text>
                </div>
              ))}
              {!detail.settings.local && (
                <Text size="small" tone="warning">
                  This older baseline contains provider settings only. Replace
                  its snapshot to capture local reward policy, counter
                  persistence and groups.
                </Text>
              )}
            </div>
          )}
          {confirm?.row.id === row.id && (
            <>
              <Text size="small" tone="warning">
                {confirm.action === "replace"
                  ? "Replace this snapshot? Existing reset steps will keep the old revision and need reselecting."
                  : "Forget this baseline? Future resets cannot use it. Work already preparing is not canceled."}
              </Text>
              <Button
                size="small"
                disabled={busy}
                onClick={() => void mutate(confirm.action, confirm.row)}
              >
                Confirm {confirm.action}
              </Button>
              <Button
                size="small"
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                Keep baseline
              </Button>
            </>
          )}
        </ContentSection>
      ))}
      {error && (
        <Text size="small" tone="danger" role="alert">
          {error}
        </Text>
      )}
      {notice && (
        <Text as="output" size="small">
          {notice}
        </Text>
      )}
      <Inspector title="Reward baselines details" label="Details">
        <Text size="small" tone="muted">
          Capture current provider settings, local reward policy, counter
          persistence and group references for later resets. These are explicit
          snapshots. Up to 256 baselines are retained until you forget them.
        </Text>
      </Inspector>
    </ContentSection>
  );
}

const styles = stylex.create({
  detailRow: {
    display: "grid",
    gridTemplateColumns: "minmax(140px, 0.35fr) minmax(0, 1fr)",
    gap: space.md,
    paddingBlock: space.xs,
  },
  value: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", minWidth: 0 },
});
