import {
  twitchNotificationCriteriaKind,
  parseWholeDecimal,
  type TwitchNotificationFilter,
  type AccountConnection,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";

export function NotificationTriggerEditor({
  event,
  account,
  filter,
  change,
}: {
  event: string;
  account?: AccountConnection;
  filter?: TwitchNotificationFilter;
  change: (filter: TwitchNotificationFilter | undefined) => void;
}) {
  const kind = twitchNotificationCriteriaKind(event);
  const value =
    filter ??
    (kind === "resub"
      ? { kind: "resub" as const }
      : kind === "bomb"
        ? { kind: "bomb" as const }
        : kind === "gift"
          ? { kind: "gift" as const }
          : kind === "tier"
            ? { kind: "tier" as const }
            : { kind: "range" as const });
  const range =
    value.kind === "range" || value.kind === "resub" || value.kind === "bomb"
      ? value
      : value.kind === "gift"
        ? value.milestone
        : undefined;
  const rangeFields = (label: string) => (
    <>
      {(["min", "max"] as const).map((bound) => (
        <Field
          key={bound}
          label={`${bound === "min" ? "Minimum" : "Maximum"} ${label}`}
        >
          <Input
            aria-label={`${bound} ${label}`}
            maxLength={100}
            inputMode="numeric"
            value={range?.[bound] ?? ""}
            onChange={(event) => {
              const raw = event.target.value;
              let parsed: number | string | undefined = raw || undefined;
              if (raw) {
                try {
                  parsed = parseWholeDecimal(raw, "Range");
                  if (parsed < 0) parsed = raw;
                } catch {}
              }
              const next = { ...range, [bound]: parsed };
              if (
                value.kind === "range" ||
                value.kind === "resub" ||
                value.kind === "bomb"
              )
                change({ ...value, ...next });
              else if (value.kind === "gift")
                change({ ...value, milestone: next });
            }}
          />
        </Field>
      ))}
      {range &&
        ([range.min, range.max].some((item) => typeof item === "string") ||
          (typeof range.min === "number" &&
            typeof range.max === "number" &&
            range.min > range.max)) && (
          <Text size="small" tone="warning">
            Enter nonnegative whole numbers with minimum no greater than
            maximum.
          </Text>
        )}
    </>
  );
  return (
    <>
      {account?.status !== "connected" ? null : !account.scopes.includes(
          "user:read:chat",
        ) ? (
        <Text size="small" tone="warning">
          Update Twitch permissions in Connections for chat read access.
        </Text>
      ) : null}

      {kind === "range" && (
        <>
          {rangeFields(
            event.endsWith("watch_streak") ? "watch streak" : "months",
          )}
        </>
      )}
      {(value.kind === "tier" ||
        value.kind === "gift" ||
        value.kind === "resub" ||
        value.kind === "bomb") && (
        <>
          {(value.kind === "gift" || value.kind === "bomb"
            ? (["1000", "2000", "3000"] as const)
            : (["prime", "1000", "2000", "3000"] as const)
          ).map((tier) => (
            <CheckboxField
              key={tier}
              label={tier === "prime" ? "Prime" : `Tier ${Number(tier) / 1000}`}
              checked={value.tiers?.some((item) => item === tier) ?? false}
              onCheckedChange={(checked) => {
                const selected = checked
                  ? [...(value.tiers ?? []), tier]
                  : (value.tiers ?? []).filter((item) => item !== tier);
                if (value.kind === "tier" || value.kind === "resub")
                  change({
                    ...value,
                    tiers: selected.length ? selected : undefined,
                  });
                else
                  change({
                    ...value,
                    tiers: selected.length
                      ? selected.filter(
                          (item): item is "1000" | "2000" | "3000" =>
                            item !== "prime",
                        )
                      : undefined,
                  });
              }}
            />
          ))}
        </>
      )}
      {(value.kind === "gift" || value.kind === "bomb") && (
        <>
          <Field label="Gifter">
            <Select
              value={
                value.anonymous === undefined
                  ? "any"
                  : value.anonymous
                    ? "anonymous"
                    : "public"
              }
              options={[
                { value: "any", label: "Any" },
                { value: "public", label: "Public" },
                { value: "anonymous", label: "Anonymous" },
              ]}
              onValueChange={(selected) =>
                change({
                  ...value,
                  anonymous:
                    selected === "any" ? undefined : selected === "anonymous",
                })
              }
            />
          </Field>
        </>
      )}
      {value.kind === "gift" && (
        <>
          {([1, 3, 6, 12] as const).map((month) => (
            <CheckboxField
              key={month}
              label={`${month} month${month === 1 ? "" : "s"} gifted`}
              checked={value.months?.includes(month) ?? false}
              onCheckedChange={(checked) => {
                const months = checked
                  ? [...(value.months ?? []), month]
                  : value.months?.filter((item) => item !== month);
                change({
                  ...value,
                  months: months?.length ? months : undefined,
                });
              }}
            />
          ))}
          {rangeFields("total gifts")}
        </>
      )}
      {(value.kind === "resub" || value.kind === "bomb") && (
        <>
          {value.kind === "bomb" && (
            <CheckboxField
              label="Gift Bomb: at least two gifts"
              checked={value.minimumGifts === 2}
              onCheckedChange={(checked) =>
                change({ ...value, minimumGifts: checked ? 2 : undefined })
              }
            />
          )}
          {rangeFields(
            value.kind === "resub"
              ? "cumulative months"
              : "gifts in this notice",
          )}
        </>
      )}
    </>
  );
}
