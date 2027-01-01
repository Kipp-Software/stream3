import { useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Button } from "../../ui/Button";
import { ContentSection } from "../../ui/ContentSection";
import { Dialog, DialogActions, dialogLayout } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { providerNames } from "../../ui/ProviderTabs";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import {
  styles,
  PageLinks,
  useOwnerData,
  useReview,
  time,
  describe,
  amount,
  viewerInfo,
  walletInfo,
  type Client,
  type Channel,
  type Currency,
  type Detail,
  type Member,
} from "./AudienceControls";
function Stats({
  title,
  stats,
}: {
  title: string;
  stats:
    | Detail["stats"]["lifetime"]
    | NonNullable<Detail["stats"]["currentStream"]>;
}) {
  return (
    <div {...stylex.props(styles.entry)}>
      <Text xstyle={styles.wrap}>
        <strong>{title}</strong>
      </Text>
      <Text>
        {amount(stats.watchMinutes, "observed minute")} ·{" "}
        {amount(stats.messages, "message")}
        {"streamsAttended" in stats &&
          " · " + amount(stats.streamsAttended, "stream")}
      </Text>
      <Text size="small" tone="muted">
        First seen {time(stats.firstSeenAt)} · Last seen{" "}
        {time(stats.lastSeenAt)}
      </Text>
      {stats.firstChatAt !== null && (
        <Text size="small" tone="muted">
          First chat {time(stats.firstChatAt)} · Last chat{" "}
          {time(stats.lastChatAt)}
        </Text>
      )}
    </div>
  );
}

