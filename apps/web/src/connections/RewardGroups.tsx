import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { space } from "../ui/tokens.stylex";
import { SearchPicker } from "../ui/SearchPicker";
import { useLayoutEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  RewardGroupSaveSchema,
  RewardGroupNameSchema,
  type AudienceResources,
  type AccountConnection,
  type RewardCounterProvider,
  KickRewardIdSchema,
  type RewardGroup,
  type RewardGroupList,
  type RewardGroupSummary,
  rewardAccountProvider,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import {
  RewardResourceTabs,
  resourceNames as providerNames,
} from "./RewardResourceTabs";
import { PowerUpPicker } from "../automation/twitch/PowerUpPicker";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Field, Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
type Draft = {
  expected: null | { groupId: string; revision: number };
  identity: {
    provider: RewardCounterProvider;
    accountId: string;
    clientId: string;
  };
  name: string;
  rewardIds: string[];
};
export function RewardGroups({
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
    (a) => a.provider === rewardAccountProvider(provider),
  );
  const accountKey = JSON.stringify([
    provider,
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const [rewards, setRewards] = useState<AudienceResources["rewards"]>([]);
  const generation = useRef(0),
    pending = useRef(false);
  const [list, setList] = useState<RewardGroupList | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null),
    [member, setMember] = useState(""),
    [confirm, setConfirm] = useState<RewardGroupSummary | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], accountKey)
  ) {
    setPreviousInputs([client, active, accountKey, provider]);
    setList(null);
    setConfirm(null);
    setError("");
    setNotice("");
    setBusy(active);
  }
  useLayoutEffect(() => {
    const rev = ++generation.current;
    const controller = new AbortController();

    pending.current = false;
    if (active)
      void client
        .request(
          "/api/accounts/reward-groups/list",
          { provider },
          { signal: controller.signal },
        )
        .then(
          (value) => {
            if (generation.current === rev) setList(value);
          },
          () => {
            if (generation.current === rev)
              setError("Reward groups are unavailable. Refresh to try again.");
          },
        )
        .finally(() => {
          if (generation.current === rev) setBusy(false);
        });
    return () => {
      generation.current = generation.current + 1;
      controller.abort();
    };
  }, [client, active, accountKey, provider]);
  const editing = !!draft;
  const [previousInputs1, setPreviousInputs1] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs1 === null ||
    !Object.is(previousInputs1[0], client) ||
    !Object.is(previousInputs1[1], active) ||
    !Object.is(previousInputs1[2], accountKey) ||
    !Object.is(previousInputs1[3], editing)
  ) {
    setPreviousInputs1([
      client,
      active,
      accountKey,
      editing,
      provider,
      account?.status,
      account?.scopes,
      draft?.identity.provider,
    ]);
    setRewards([]);
  }
  useLayoutEffect(() => {
    if (
      !editing ||
      provider === "twitch-power-up" ||
      draft?.identity.provider !== provider ||
      !active ||
      account?.status !== "connected" ||
      !account.scopes.some(
        (scope) =>
          scope === "channel:read:redemptions" ||
          scope === "channel:manage:redemptions" ||
          scope === "channel:rewards:read" ||
          scope === "channel:rewards:write",
      )
    )
      return;
    const controller = new AbortController();
    void client
      .request(
        "/api/accounts/audience",
        { provider, section: "rewards" },
        { signal: controller.signal },
      )
      .then(
        (value) => {
          if (
            !controller.signal.aborted &&
            value.provider === provider &&
            value.section === "rewards"
          )
            setRewards(
              value.data.filter((row) => provider === "kick" || row.manageable),
            );
        },
        () => {},
      );
    return () => controller.abort();
  }, [
    client,
    active,
    accountKey,
    editing,
    provider,
    account?.status,
    account?.scopes,
    draft?.identity.provider,
  ]);
  async function refresh() {
    if (pending.current) return;
    const rev = generation.current;
    setBusy(true);
    setError("");
    try {
      const value = await client.request("/api/accounts/reward-groups/list", {
        provider,
      });
      if (generation.current === rev) setList(value);
    } catch {
      if (generation.current === rev) {
        setList(null);
        setError("Groups could not be refreshed. Your edits are unchanged.");
      }
    } finally {
      if (generation.current === rev) setBusy(false);
    }
  }
  async function edit(row: RewardGroupSummary) {
    if (pending.current) return;
    const rev = generation.current;
    setBusy(true);
    setError("");
    try {
      const value = await client.request("/api/accounts/reward-groups/get", {
        groupId: row.id,
      });
      if (generation.current !== rev) return;
      if (value.id !== row.id)
        throw Error("The group response did not match the selection.");
      setDraft(fromRow(value));
      setMember("");
      setConfirm(null);
    } catch {
      if (generation.current === rev)
        setError("This group could not be loaded. Refresh to try again.");
    } finally {
      if (generation.current === rev) setBusy(false);
    }
  }
  function fromRow(row: RewardGroup): Draft {
    return {
      expected: { groupId: row.id, revision: row.revision },
      identity: {
        provider: row.provider,
        accountId: row.accountId,
        clientId: row.clientId,
      },
      name: row.name,
      rewardIds: [...row.rewardIds],
    };
  }
  const editable = !!(active && list?.canEdit && list.current);
  const matches =
    draft &&
    list?.current &&
    draft.identity.provider === list.current.provider &&
    draft.identity.accountId === list.current.accountId &&
    draft.identity.clientId === list.current.clientId;
  const save = draft
    ? {
        expected: draft.expected,
        expectedIdentity: draft.identity,
        name: draft.name,
        rewardIds: draft.rewardIds,
      }
    : null;
  const valid = save && Schema.is(RewardGroupSaveSchema)(save);
  async function mutate(action: "save" | "forget") {
    if (pending.current) return;
    if (action === "save" && (!save || !valid || !matches || !editable)) return;
    if (action === "forget" && !confirm) return;
    const rev = generation.current;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "save" && save)
        await client.request("/api/accounts/reward-groups/save", {
          id: crypto.randomUUID(),
          issuedAt: Date.now(),
          save,
        });
      else if (confirm)
        await client.request("/api/accounts/reward-groups/forget", {
          id: crypto.randomUUID(),
          issuedAt: Date.now(),
          groupId: confirm.id,
          expectedRevision: confirm.revision,
          confirmed: true,
        });
      if (generation.current !== rev) return;
      setNotice(
        action === "save"
          ? "Group saved."
          : "Group forgotten. Provider rewards are unchanged.",
      );
      setDraft(null);
      setMember("");
      setConfirm(null);
      try {
        const value = await client.request("/api/accounts/reward-groups/list", {
          provider,
        });
        if (generation.current === rev) setList(value);
      } catch {
        if (generation.current === rev) {
          setList(null);
          setError("The change succeeded, but groups could not be refreshed.");
        }
      }
    } catch (reason) {
      if (generation.current === rev)
        setError(
          reason instanceof Error
            ? reason.message
            : "The group could not be changed. Your edits are unchanged.",
        );
    } finally {
      if (generation.current === rev) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <ContentSection>
      <RewardResourceTabs value={provider} onValueChange={setProvider} />

      <Text size="small" tone="muted">
        {list
          ? `${list.groupCount} / ${list.limit} groups across providers · up to ${list.memberLimit} rewards each`
          : busy
            ? "Loading reward groups…"
            : "Refresh to load groups."}
      </Text>
      <SectionActions>
        <Button
          aria-label="Refresh groups"
          title="Refresh groups"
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
        disabled={
          !editable || busy || !!draft || (list?.groupCount ?? 256) >= 256
        }
        onClick={() => {
          if (list?.current) {
            setDraft({
              expected: null,
              identity: list.current,
              name: "",
              rewardIds: [],
            });
            setMember("");
            setConfirm(null);
            setError("");
          }
        }}
      >
        New group
      </Button>
      {list && !list.canEdit && (
        <Text size="small" tone="muted">
          Connect {providerNames[provider]} to create or edit groups. Retained
          groups can still be forgotten.
        </Text>
      )}
      {error && (
        <Text size="small" tone="danger" role="alert">
          {error}
        </Text>
      )}
      {notice && <Text size="small">{notice}</Text>}
      {list?.records.map((row) => (
        <div key={row.id} {...stylex.props(styles.row)}>
          <div {...stylex.props(styles.details)}>
            <Text title={row.name} xstyle={styles.identifier}>
              {row.name}
            </Text>
            <Text size="small" tone="muted">
              {row.memberCount} {row.memberCount === 1 ? "reward" : "rewards"} ·
              revision {row.revision} · account {row.accountId}
              {list.current?.accountId === row.accountId &&
              list.current.clientId !== row.clientId
                ? " · another application"
                : ""}
            </Text>
          </div>
          <div {...stylex.props(styles.actions)}>
            <Button
              size="small"
              variant="secondary"
              disabled={
                busy ||
                !!draft ||
                !editable ||
                row.accountId !== list.current?.accountId ||
                row.clientId !== list.current.clientId
              }
              aria-label={`Edit ${row.name}`}
              onClick={() => void edit(row)}
            >
              Edit
            </Button>
            <Button
              size="small"
              variant="secondary"
              disabled={!active || busy || !!draft}
              aria-label={`Forget ${row.name}`}
              onClick={() => setConfirm(row)}
            >
              Forget
            </Button>
          </div>
        </div>
      ))}
      {draft && (
        <>
          <Text size="small" tone="muted">
            Editing {providerNames[draft.identity.provider]} group · account{" "}
            {draft.identity.accountId}
          </Text>
          <Field size="reading" label="Group name" layout="row">
            <Input
              aria-label="Group name"
              maxLength={100}
              value={draft.name}
              disabled={busy}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
            />
          </Field>
          {draft.name !== "" &&
            !Schema.is(RewardGroupNameSchema)(draft.name) && (
              <Text size="small" tone="warning">
                Enter a group name of 1–100 characters, with no control
                characters or blank-only text.
              </Text>
            )}
          <Text size="small" tone="muted">
            {draft.rewardIds.length} / 50{" "}
            {draft.identity.provider === "twitch-power-up"
              ? "power-ups"
              : "rewards"}
            . IDs remain saved even when unavailable.
          </Text>
          {draft.rewardIds.map((id) => (
            <div key={id} {...stylex.props(styles.member)}>
              <Text size="small" title={id} xstyle={styles.identifier}>
                {rewards.find((reward) => reward.id === id)?.title ?? id}
              </Text>
              <Button
                size="small"
                variant="secondary"
                disabled={busy}
                aria-label={`Remove ${draft.identity.provider === "twitch-power-up" ? "power-up" : "reward"} ${id}`}
                onClick={() =>
                  setDraft({
                    ...draft,
                    rewardIds: draft.rewardIds.filter((value) => value !== id),
                  })
                }
              >
                Remove
              </Button>
            </div>
          ))}
          {rewards.length > 0 && (
            <Field size="reading" label="Choose reward" layout="row">
              <SearchPicker
                disabled={busy}
                label="Group reward"
                searchLabel="Find reward"
                options={rewards.map((reward) => ({
                  key: reward.id,
                  label: reward.title,
                }))}
                value={undefined}
                fallback={`Choose a ${providerNames[provider]} reward`}
                onSelect={(item) => setMember(item.key)}
              />
            </Field>
          )}
          {draft.identity.provider === "twitch-power-up" && matches && (
            <PowerUpPicker
              client={client}
              account={account}
              active={active}
              disabled={busy}
              manageableOnly
              value={member}
              change={setMember}
            />
          )}
          <Field
            size="reading"
            label={
              draft.identity.provider === "twitch-power-up"
                ? "Power-up ID"
                : "Reward ID"
            }
            layout="row"
          >
            <Input
              aria-label={
                draft.identity.provider === "twitch-power-up"
                  ? "Group member power-up ID"
                  : "Group member reward ID"
              }
              maxLength={draft.identity.provider === "kick" ? 26 : 512}
              value={member}
              disabled={busy}
              onChange={(event) => setMember(event.target.value)}
            />
          </Field>
          {member &&
            draft.identity.provider === "kick" &&
            !Schema.is(KickRewardIdSchema)(member) && (
              <Text size="small" tone="warning">
                Enter an exact Kick reward ULID before adding it.
              </Text>
            )}
          <Button
            size="small"
            variant="secondary"
            disabled={
              busy ||
              !member ||
              (draft.identity.provider === "kick" &&
                !Schema.is(KickRewardIdSchema)(member)) ||
              draft.rewardIds.includes(
                draft.identity.provider === "kick"
                  ? member.toUpperCase()
                  : member,
              ) ||
              draft.rewardIds.length >= 50
            }
            onClick={() => {
              setDraft({
                ...draft,
                rewardIds: [
                  ...draft.rewardIds,
                  draft.identity.provider === "kick"
                    ? member.toUpperCase()
                    : member,
                ],
              });
              setMember("");
            }}
          >
            {draft.identity.provider === "twitch-power-up"
              ? "Add power-up"
              : "Add reward"}
          </Button>
          <Text size="small" tone="muted">
            If a member belongs to another group, remove it there and save that
            group first.
          </Text>
          {!matches && list && (
            <Text size="small" tone="warning">
              These unfinished edits belong to another account or application.
              Reconnect it to save, or cancel this edit.
            </Text>
          )}
          <Button
            size="small"
            disabled={busy || !editable || !matches || !valid || member !== ""}
            onClick={() => void mutate("save")}
          >
            Save group
          </Button>
          <Button
            size="small"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setDraft(null);
              setMember("");
              setError("");
            }}
          >
            Cancel group edit
          </Button>
        </>
      )}
      {confirm && (
        <>
          <Text size="small">
            Forget “{confirm.name}”? This removes local membership, not provider
            rewards. Saved actions will need a group. Work already preparing is
            not cancelled.
          </Text>
          <Button
            size="small"
            disabled={busy}
            onClick={() => void mutate("forget")}
          >
            Confirm forget group
          </Button>
          <Button
            size="small"
            variant="secondary"
            disabled={busy}
            onClick={() => setConfirm(null)}
          >
            Keep group
          </Button>
        </>
      )}
      <Inspector title="Reward groups details" label="Details">
        <Text size="small" tone="muted">
          Groups belong to the selected account and application. Each{" "}
          {provider === "twitch-power-up" ? "power-up" : "reward"} can belong to
          one group.
        </Text>
      </Inspector>
    </ContentSection>
  );
}

const styles = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space.sm,
    paddingBlock: space.sm,
  },
  details: {
    minWidth: 0,
    flex: "1 1 180px",
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
  },
  actions: { display: "flex", gap: space.xs },
  member: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  identifier: { overflowWrap: "anywhere", minWidth: 0 },
});
