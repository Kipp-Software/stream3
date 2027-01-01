import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import {
  RewardResourceTabs,
  resourceNames as providerNames,
} from "./RewardResourceTabs";
import { PowerUpPicker } from "../automation/twitch/PowerUpPicker";
import { useLayoutEffect, useRef, useState } from "react";
import * as Schema from "effect/Schema";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  RewardCounterSaveSchema,
  type RewardCounter,
  type RewardCounterProvider,
  type RewardCounterList,
  type RewardCounterSave,
  type AccountConnection,
  rewardAccountProvider,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Field, Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/Dialog";
import { Text } from "../ui/Text";
import { SaveStatus } from "../ui/SaveStatus";
import { OperationError } from "../ui/OperationError";
import { CheckboxField } from "../ui/Checkbox";
import { SearchPicker } from "../ui/SearchPicker";
import { space } from "../ui/tokens.stylex";
import { useAudienceResource } from "../automation/resources/useAudienceResource";

function counterSettings(row: RewardCounter): RewardCounterSave {
  return {
    expected: { counterId: row.id, revision: row.revision },
    expectedIdentity: { provider: row.provider, accountId: row.accountId },
    rewardId: row.rewardId,
    persistTotal: row.persistTotal,
    persistUsers: row.persistUsers,
    ...(row.provider === "twitch"
      ? {
          twitchPolicy: row.twitchPolicy ?? {
            subscriberOnly: false,
            bypassQueue: false,
          },
        }
      : {}),
  };
}
const sameSettings = Schema.toEquivalence(RewardCounterSaveSchema);