export function ViewerDetail({
  client,
  channel,
  member,
  currencies,
  close,
}: Client & {
  channel: Channel;
  member: Member;
  currencies: readonly Currency[];
  close: () => void;
}) {
  const [cursor, page] = useState<number>();
  const [selected, setSelected] = useState("");
  const [revision, reload] = useState(0);
  const input = useMemo(
    () => ({ ...channel, userId: member.userId, cursor }),
    [channel, member, cursor],
  );
  const { value, status, refresh } = useOwnerData(client, viewerInfo, input);
  const past =
    value?.history.entries.filter(
      (stream) => stream.streamId !== value.stats.currentStream?.streamId,
    ) ?? [];
  const id = (c: Currency) => JSON.stringify([c.appId, c.definition.id]);
  const currency = currencies.find((c) => id(c) === selected) ?? currencies[0];
  return (
    <Dialog
      title="Viewer history"
      onClose={close}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <Text xstyle={styles.wrap}>
          {providerNames[channel.platform]} · {channel.accountId} ·{" "}
          {describe(member)}
        </Text>
        {status}
        {value &&
          (value.stats.lifetime.firstSeenAt === null ? (
            <Text tone="muted">No recorded participation for this viewer.</Text>
          ) : (
            <>
              <Stats title="Lifetime" stats={value.stats.lifetime} />
              {value.stats.currentStream && (
                <Stats
                  title={
                    "Current stream · " + value.stats.currentStream.streamId
                  }
                  stats={value.stats.currentStream}
                />
              )}
            </>
          ))}
        {currency && (
          <ContentSection title="Wallet">
            <Field label="Currency" layout="row">
              <Select
                value={id(currency)}
                options={currencies.map((c) => ({
                  value: id(c),
                  label:
                    c.definition.name +
                    " · " +
                    c.appId +
                    " / " +
                    c.definition.id,
                }))}
                onValueChange={setSelected}
              />
            </Field>
            <Wallet
              key={id(currency)}
              client={client}
              channel={channel}
              member={member}
              currency={currency}
              revision={revision}
            />
          </ContentSection>
        )}
        {value && !!(past.length || cursor || value.history.nextCursor) && (
          <ContentSection title="Stream attendance">
            {past.map((stream) => (
              <Stats
                key={stream.streamId}
                title={stream.streamId}
                stats={stream}
              />
            ))}
            <PageLinks
              cursor={cursor}
              next={value.history.nextCursor}
              onChange={page}
            />
          </ContentSection>
        )}
      </div>
      <DialogActions>
        <Button
          size="small"
          onClick={() => {
            refresh();
            reload((v) => v + 1);
          }}
        >
          Refresh viewer
        </Button>
        <Button size="small" onClick={close}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function Wallet({
  client,
  channel,
  member,
  currency,
  revision,
}: Client & {
  channel: Channel;
  member: Member;
  currency: Currency;
  revision: number;
}) {
  const [delta, setDelta] = useState(0);
  const wallet = useMemo(
    () => ({
      ...channel,
      userId: member.userId,
      appId: currency.appId,
      currency: currency.definition.id,
    }),
    [channel, member, currency],
  );
  const { value, status, refresh } = useOwnerData(
    client,
    walletInfo,
    wallet,
    revision,
  );
  const { review, dialog } = useReview(client, refresh, (action) => {
    if (action.kind === "adjust") setDelta(0);
  });
  const target =
    describe(member) +
    " · " +
    currency.definition.name +
    " · " +
    currency.appId +
    " · " +
    wallet.platform +
    " / " +
    wallet.accountId;
  return (
    <>
      {status}
      {value && (
        <>
          <Text>
            {amount(value.balance, "point")}
            {!currency.enabled && " · Paused"}
          </Text>
          <NumberField
            label="Add or remove points"
            min={-1000000000}
            max={1000000000}
            unit=""
            step={1}
            value={delta}
            change={setDelta}
          />
          {delta !== 0 && (
            <div {...stylex.props(styles.row)}>
              <Text
                xstyle={styles.grow}
                tone={delta + value.balance < 0 ? "danger" : "muted"}
              >
                {delta + value.balance < 0
                  ? "Balance cannot go below zero."
                  : "New balance " + (delta + value.balance).toLocaleString()}
              </Text>
              <Button
                size="small"
                disabled={delta + value.balance < 0}
                onClick={() =>
                  review({
                    label: "Adjust balance",
                    action: {
                      kind: "adjust",
                      ...wallet,
                      delta,
                      expectedBalance: value.balance,
                    },
                    description:
                      target +
                      ". Change " +
                      amount(value.balance, "point") +
                      " to " +
                      amount(value.balance + delta, "point") +
                      ". Observed minutes stay unchanged.",
                  })
                }
              >
                Adjust balance
              </Button>
            </div>
          )}
          <Text size="small" tone="muted">
            Up to 20 recent redemptions. A debit receipt cannot confirm playback
            on stream.
          </Text>
          {!value.receipts.length && <Text>No redemptions.</Text>}
          {value.receipts.map((receipt) => (
            <div key={receipt.transactionId} {...stylex.props(styles.row)}>
              <div {...stylex.props(styles.entry, styles.grow)}>
                <Text>
                  {time(receipt.at)} · {amount(receipt.amount, "point")} ·{" "}
                  {receipt.pending ? "delivery queued" : receipt.status}
                </Text>
                <Text size="small" tone="muted" xstyle={styles.wrap}>
                  {receipt.transactionId}
                </Text>
              </div>
              {receipt.status === "redeemed" && (
                <Button
                  variant="quiet"
                  size="small"
                  onClick={() =>
                    review({
                      label: "Refund points",
                      action: {
                        kind: "refund",
                        ...wallet,
                        transactionId: receipt.transactionId,
                        expectedPending: receipt.pending,
                        expectedAmount: receipt.amount,
                      },
                      description:
                        target +
                        ". Return " +
                        amount(receipt.amount, "point") +
                        " for " +
                        receipt.transactionId +
                        (receipt.pending
                          ? "? This cancels the queued delivery."
                          : "? This does not reverse an effect that already played."),
                    })
                  }
                >
                  Refund
                </Button>
              )}
            </div>
          ))}
        </>
      )}
      {dialog}
    </>
  );
}
