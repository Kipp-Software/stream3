import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as Schema from "effect/Schema";
import * as stylex from "@stylexjs/stylex";
import { ApiError, type Stream3Client } from "@stream3/client";
import {
  TwitchPyramidConfigureSchema,
  twitchPyramidAttemptLifetimeMs,
  type TwitchPyramidConfigure,
  type TwitchPyramidStatus,
  type AccountConnection,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Field, Input } from "../ui/Field";
import { CheckboxField } from "../ui/Checkbox";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { space } from "../ui/tokens.stylex";
type Draft = Omit<TwitchPyramidConfigure, "minimumWidth"> & {
  minimumWidth: string;
};
const recognitionText = {
  inactive:
    "Recognition is not active. Enabled settings alone do not start it; publish a matching trigger and receive authenticated public chat.",
  starting:
    "Recognition is waiting for chat continuity and known emote metadata. No completed pyramid is implied.",
  observing:
    "Recognition is observing authenticated public chat. Only qualified sequences emit events; unknown emote metadata can interrupt an attempt.",
  "metadata-gap":
    "Emote metadata is unavailable or ambiguous. The current attempt was discarded quietly. Check channel emote observations in Connections, then begin a new sequence.",
  "storage-unavailable":
    "Recognition storage is unavailable. Restore local storage and review delivery diagnostics; existing counts are preserved.",
  capacity:
    "A Pyramid recognition limit was reached. Existing records are retained. Disable recognition to stop accumulating new statistics; records are not automatically evicted.",
};
export function TwitchPyramids({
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
  const expanded = active,
    [status, setStatus] = useState<TwitchPyramidStatus | null>(null),
    [draft, setDraft] = useState<Draft | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [refresh, setRefresh] = useState(0);
  const generation = useRef(0),
    controller = useRef<AbortController | null>(null),
    pending = useRef(false);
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
    setError("");
    setNotice("");
    setBusy(active && expanded);
  }
  useEffect(() => {
    const current = ++generation.current,
      scope = new AbortController();
    controller.current = scope;
    pending.current = false;

    if (active && expanded)
      void client
        .request(
          "/api/accounts/twitch/pyramids/status",
          {},
          { signal: scope.signal },
        )
        .then(
          (value) => {
            if (generation.current === current) setStatus(value);
          },
          () => {
            if (generation.current === current)
              setError(
                "Pyramid settings are unavailable. Refresh to try again; your edits are retained.",
              );
          },
        )
        .finally(() => {
          if (generation.current === current) setBusy(false);
        });
    return () => {
      generation.current = generation.current + 1;
      scope.abort();
    };
  }, [client, active, expanded, refresh, identity]);
  let configure: TwitchPyramidConfigure | undefined;
  if (draft && /^\d+$/.test(draft.minimumWidth))
    try {
      configure = Schema.decodeUnknownSync(TwitchPyramidConfigureSchema)({
        ...draft,
        minimumWidth: Number(draft.minimumWidth),
      });
    } catch {}
  const same =
    !!draft &&
    !!status &&
    status.status !== "disconnected" &&
    draft.accountId === status.accountId;
  const settingsRevision =
    status?.status === "configured" ? status.settingsRevision : null;
  const stale = same && draft.expectedSettingsRevision !== settingsRevision;
  async function save() {
    if (
      !draft ||
      !configure ||
      !same ||
      stale ||
      busy ||
      pending.current ||
      !controller.current ||
      !status
    )
      return;
    const current = generation.current;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const state = await client.request(
        "/api/accounts/twitch/pyramids/configure",
        { id: crypto.randomUUID(), issuedAt: Date.now(), configure },
        { signal: controller.current.signal },
      );
      if (generation.current === current) {
        setStatus({
          status: "configured",
          ...state,
          limit: status.limit,
          userLimit: status.userLimit,
        });
        setDraft(null);
        setNotice(
          "Pyramid settings saved. Local totals are preserved. Changed settings discard in-progress attempts quietly. Refresh to read recognition status.",
        );
      }
    } catch (reason) {
      if (generation.current === current)
        setError(
          reason instanceof ApiError &&
            reason.status >= 400 &&
            reason.status < 500
            ? `${reason.message.slice(0, 1000)} Your edits are retained. Refresh settings before trying again.`
            : "The settings change could not be confirmed. Refresh and review current settings before trying again. Your edits are retained.",
        );
    } finally {
      if (generation.current === current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <ContentSection>
      {busy && !status && (
        <Text size="small" tone="muted">
          Reading Pyramid settings…
        </Text>
      )}
      {status?.status === "disconnected" && (
        <Text size="small" tone="muted">
          Connect Twitch to configure Pyramid recognition.
        </Text>
      )}
      {status?.status === "unconfigured" && (
        <Text size="small" tone="muted">
          No Pyramid settings for account {status.accountId}. A new native
          configuration starts disabled, with minimum width 3 and shared-chat
          participation off until you save.
        </Text>
      )}
      {status?.status === "configured" && (
        <>
          <Text size="small">
            {status.enabled ? "Enabled" : "Disabled"} · Minimum width{" "}
            {status.minimumWidth} · Shared chat{" "}
            {status.sharedChatParticipation ? "included" : "ignored"}
          </Text>
          <Text
            size="small"
            tone={
              status.recognition === "metadata-gap" ||
              status.recognition === "storage-unavailable" ||
              status.recognition === "capacity"
                ? "warning"
                : "muted"
            }
          >
            {status.recognition
              ? recognitionText[status.recognition]
              : "Recognition status has not been read for these settings. Refresh to check; enabled does not mean receiving."}
          </Text>
          {status.recognitionError && (
            <Text size="small" tone="warning">
              {status.recognitionError}
            </Text>
          )}
        </>
      )}
      {status && status.status !== "disconnected" && (
        <Text size="small" tone="muted">
          Account {status.accountId} · Up to {status.limit} retained accounts
          and {status.userLimit} user statistics. Totals describe locally
          observed pyramids, not Twitch lifetime activity. Clearing user history
          does not reset them.
        </Text>
      )}
      <div {...stylex.props(styles.actions)}>
        <SectionActions>
          <Button
            aria-label="Refresh Pyramid settings"
            title="Refresh Pyramid settings"
            size="small"
            variant="secondary"
            disabled={busy}
            onClick={() => setRefresh((value) => value + 1)}
          >
            <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
          </Button>
        </SectionActions>
        {status && status.status !== "disconnected" && !draft && (
          <Button
            size="small"
            disabled={busy}
            onClick={() => {
              setDraft({
                accountId: status.accountId,
                expectedSettingsRevision: settingsRevision,
                enabled:
                  status.status === "configured" ? status.enabled : false,
                minimumWidth:
                  status.status === "configured"
                    ? String(status.minimumWidth)
                    : "3",
                sharedChatParticipation:
                  status.status === "configured"
                    ? status.sharedChatParticipation
                    : false,
              });
              setError("");
              setNotice("");
            }}
          >
            {status.status === "configured"
              ? "Edit Pyramid settings"
              : "Configure Pyramids"}
          </Button>
        )}
      </div>
      {draft && (
        <>
          <Text size="small" tone="muted">
            Editing account {draft.accountId}. Settings changes preserve local
            success and broken totals.
          </Text>
          <CheckboxField
            label="Enable Pyramid recognition"
            checked={draft.enabled}
            disabled={busy}
            onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
          />
          <Field size="reading" label="Minimum width">
            <Input
              aria-label="Pyramid minimum width"
              inputMode="numeric"
              maxLength={20}
              disabled={busy}
              value={draft.minimumWidth}
              onChange={(event) =>
                setDraft({ ...draft, minimumWidth: event.target.value })
              }
            />
          </Field>
          {!configure && (
            <Text size="small" tone="warning">
              Enter a whole minimum width from 2 to 100. Unfinished edits are
              retained.
            </Text>
          )}
          <CheckboxField
            label="Include shared-chat participation"
            checked={draft.sharedChatParticipation}
            disabled={busy}
            onCheckedChange={(sharedChatParticipation) =>
              setDraft({ ...draft, sharedChatParticipation })
            }
          />
          {!same && (
            <Text size="small" tone="warning">
              Reconnect the original account before saving these retained edits.
            </Text>
          )}
          {stale && (
            <>
              <Text size="small" tone="warning">
                Pyramid settings changed. Your edits remain in this form. Review
                the current settings before applying them.
              </Text>
              <Button
                size="small"
                variant="secondary"
                onClick={() =>
                  setDraft({
                    ...draft,
                    expectedSettingsRevision: settingsRevision,
                  })
                }
              >
                Apply edit to current Pyramid settings
              </Button>
            </>
          )}
          <div {...stylex.props(styles.actions)}>
            <Button
              size="small"
              disabled={busy || !configure || !same || stale}
              onClick={() => void save()}
            >
              Save Pyramid settings
            </Button>
            <Button
              size="small"
              variant="secondary"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              Cancel Pyramid edit
            </Button>
          </div>
        </>
      )}
      {error && (
        <Text size="small" tone="warning">
          {error}
        </Text>
      )}
      {notice && (
        <Text size="small" tone="muted">
          {notice}
        </Text>
      )}
      <Inspector title="Pyramid recognition details" label="Details">
        <Text size="small" tone="muted">
          Recognizes emote pyramids in authenticated public chat. Twitch, BTTV
          and FFZ emotes are supported; 7TV support is a native extension.
          Unknown or ambiguous emote codes are not treated as ordinary words.
        </Text>
        <Text size="small" tone="muted">
          Native sequences use the same starter and emote, increasing 1…N then
          decreasing to 1. Minimum width is the peak repeated-emote count.
          Shared-chat participation is an explicit setting. Gaps discard the
          attempt without inventing a breaker; saved drafts and previews do not
          recognize messages.
        </Text>
        <Text size="small" tone="muted">
          Emote codes are case-sensitive and rows use whitespace-separated
          copies. Repeated or skipped row widths and another participant
          interrupt a qualified attempt. An attempt expires{" "}
          {twitchPyramidAttemptLifetimeMs / 1000} seconds after its first row;
          the closing one-emote row does not begin another attempt.
        </Text>
        <Text size="small" tone="muted">
          Existing chat limits of 100 fragments and 10,000 characters can limit
          a particular layout below width 100. Short third-party codes can fit
          100 copies in one text fragment; the configured width does not bypass
          message limits.
        </Text>
      </Inspector>
    </ContentSection>
  );
}
const styles = stylex.create({
  actions: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.xs,
    alignItems: "center",
  },
});