function RewardChoice({
  client,
  active,
  account,
  provider,
  disabled,
  value,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  account: AccountConnection | undefined;
  provider: RewardCounterProvider;
  disabled: boolean;
  value: string;
  change: (id: string) => void;
}) {
  const allowed =
    account?.status === "connected" &&
    account.scopes.some((scope) =>
      (provider === "kick"
        ? ["channel:rewards:read", "channel:rewards:write"]
        : ["channel:read:redemptions", "channel:manage:redemptions"]
      ).includes(scope),
    );
  const resource = useAudienceResource(
    client,
    allowed && provider !== "twitch-power-up"
      ? { provider, section: "rewards" }
      : null,
    active,
  );
  if (provider === "twitch-power-up")
    return (
      <PowerUpPicker
        client={client}
        account={account}
        active={active}
        disabled={disabled}
        manageableOnly={false}
        value={value}
        change={change}
      />
    );
  const rewards =
    resource.status === "ready" && resource.data.section === "rewards"
      ? resource.data.data
      : [];
  return (
    <>
      {rewards.length > 0 && (
        <SearchPicker
          label="Counter reward"
          searchLabel="Find reward"
          disabled={disabled}
          value={undefined}
          fallback="Choose a reward"
          options={rewards.map((reward) => ({
            key: reward.id,
            label: reward.title,
          }))}
          onSelect={(reward) => change(reward.key)}
        />
      )}
      {resource.status === "loading" && (
        <Text size="small" tone="muted">
          Loading rewards… You can enter an ID.
        </Text>
      )}
      {resource.status === "failed" && (
        <Text size="small" tone="warning">
          Reward discovery is unavailable. Enter an ID to continue.
        </Text>
      )}
    </>
  );
}
export function RewardCounters({
  client,
  active,
  accounts,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
}) {
  const [provider, setProvider] = useState<RewardCounterProvider>("twitch");
  const account = accounts.find(
    (row) => row.provider === rewardAccountProvider(provider),
  );
  const accountKey = JSON.stringify([
    provider,
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const generation = useRef(0),
    controller = useRef<AbortController | null>(null),
    pending = useRef(false);
  const [list, setList] = useState<RewardCounterList | null>(null),
    [operation, setOperation] = useState<"load" | "save" | "forget" | null>(
      null,
    ),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const busy = operation !== null;
  const saving = operation === "save";
  const [edit, setEdit] = useState<{
    initial: RewardCounterSave;
    draft: RewardCounterSave;
  } | null>(null);
  const draft = edit?.draft;
  const setDraft = (next: RewardCounterSave | null) =>
    setEdit((current) =>
      next ? { initial: current?.initial ?? next, draft: next } : null,
    );
  const [confirm, setConfirm] = useState<RewardCounter | null>(null);
  const rewardInput = useRef<HTMLInputElement>(null);
  const keepTotal = useRef<HTMLElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const forgetButtons = useRef(new Map<string, HTMLButtonElement>());
  const forgetFocus = useRef<HTMLButtonElement>(null);
  const editFocus = useRef<"editor" | "trigger" | null>(null);
  useLayoutEffect(() => {
    if (!active || busy || !editFocus.current) return;
    const target = editFocus.current;
    editFocus.current = null;
    if (target === "editor") {
      (draft?.expected ? keepTotal.current : rewardInput.current)?.focus();
    } else {
      const trigger = editTrigger.current;
      (trigger?.isConnected && !trigger.disabled
        ? trigger
        : refreshButton.current
      )?.focus();
    }
  }, [active, busy, draft]);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], accountKey) ||
    !Object.is(previousInputs[3], provider)
  ) {
    setPreviousInputs([client, active, accountKey, provider]);
    setList(null);
    setConfirm(null);
    setError("");
    setNotice("");
    setOperation(active ? "load" : null);
  }
  useLayoutEffect(() => {
    const rev = ++generation.current;
    controller.current?.abort();
    const scope = new AbortController();
    controller.current = scope;
    pending.current = false;

    if (active)
      void client
        .request(
          "/api/accounts/reward-counters/list",
          { provider },
          { signal: scope.signal },
        )
        .then(
          (value) => {
            if (generation.current === rev) setList(value);
          },
          () => {
            if (generation.current === rev)
              setError(
                "Reward counters are unavailable. Refresh to try again.",
              );
          },
        )
        .finally(() => {
          if (generation.current === rev) setOperation(null);
        });
    return () => {
      generation.current = generation.current + 1;
      scope.abort();
    };
  }, [client, active, accountKey, provider]);
  const refresh = async () => {
    if (!active || pending.current) return;
    const rev = ++generation.current;
    controller.current?.abort();
    const scope = new AbortController();
    controller.current = scope;
    pending.current = true;
    setOperation("load");
    setError("");
    setConfirm(null);
    try {
      const value = await client.request(
        "/api/accounts/reward-counters/list",
        { provider },
        { signal: scope.signal },
      );
      if (generation.current === rev) setList(value);
    } catch {
      if (generation.current === rev) {
        setList(null);
        setError("Reward counters are unavailable. Your edits are retained.");
      }
    } finally {
      if (generation.current === rev) {
        pending.current = false;
        setOperation(null);
      }
    }
  };
  const sameProvider = provider === draft?.expectedIdentity.provider;
  const sameAccount =
    !!draft &&
    sameProvider &&
    !!list?.canEdit &&
    account?.status === "connected" &&
    account.accountId === draft.expectedIdentity.accountId &&
    list.current?.provider === draft.expectedIdentity.provider &&
    list.current?.accountId === draft.expectedIdentity.accountId;
  const record =
    draft?.expected &&
    list?.records.find((row) => row.id === draft.expected?.counterId);
  const stale =
    !!draft?.expected && record?.revision !== draft.expected.revision;
  const dirty =
    !!edit && (!edit.draft.expected || !sameSettings(edit.draft, edit.initial));
  const canSave =
    active &&
    !busy &&
    !confirm &&
    sameAccount &&
    !stale &&
    dirty &&
    Schema.is(RewardCounterSaveSchema)(draft);
  const mutate = async (kind: "save" | "forget") => {
    if (!active || pending.current || !list) return;
    const rev = generation.current;
    const scope = controller.current!;
    pending.current = true;
    setOperation(kind);
    setError("");
    setNotice("");
    try {
      if (kind === "save") {
        if (!draft || !canSave) return;
        await client.request(
          "/api/accounts/reward-counters/save",
          { id: crypto.randomUUID(), issuedAt: Date.now(), save: draft },
          { signal: scope.signal },
        );
      } else {
        if (!confirm || confirm.id === draft?.expected?.counterId) return;
        await client.request(
          "/api/accounts/reward-counters/forget",
          {
            id: crypto.randomUUID(),
            issuedAt: Date.now(),
            forget: {
              counterId: confirm.id,
              expectedRevision: confirm.revision,
              confirmed: true,
            },
          },
          { signal: scope.signal },
        );
      }
      if (generation.current !== rev) return;
      setOperation("load");
      setNotice(
        kind === "save"
          ? "Counter settings saved. Existing counts are preserved."
          : "Counter forgotten. A new redemption can create it again.",
      );
      if (kind === "save") {
        editFocus.current = "trigger";
        setDraft(null);
      }
      try {
        const value = await client.request(
          "/api/accounts/reward-counters/list",
          { provider },
          { signal: scope.signal },
        );
        if (generation.current === rev) {
          if (kind === "forget") {
            const index = list.records.findIndex(
              (row) => row.id === confirm?.id,
            );
            const next = value.records[index] ?? value.records[index - 1];
            forgetFocus.current =
              (next && next.id !== draft?.expected?.counterId
                ? forgetButtons.current.get(next.id)
                : null) ?? refreshButton.current;
            setConfirm(null);
          }
          setList(value);
        }
      } catch {
        if (generation.current === rev) {
          forgetFocus.current = refreshButton.current;
          setConfirm(null);
          setList(null);
          setError(
            "The change succeeded, but refreshing counters failed. Refresh before another change.",
          );
        }
      }
    } catch {
      if (generation.current === rev)
        setError(
          "The counter change could not be completed. Refresh and check its current revision. Your edits are retained.",
        );
    } finally {
      if (generation.current === rev) {
        pending.current = false;
        setOperation(null);
      }
    }
  };
  return (
    <ContentSection>
      <RewardResourceTabs
        value={provider}
        disabled={operation === "save" || operation === "forget"}
        onValueChange={setProvider}
      />

      <div {...stylex.props(styles.actions)}>
        <SectionActions>
          <Button
            ref={refreshButton}
            aria-label="Refresh reward counters"
            title="Refresh reward counters"
            size="small"
            variant="secondary"
            disabled={!active || busy}
            onClick={() => void refresh()}
          >
            <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
          </Button>
        </SectionActions>
        <Button
          size="small"
          variant="secondary"
          disabled={
            !active ||
            busy ||
            !!draft ||
            !list?.canEdit ||
            !list.current ||
            list.counterCount >= list.limit
          }
          onClick={(event) => {
            if (list?.current) {
              editTrigger.current = event.currentTarget;
              editFocus.current = "editor";
              setConfirm(null);
              setDraft({
                expected: null,
                expectedIdentity: list.current,
                rewardId: "",
                persistTotal: false,
                persistUsers: false,
              });
              setError("");
              setNotice("");
            }
          }}
        >
          {provider === "twitch-power-up"
            ? "Add power-up counter"
            : "Add reward counter"}
        </Button>
      </div>
      {busy && !list && (
        <Text size="small" tone="muted">
          Loading reward counters…
        </Text>
      )}
      {list && (
        <>
          <Text size="small" tone="muted">
            {list.counterCount} / {list.limit} counters across providers ·{" "}
            {list.userCount} / {list.userLimit} viewer records. At capacity,
            reward intake can stop and report a delivery gap. Forget unused
            counters to free space.
          </Text>
          {(provider === "kick" || provider === "twitch-power-up") && (
            <Text size="small" tone="muted">
              Kick rewards and Twitch power-ups share up to 100,000 redemption
              observations for 30 days to prevent duplicate counts. Forgetting
              counters does not clear this history. If delivery is held, use
              Retry blocked event after space is available.
            </Text>
          )}
          {!list.canEdit && (
            <Text size="small" tone="muted">
              Connect {providerNames[provider]} to add or edit counters.
              Retained counters can still be forgotten.
            </Text>
          )}
          {!list.records.length && (
            <Text size="small" tone="muted">
              No counters yet. A new custom redemption creates one
              automatically, or add one now to choose persistence first.
            </Text>
          )}
          {!!list.records.length && (
            <section
              aria-label="Saved reward counters"
              {...stylex.props(styles.scroll)}
            >
              <ul {...stylex.props(styles.list)}>
                {list.records.map((row) => (
                  <li key={row.id} {...stylex.props(styles.row)}>
                    <div {...stylex.props(styles.description)}>
                      <Text size="small" title={row.rewardId}>
                        {row.rewardId}
                      </Text>
                      <Text size="small" tone="muted">
                        Account {row.accountId} · Total {row.total} ·{" "}
                        {row.userCount} viewer{" "}
                        {row.userCount === 1 ? "record" : "records"}
                      </Text>
                      <Text size="small" tone="muted">
                        Total:{" "}
                        {row.persistTotal
                          ? "kept across restarts"
                          : "clears on startup"}{" "}
                        · Viewers:{" "}
                        {row.persistUsers
                          ? "kept across restarts"
                          : "clear on startup"}
                      </Text>
                      {row.provider === "twitch" &&
                        (row.twitchPolicy?.subscriberOnly ||
                          row.twitchPolicy?.bypassQueue) && (
                          <Text size="small" tone="muted">
                            {row.twitchPolicy.subscriberOnly
                              ? "Subscriber actions only"
                              : "All viewers"}{" "}
                            ·{" "}
                            {row.twitchPolicy.bypassQueue
                              ? "Queue concurrency bypassed"
                              : "Queue concurrency respected"}
                          </Text>
                        )}
                    </div>
                    <div {...stylex.props(styles.actions)}>
                      <Button
                        size="small"
                        variant="secondary"
                        aria-label={`Edit counter ${row.rewardId}`}
                        disabled={
                          !active ||
                          busy ||
                          !!draft ||
                          !list.canEdit ||
                          list.current?.accountId !== row.accountId
                        }
                        onClick={(event) => {
                          editTrigger.current = event.currentTarget;
                          editFocus.current = "editor";
                          setConfirm(null);
                          setDraft(counterSettings(row));
                          setError("");
                          setNotice("");
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        ref={(button) => {
                          if (button) forgetButtons.current.set(row.id, button);
                          else forgetButtons.current.delete(row.id);
                        }}
                        size="small"
                        variant="secondary"
                        aria-label={`Forget counter ${row.rewardId}`}
                        aria-description={`${providerNames[row.provider]} account ${row.accountId}`}
                        disabled={
                          !active ||
                          busy ||
                          row.id === draft?.expected?.counterId
                        }
                        onClick={(event) => {
                          forgetFocus.current = event.currentTarget;
                          setConfirm(row);
                          setError("");
                        }}
                      >
                        Forget
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {draft && (
        <div {...stylex.props(styles.editor)}>
          <Text size="small">
            {draft.expectedIdentity.provider === "twitch-power-up"
              ? draft.expected
                ? "Edit power-up counter"
                : "New power-up counter"
              : draft.expected
                ? "Edit reward settings"
                : "New reward counter"}{" "}
            · {providerNames[draft.expectedIdentity.provider]} account{" "}
            {draft.expectedIdentity.accountId}
          </Text>
          {!draft.expected && sameAccount && (
            <RewardChoice
              key={accountKey}
              client={client}
              active={active}
              account={account}
              provider={draft.expectedIdentity.provider}
              value={draft.rewardId}
              disabled={busy}
              change={(rewardId) => setDraft({ ...draft, rewardId })}
            />
          )}
          <Field
            size="reading"
            label={
              draft.expectedIdentity.provider === "twitch-power-up"
                ? "Power-up ID"
                : "Reward ID"
            }
          >
            <Input
              ref={rewardInput}
              aria-label={
                draft.expectedIdentity.provider === "twitch-power-up"
                  ? "Counter power-up ID"
                  : "Counter reward ID"
              }
              maxLength={512}
              value={draft.rewardId}
              disabled={busy || !!draft.expected}
              onChange={(event) =>
                setDraft({ ...draft, rewardId: event.target.value })
              }
            />
          </Field>
          {!draft.rewardId && (
            <Text size="small" tone="warning">
              Choose a{" "}
              {draft.expectedIdentity.provider === "twitch-power-up"
                ? "power-up"
                : "reward"}{" "}
              or enter its exact ID.
            </Text>
          )}
          <CheckboxField
            ref={keepTotal}
            label="Keep total across Live restarts"
            checked={draft.persistTotal}
            disabled={busy}
            onCheckedChange={(persistTotal) =>
              setDraft({ ...draft, persistTotal })
            }
          />
          <CheckboxField
            label="Keep viewer counts across Live restarts"
            checked={draft.persistUsers}
            disabled={busy}
            onCheckedChange={(persistUsers) =>
              setDraft({ ...draft, persistUsers })
            }
          />
          {draft.expectedIdentity.provider === "twitch" && (
            <>
              <CheckboxField
                label="Run reward actions for subscribers only"
                checked={draft.twitchPolicy?.subscriberOnly ?? false}
                disabled={busy}
                onCheckedChange={(subscriberOnly) =>
                  setDraft({
                    ...draft,
                    twitchPolicy: {
                      subscriberOnly,
                      bypassQueue: draft.twitchPolicy?.bypassQueue ?? false,
                    },
                  })
                }
              />
              {draft.twitchPolicy?.subscriberOnly &&
                sameAccount &&
                !account?.scopes.includes("channel:read:subscriptions") && (
                  <Text size="small" tone="warning">
                    Update Twitch permissions in Connections to allow subscriber
                    reads. Reward actions stay blocked until subscriber
                    eligibility can be confirmed.
                  </Text>
                )}
              <CheckboxField
                label="Bypass reward action queue concurrency"
                checked={draft.twitchPolicy?.bypassQueue ?? false}
                disabled={busy}
                onCheckedChange={(bypassQueue) =>
                  setDraft({
                    ...draft,
                    twitchPolicy: {
                      bypassQueue,
                      subscriberOnly:
                        draft.twitchPolicy?.subscriberOnly ?? false,
                    },
                  })
                }
              />
              <Text size="small" tone="muted">
                Subscriber checks use the current Twitch relationship when a
                redemption is received. Unconfirmed eligibility does not run an
                action. Queue bypass keeps the global worker limit and explicit
                queue pause in effect. These rules change local automation
                intake; Twitch still accepts the redemption.
              </Text>
            </>
          )}
          {!busy && list && !sameAccount && (
            <Text size="small" tone="warning">
              {sameProvider
                ? "Reconnect the original account before saving these retained edits."
                : `Return to ${providerNames[draft.expectedIdentity.provider]} to finish this edit or cancel it to start another.`}
            </Text>
          )}
          {sameAccount && stale && (
            <Text size="small" tone="warning">
              This counter changed or was removed. Copy your edits, then cancel
              and reopen the counter.
            </Text>
          )}
          <Text size="small" tone="muted">
            Saving persistence settings preserves current counts. Clearing
            happens on the next Live startup for each option left off.
          </Text>
          <div {...stylex.props(styles.actions)}>
            <SaveStatus
              state={saving ? "saving" : dirty ? "unsaved" : "saved"}
            />
            <Button
              size="small"
              loading={saving}
              disabled={!canSave}
              onClick={() => void mutate("save")}
            >
              Save counter settings
            </Button>
            <Button
              size="small"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                editFocus.current = "trigger";
                setDraft(null);
                if (list) setError("");
              }}
            >
              Cancel counter edit
            </Button>
          </div>
        </div>
      )}
      {confirm && (
        <ConfirmDialog
          title={`Forget counter for “${confirm.rewardId}” on ${providerNames[confirm.provider]} account ${confirm.accountId}?`}
          description={`This removes its total and viewer records and frees storage. A future redemption can create the counter again with both persistence options off.${confirm.provider === "twitch" ? " Twitch subscriber and queue policies are also removed." : ""}`}
          confirmLabel="Confirm forget counter"
          finalFocus={forgetFocus}
          busy={busy}
          error={error}
          disabled={
            !active ||
            !list?.records.some(
              (row) =>
                row.id === confirm.id && row.revision === confirm.revision,
            )
          }
          onClose={() => setConfirm(null)}
          onConfirm={() => void mutate("forget")}
        />
      )}
      {notice && <Text size="small">{notice}</Text>}
      {error && !confirm && <OperationError message={error} />}
      <Inspector title="Reward counters details" label="Details">
        <Text size="small" tone="muted">
          Local totals count observed new redemptions. By default, total and
          viewer counts clear when Live starts. Reconnecting{" "}
          {providerNames[provider]} does not clear them.
        </Text>
        <Text size="small" tone="muted">
          Keeping counts changes local storage only. It does not change{" "}
          {providerNames[provider]}{" "}
          {provider === "twitch-power-up" ? "power-ups" : "rewards"}.
        </Text>
      </Inspector>
    </ContentSection>
  );
}
const styles = stylex.create({
  scroll: {
    maxHeight: "min(36dvh, 400px)",
    overflowY: "auto",
    paddingBlock: space.xs,
    paddingInline: space.xs,
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
    marginBlock: 0,
    paddingInline: 0,
    listStyle: "none",
  },
  actions: {
    display: "flex",
    gap: space.sm,
    flexWrap: "wrap",
    alignItems: "center",
  },
  row: { display: "flex", gap: space.md, alignItems: "center" },
  description: {
    minWidth: 0,
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    overflowWrap: "anywhere",
  },
  editor: { display: "flex", flexDirection: "column", gap: space.md },
});
