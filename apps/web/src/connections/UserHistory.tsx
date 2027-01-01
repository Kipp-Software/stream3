import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  KickKnownUsersStatus,
  KickKnownUsersForget,
  TwitchKnownUsersStatus,
  TwitchKnownUsersForget,
  YoutubeKnownUsersStatus,
  YoutubeKnownUsersForget,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Text } from "../ui/Text";
const histories = {
  kick: {
    name: "Kick",
    statusPath: "/api/accounts/kick/users/status",
    forgetPath: "/api/accounts/kick/users/forget",
  },
  twitch: {
    name: "Twitch",
    statusPath: "/api/accounts/twitch/users/status",
    forgetPath: "/api/accounts/twitch/users/forget",
  },
  youtube: {
    name: "YouTube",
    statusPath: "/api/accounts/youtube/users/status",
    forgetPath: "/api/accounts/youtube/users/forget",
  },
} as const;
export function UserHistory({
  provider,
  client,
  active,
}: {
  provider: "kick" | "twitch" | "youtube";
  client: Stream3Client;
  active: boolean;
}) {
  const { name, statusPath, forgetPath } = histories[provider];
  const expanded = active,
    [state, setState] = useState<
      | KickKnownUsersStatus
      | TwitchKnownUsersStatus
      | YoutubeKnownUsersStatus
      | null
    >(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [confirmation, setConfirmation] = useState<
      | KickKnownUsersForget
      | TwitchKnownUsersForget
      | YoutubeKnownUsersForget
      | null
    >(null);
  const revision = useRef(0);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], expanded) ||
    !Object.is(previousInputs[3], refresh) ||
    !Object.is(previousInputs[4], statusPath) ||
    !Object.is(previousInputs[5], name)
  ) {
    setPreviousInputs([client, active, expanded, refresh, statusPath, name]);
    setConfirmation(null);
    setState(null);
    setError("");
    setBusy(false);
  }
  useEffect(() => {
    const current = ++revision.current,
      controller = new AbortController();

    if (active && expanded)
      void client.request(statusPath, {}, { signal: controller.signal }).then(
        (value) => {
          if (revision.current === current) setState(value);
        },
        () => {
          if (revision.current === current)
            setError(
              `${name} user history is unavailable. Refresh to try again.`,
            );
        },
      );
    return () => {
      revision.current = revision.current + 1;
      controller.abort();
    };
  }, [client, active, expanded, refresh, statusPath, name]);
  async function forget() {
    if (!confirmation || busy) return;
    const current = revision.current;
    setBusy(true);
    setError("");
    try {
      await client.request(forgetPath, {
        id: crypto.randomUUID(),
        issuedAt: Date.now(),
        forget: confirmation,
      });
      if (current === revision.current) setRefresh((value) => value + 1);
    } catch {
      if (current === revision.current)
        setError(
          "The clear could not be confirmed. Refresh history before trying again.",
        );
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }
  return (
    <ContentSection>
      {" "}
      {error && (
        <Text as="p" role="alert" size="small" tone="danger">
          {error}
        </Text>
      )}
      {expanded && !state && !error && (
        <Text as="p" size="small" tone="muted">
          Loading user history…
        </Text>
      )}
      {state && (
        <Text
          as="p"
          size="small"
          tone={state.userCount === state.userLimit ? "warning" : "muted"}
        >
          {state.userCount} / {state.userLimit} users · {state.accounts.length}{" "}
          / {state.accountLimit} accounts. At capacity, new-user chat delivery
          waits until history is cleared.
        </Text>
      )}
      {state?.accounts.length === 0 && (
        <Text as="p" size="small" tone="muted">
          No remembered {name} chat users.
        </Text>
      )}
      {state?.accounts.map((account) => (
        <div key={account.accountId}>
          <Text as="p" size="small">
            {name} · {account.accountId} · {account.userCount} users
          </Text>
          {confirmation?.accountId === account.accountId ? (
            <>
              <Text as="p" size="small" tone="warning">
                Clear all remembered users for this account? New chat can
                repopulate it.{" "}
                {provider === "youtube"
                  ? "Accepted presence snapshots keep their saved users; duplicate replay does not restore cleared observations."
                  : provider === "twitch"
                    ? "Latest and previous activity dates are cleared. Accepted user selections and activity snapshots keep their saved facts; duplicate replay does not restore cleared observations."
                    : "Accepted user selections keep their saved users."}
              </Text>
              <ActionGroup>
                <Button
                  disabled={busy}
                  loading={busy}
                  onClick={() => void forget()}
                >
                  Confirm clear
                </Button>
                <Button disabled={busy} onClick={() => setConfirmation(null)}>
                  Cancel
                </Button>
              </ActionGroup>
            </>
          ) : (
            <Button
              disabled={busy}
              onClick={() =>
                setConfirmation({
                  accountId: account.accountId,
                  expectedEpoch: account.epoch,
                  confirmed: true,
                })
              }
            >
              Clear account {account.accountId}
            </Button>
          )}
        </div>
      ))}
      <SectionActions>
        <Button
          variant="secondary"
          size="small"
          aria-label="Refresh user history"
          title="Refresh user history"
          disabled={busy}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
        </Button>
      </SectionActions>
      <Inspector title="User history details" label="Details">
        <Text as="p" size="small" tone="muted">
          {provider === "youtube"
            ? "Remembers public chat identities and last activity only while a deployed Present Viewers consumer is enabled. Optional display names, roles and current membership facts come from accepted chat; login is unavailable. This account-wide history can include activity from earlier selected chats."
            : `Remembers public user identities and last activity from authenticated ${name} chat for user selection. Private whispers are not included.`}{" "}
          This is observed public-chat history, not a current presence or video
          viewer list. Clearing does not change local groups or First Words
          history.
        </Text>
        {provider === "twitch" && (
          <Text as="p" size="small" tone="muted">
            Target information and Message events can use the latest and
            previous committed public-chat activity for this broadcaster
            account. A first observation has no prior date; this does not prove
            first-ever chat. Clearing removes both dates. Replaying the same
            accepted message does not restore them; equal or older activity does
            not advance the dates. Profile lookups and private whispers do not
            update this history.
          </Text>
        )}
        {provider === "youtube" && (
          <Text as="p" size="small" tone="muted">
            Clearing keeps retained duplicate proofs, so replaying the same
            message cannot repopulate history. At the shared raw-observation
            capacity, disabling both Message and Present Viewers consumers
            allows legacy chat to continue.
          </Text>
        )}
      </Inspector>
    </ContentSection>
  );
}
