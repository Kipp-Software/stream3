import { useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { AccountConnection, AccountProvider } from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { ContentSection } from "../../ui/ContentSection";
import { Input } from "../../ui/Field";
import { ProviderTabs, providerNames } from "../../ui/ProviderTabs";
import { Text } from "../../ui/Text";
import {
  styles,
  PageLinks,
  useOwnerData,
  useReview,
  time,
  describe,
  amount,
  dashboard,
  type Client,
  type Channel,
  type Currency,
  type Member,
} from "./AudienceControls";
import { ViewerDetail } from "./ViewerDetail";
function policy({ definition }: Currency) {
  return definition.earn
    .map((rule) => {
      const credit = amount(rule.points, "point");
      if (rule.type === "watch-time")
        return (
          credit +
          " per " +
          (rule.minutes === 1
            ? "observed minute"
            : amount(rule.minutes, "observed minute"))
        );
      return (
        credit +
        " for a chat every " +
        amount(rule.cooldownMinutes, "minute") +
        (rule.liveOnly ? " while live" : " including offline chat") +
        (rule.excludeCommands ? ", excluding commands" : ", including commands")
      );
    })
    .join(" · ");
}

export function AudienceHistory({
  client,
  accounts,
  online,
}: Client & { accounts: readonly AccountConnection[]; online: boolean }) {
  const [preferred, prefer] = useState<AccountProvider>("twitch");
  const available = accounts.filter(
    (a) => a.status === "connected" && a.accountId,
  );
  const account =
    available.find((a) => a.provider === preferred) ?? available[0];
  if (!online)
    return (
      <Text tone="muted">Reconnect to Live to manage audience history.</Text>
    );
  if (!account?.accountId)
    return (
      <Text tone="muted">
        Connect a broadcaster account to manage audience history.
      </Text>
    );
  return (
    <div {...stylex.props(styles.root)}>
      <ProviderTabs
        label="History channel"
        providers={available.map((a) => a.provider)}
        value={account.provider}
        onValueChange={prefer}
      />
      <Dashboard
        key={JSON.stringify([account.provider, account.accountId])}
        client={client}
        platform={account.provider}
        accountId={account.accountId}
        name={account.displayName}
        scopes={account.scopes}
      />
    </div>
  );
}

function Dashboard({
  client,
  platform,
  accountId,
  name,
  scopes,
}: Client & Channel & { name: string | null; scopes: readonly string[] }) {
  const [cursor, page] = useState<number>();
  const [lookup, setLookup] = useState("");
  const [member, select] = useState<Member>();
  const channel = useMemo(
    () => ({ platform, accountId }),
    [platform, accountId],
  );
  const input = useMemo(() => ({ ...channel, cursor }), [channel, cursor]);
  const { value, status, refresh } = useOwnerData(client, dashboard, input);
  const { review, dialog } = useReview(client, refresh);
  const title = (name || providerNames[platform]) + " · " + accountId;
  const evidence =
    platform === "twitch"
      ? "Minutes estimate live attendance from the Twitch chat list. Video playback cannot be verified."
      : "Only authenticated chat activity is available. Video playback and passive attendance are unavailable.";
  return (
    <>
      <div {...stylex.props(styles.row)}>
        <Text xstyle={styles.grow}>{title}</Text>
        <Button size="small" onClick={refresh}>
          Refresh
        </Button>
      </div>
      {status}
      {value && (
        <div {...stylex.props(styles.scroll)}>
          <ContentSection
            title="Audience history"
            hint={value.status.enabled ? "On" : "Off"}
            actions={
              <Button
                size="small"
                onClick={() =>
                  review({
                    action: {
                      kind: "tracking",
                      ...channel,
                      enabled: !value.status.enabled,
                    },
                    label: value.status.enabled
                      ? "Stop tracking"
                      : "Start tracking",
                    description: value.status.enabled
                      ? "Stop recording audience history for " +
                        title +
                        "? Saved history and balances will remain available."
                      : "Save viewer IDs, participation and message counts locally for " +
                        title +
                        ", even when no plugin is installed. " +
                        evidence,
                    primary: !value.status.enabled,
                  })
                }
              >
                {value.status.enabled ? "Stop tracking" : "Start tracking"}
              </Button>
            }
          >
            <Text tone="muted" size="small">
              {evidence}
            </Text>
            {value.status.enabled &&
              platform === "twitch" &&
              !scopes.includes("moderator:read:chatters") && (
                <Text tone="warning" size="small">
                  Reconnect Twitch with permission to list chatters to record
                  observed minutes.
                </Text>
              )}
            {value.status.lastError && (
              <Text role="alert" tone="warning">
                {value.status.lastError}
              </Text>
            )}
            {value.status.enabled && (
              <Text size="small" xstyle={styles.wrap}>
                {value.status.streamId
                  ? "Stream " + value.status.streamId
                  : "Waiting for a live stream"}
                {value.status.lastSampleAt !== null &&
                  " · Last sample " + time(value.status.lastSampleAt)}
              </Text>
            )}
          </ContentSection>
          {value.currencies.length > 0 && (
            <ContentSection title="Plugin currencies">
              {!value.status.enabled && (
                <Text size="small" tone="warning">
                  Start tracking this channel to earn points from attendance and
                  chat.
                </Text>
              )}
              {value.currencies.map((c) => {
                const { appId, definition, enabled, enrolled } = c;
                const retro =
                  !enrolled &&
                  definition.enrollment === "include-history" &&
                  definition.earn.some((r) => r.type === "watch-time");
                const label = enabled
                  ? "Pause currency"
                  : enrolled
                    ? "Resume currency"
                    : retro
                      ? "Enable with history"
                      : "Enable currency";
                return (
                  <div
                    key={JSON.stringify([appId, definition.id])}
                    {...stylex.props(styles.entry)}
                  >
                    <div {...stylex.props(styles.row)}>
                      <Text xstyle={styles.grow}>
                        {definition.name} · {enabled ? "Enabled" : "Paused"}
                      </Text>
                      <Button
                        size="small"
                        onClick={() =>
                          review({
                            label,
                            primary: !enabled,
                            action: {
                              kind: "currency",
                              ...channel,
                              appId,
                              currency: definition.id,
                              enabled: !enabled,
                              expectedDefinition: definition,
                            },
                            description:
                              definition.name +
                              " · " +
                              appId +
                              " · " +
                              title +
                              ". " +
                              (enabled
                                ? "Pause earning and spending. Queued rewards will be refunded. Saved history stays intact."
                                : (enrolled
                                    ? "Resume earning and spending. Activity during the pause earns no points. "
                                    : retro
                                      ? "Allow this app to credit earlier recorded watch time. "
                                      : "Start earning from activation. ") +
                                  policy(c)),
                          })
                        }
                      >
                        {label}
                      </Button>
                    </div>
                    <Text size="small" tone="muted" xstyle={styles.wrap}>
                      {appId} · {definition.id}
                    </Text>
                    <Text size="small">{policy(c)}</Text>
                    {retro && (
                      <Text size="small" tone="warning">
                        Includes recorded watch time from before activation.
                      </Text>
                    )}
                  </div>
                );
              })}
            </ContentSection>
          )}
          <ContentSection title="Viewers">
            <div {...stylex.props(styles.row)}>
              <Input
                aria-label="Viewer ID"
                placeholder="Exact viewer ID"
                maxLength={200}
                xstyle={styles.lookup}
                value={lookup}
                onChange={(e) => setLookup(e.target.value)}
              />
              <Button
                size="small"
                disabled={!lookup.trim()}
                onClick={() => select({ userId: lookup.trim(), name: null })}
              >
                Look up
              </Button>
            </div>
            {value.members.length === 0 && (
              <Text tone="muted" size="small">
                No viewers on this page.
              </Text>
            )}
            {value.members.map((person) => (
              <div key={person.userId} {...stylex.props(styles.row)}>
                <Text xstyle={styles.grow}>{describe(person)}</Text>
                <Button
                  variant="quiet"
                  size="small"
                  aria-label={"View " + (person.name || person.userId)}
                  onClick={() => select(person)}
                >
                  View
                </Button>
              </div>
            ))}
            <PageLinks
              cursor={cursor}
              next={value.nextCursor}
              onChange={page}
            />
          </ContentSection>
        </div>
      )}
      {member && value && (
        <ViewerDetail
          client={client}
          channel={channel}
          member={member}
          currencies={value.currencies}
          close={() => select(undefined)}
        />
      )}
      {dialog}
    </>
  );
}
