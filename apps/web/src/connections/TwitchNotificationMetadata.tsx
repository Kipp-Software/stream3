import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  TwitchIrcMetadataStatus,
  TwitchSubscriptionInventory,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
const degradedReasons = {
  authentication:
    "IRC authentication was refused. Reconnect the primary Twitch account.",
  connection:
    "The optional IRC connection was interrupted. Its owner will reconnect while needed.",
  protocol:
    "IRC metadata could not be read safely. Optional facts remain unavailable.",
  capacity:
    "The optional metadata buffer reached its limit. Missing details remain unavailable; base notifications continue independently.",
  "login-unavailable":
    "The primary account’s verified login is unavailable. Reconnect Twitch before receiving optional IRC details.",
};
function description(state: TwitchIrcMetadataStatus): string {
  switch (state.status) {
    case "disconnected":
      return "Connect the primary Twitch account to receive optional notification details.";
    case "inactive":
      return "Optional IRC metadata is not running. It is used only when receiving is enabled and deployed matching triggers need it.";
    case "missing-permission":
      return "Reconnect Twitch in Connections to grant chat:read for optional IRC details. Existing EventSub notifications use their separate user:read:chat permission.";
    case "connecting":
      return "Connecting the primary account’s optional IRC metadata receiver. Base EventSub notifications remain independent.";
    case "ready":
      return "Optional IRC metadata is ready. This does not guarantee a matching detail for every notification.";
    case "degraded":
      return degradedReasons[state.reason];
  }
}
export function TwitchNotificationMetadata({
  client,
  active,
  accounts,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
}) {
  const account = accounts.find((row) => row.provider === "twitch");
  const identity = JSON.stringify([
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const expanded = active;
  const [status, setStatus] = useState<TwitchIrcMetadataStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  const [inventory, setInventory] =
    useState<TwitchSubscriptionInventory | null>(null);
  const [inventoryBusy, setInventoryBusy] = useState(false);
  const [inventoryError, setInventoryError] = useState("");
  const inventoryRequest = useRef<AbortController | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], expanded) ||
    !Object.is(previousInputs[3], refresh) ||
    !Object.is(previousInputs[4], identity)
  ) {
    setPreviousInputs([client, active, expanded, refresh, identity]);
    setStatus(null);
    setInventory(null);
    setInventoryBusy(false);
    setInventoryError("");
    setError("");
    setBusy(active && expanded);
  }
  useEffect(() => {
    const current = ++generation.current,
      controller = new AbortController();

    inventoryRequest.current?.abort();

    if (active && expanded)
      void client
        .request(
          "/api/accounts/twitch/notification-metadata/status",
          {},
          { signal: controller.signal },
        )
        .then(
          (value) => {
            if (generation.current === current) setStatus(value);
          },
          () => {
            if (generation.current === current)
              setError(
                "Optional notification metadata status is unavailable. Refresh to try again; this does not prove EventSub notifications stopped.",
              );
          },
        )
        .finally(() => {
          if (generation.current === current) setBusy(false);
        });
    return () => {
      generation.current = generation.current + 1;
      controller.abort();
      inventoryRequest.current?.abort();
    };
  }, [client, active, expanded, refresh, identity]);
  return (
    <ContentSection>
      {busy && (
        <Text size="small" tone="muted">
          Reading optional metadata status…
        </Text>
      )}
      {status && (
        <>
          <Text
            size="small"
            tone={
              status.status === "missing-permission" ||
              status.status === "degraded"
                ? "warning"
                : "muted"
            }
          >
            {description(status)}
          </Text>
          {status.status === "degraded" && status.diagnostic && (
            <Text size="small" tone="warning">
              {status.diagnostic.phase}: {status.diagnostic.code}
              {status.diagnostic.retryAt
                ? ` · retry no earlier than ${new Date(status.diagnostic.retryAt).toLocaleTimeString()}`
                : ""}
            </Text>
          )}
          {"accountId" in status && (
            <Text size="small" tone="muted">
              Primary account {status.accountId}
            </Text>
          )}
          {(status.status === "ready" || status.status === "degraded") && (
            <Text size="small" tone="muted">
              {status.entries} / 1,024 cached details. Entries expire after 60
              seconds; the cache is partial, not notification history.
            </Text>
          )}
        </>
      )}
      <Text size="small" tone="muted">
        Matching checks the message ID, receiving channel and shared origin
        where relevant, plus the corresponding event facts. Twitch does not
        guarantee ID equality across transports. The native matching wait ends
        250 ms after EventSub arrival. Missing, expired, late or conflicting
        facts remain absent; accepted events and receipt replay never gain later
        details.
      </Text>
      <Text size="small" tone="muted">
        cumulativeMonths describes the recipient’s reported tenure, including a
        known zero. It does not replace purchased monthsGifted or the gifter’s
        totalSubsGifted. Resub classification also checks the sender, tier,
        cumulative months and any supplied Prime flag. Random targeting is not
        inferred. Saving drafts or previewing actions does not start this
        receiver.
      </Text>
      <Text size="small" tone="muted">
        Chat matching also requires exact sender and complete text. IRC
        first-message evidence has provider-defined scope; it does not prove
        first-ever chat activity. Missing first-message tags remain absent.
      </Text>
      {error && (
        <Text size="small" tone="warning">
          {error}
        </Text>
      )}
      <SectionActions>
        <Button
          aria-label="Refresh notification metadata status"
          title="Refresh notification metadata status"
          size="small"
          variant="secondary"
          disabled={busy}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
        </Button>
      </SectionActions>
      <Inspector title="EventSub subscription ownership" label="Subscriptions">
        <Text size="small" tone="muted">
          Read-only snapshot of subscriptions visible to this account. Other
          sessions may belong to another app or installation; no subscriptions
          are deleted.
        </Text>
        <Button
          size="small"
          variant="secondary"
          disabled={inventoryBusy || !active}
          onClick={() => {
            const current = generation.current;
            const controller = new AbortController();
            inventoryRequest.current?.abort();
            inventoryRequest.current = controller;
            setInventoryBusy(true);
            setInventoryError("");
            void client
              .request(
                "/api/accounts/twitch/subscriptions/diagnostics",
                {},
                { signal: controller.signal },
              )
              .then(
                (value) => {
                  if (
                    generation.current === current &&
                    !controller.signal.aborted
                  )
                    setInventory(value);
                },
                (failure) => {
                  if (
                    generation.current === current &&
                    !controller.signal.aborted
                  )
                    setInventoryError(
                      failure instanceof Error
                        ? failure.message
                        : "Subscription diagnostics could not be read.",
                    );
                },
              )
              .finally(() => {
                if (
                  generation.current === current &&
                  !controller.signal.aborted
                )
                  setInventoryBusy(false);
              });
          }}
        >
          {inventoryBusy ? "Reading subscriptions…" : "Read subscriptions"}
        </Button>
        {inventoryError && (
          <Text size="small" tone="warning">
            {inventoryError}
          </Text>
        )}
        {inventory?.status === "unavailable" && (
          <Text size="small" tone="muted">
            EventSub is{" "}
            {inventory.reason === "disconnected"
              ? "disconnected"
              : "not listening"}
            . A current session is required to classify ownership.
          </Text>
        )}
        {inventory?.status === "ready" && (
          <>
            <Text size="small" tone="muted">
              {inventory.subscriptions.length} subscriptions ·{" "}
              {inventory.complete
                ? "complete response"
                : "partial response, 200-subscription limit"}{" "}
              · observed {new Date(inventory.observedAt).toLocaleTimeString()}
            </Text>
            {inventory.subscriptions.map((row) => (
              <Text key={row.id} size="small" tone="muted">
                {row.type} · {row.status} · {row.ownership} · {row.id}
              </Text>
            ))}
          </>
        )}
      </Inspector>
      <Inspector title="Notification metadata details" label="Details">
        <Text size="small" tone="muted">
          Adds Watch Streak IDs, gift recipient subscription tenure, resub Prime
          classification and supplied chat first-message/ACTION facts only when
          IRC details match EventSub exactly. It uses the primary account, not
          the bot. Opening this section does not start capture.
        </Text>
      </Inspector>
    </ContentSection>
  );
}
