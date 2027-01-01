import * as stylex from "@stylexjs/stylex";
import type { AccountConnection } from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { Field } from "../ui/Field";
import { Text } from "../ui/Text";
export function ChannelEmoteObservations({
  account,
}: {
  account: AccountConnection;
}) {
  const health = account.emoteEvents;
  const providers =
    account.provider === "kick"
      ? (["7tv"] as const)
      : (["bttv", "7tv"] as const);

  return (
    <div {...stylex.props(styles.body)}>
      {providers.some((provider) => health?.[provider]?.status === "gap") && (
        <Text tone="warning">
          Channel emote observation gap. Open observations for details.
        </Text>
      )}
      <Inspector
        title={`${account.provider === "kick" ? "Kick" : "Twitch"} channel emote observations`}
      >
        {providers.map((provider) => {
          const value = health?.[provider];
          return (
            <Field
              key={provider}
              label={provider === "bttv" ? "BetterTTV" : "7TV"}
            >
              <Text
                size="small"
                tone={value?.status === "gap" ? "warning" : "muted"}
              >
                {!value
                  ? "Not observing"
                  : value.status === "connecting"
                    ? "Connecting · establishing baseline"
                    : value.status === "observing"
                      ? "Observing channel changes"
                      : "Observation gap"}
                {value?.reason ? ` · ${value.reason}` : ""}
              </Text>
            </Field>
          );
        })}
        <Text size="small" tone="muted">
          Public channel monitors need no provider credentials and run
          independently of overlay emote rendering. Initial and reconnect
          baselines do not emit changes. Gaps can miss changes; a new 7TV emote
          set establishes a new baseline.{" "}
          {account.provider === "kick" ? "Kick webhook" : "Twitch EventSub"}{" "}
          health is separate.
        </Text>
      </Inspector>
    </div>
  );
}

const styles = stylex.create({
  body: { display: "flex", flexDirection: "column", gap: 8 },
});
