import {
  formatCountdown,
  type LayerOf,
  type SupporterRow,
  type TimerClock,
  type WidgetValue,
} from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import { useCountdown } from "./clock";

const sample: readonly SupporterRow[] = [
  { name: "Rin", action: "Subscribed" },
  { name: "PixelFox", action: "Followed" },
  { name: "Lina", action: "Cheered 500 Bits" },
  { name: "Kai", action: "Followed" },
  { name: "Moonlight", action: "Gifted 5 subs" },
];
export function Countdown({ clock }: { clock: TimerClock }) {
  return <>{formatCountdown(useCountdown(clock))}</>;
}
export function OverlayWidget({
  layer,
  value,
  studio,
}: {
  layer: LayerOf<"supporters" | "timer" | "counter">;
  value?: WidgetValue;
  studio: boolean;
}) {
  if (layer.kind === "supporters") {
    const rows = studio
      ? layer.supporters.display === "latest"
        ? sample.slice(0, 1)
        : sample
      : value?.kind === "supporters"
        ? value.rows
        : [];
    return (
      <div {...stylex.props(styles.rows)}>
        {rows.length
          ? rows.map((item, index) => (
              <div key={index} {...stylex.props(styles.row)}>
                <strong {...stylex.props(styles.name)}>{item.name}</strong>
                <span {...stylex.props(styles.action)}>{item.action}</span>
              </div>
            ))
          : layer.text}
      </div>
    );
  }
  return (
    <div {...stylex.props(styles.reading)}>
      {layer.text && <span {...stylex.props(styles.label)}>{layer.text}</span>}
      {layer.kind === "timer" ? (
        <Countdown
          clock={
            value?.kind === "timer"
              ? value.clock
              : { status: "paused", remainingMs: layer.timer.minutes * 60000 }
          }
        />
      ) : value?.kind === "counter" ? (
        value.value
      ) : (
        layer.counter.initial
      )}
    </div>
  );
}
const styles = stylex.create({
  rows: {
    display: "flex",
    flexDirection: "column",
    paddingInline: "0.55em",
    gap: "0.36em",
    width: "100%",
    overflow: "hidden",
  },
  row: {
    display: "flex",
    alignItems: "baseline",
    gap: "0.5em",
    justifyContent: "space-between",
    whiteSpace: "nowrap",
  },
  name: { overflow: "hidden", textOverflow: "ellipsis", fontWeight: 650 },
  action: {
    fontSize: "0.85em",
    opacity: 0.86,
    overflow: "hidden",
    textOverflow: "ellipsis",
    flexShrink: 0,
    maxWidth: "65%",
  },
  reading: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "center",
    width: "100%",
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 650,
    gap: "0.35em",
  },
  label: {
    fontSize: "0.65em",
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});
