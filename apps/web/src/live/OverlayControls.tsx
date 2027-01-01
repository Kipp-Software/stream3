import { useState } from "react";
import { SlidersHorizontal, Play, Pause, RotateCcw } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import {
  formatCountdown,
  widgetLimits,
  type WidgetCommand,
  type WidgetControl,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { Popover, PopoverPanel, PopoverTrigger } from "../ui/Popover";
import { colors, space } from "../ui/tokens.stylex";
import { useCountdown } from "../rendering/clock";
import type { Request } from "./shared";

type Props = {
  controls: readonly WidgetControl[];
  online: boolean;
  request: Request;
};
export function OverlayControls({ controls, online, request }: Props) {
  if (!controls.length) return null;
  return (
    <Popover>
      <PopoverTrigger render={<Button size="small" variant="quiet" />}>
        <SlidersHorizontal size={13} aria-hidden="true" /> Overlay controls
      </PopoverTrigger>
      <PopoverPanel title="Overlay controls" width={430}>
        <div {...stylex.props(styles.scroll)}>
          <div {...stylex.props(styles.intro)}>
            <Text tone="muted" size="small">
              Changes appear immediately in every scene using the published
              overlay.
            </Text>
          </div>
          <ControlList controls={controls} online={online} request={request} />
        </div>
      </PopoverPanel>
    </Popover>
  );
}
function ControlList({ controls, online, request }: Props) {
  const seen = new Map<string, number>();
  return controls.map((item) => {
    const label = item.label.trim();
    const title =
      label && label !== item.layerName
        ? `${item.layerName} / ${label}`
        : item.layerName;
    const key = JSON.stringify([item.overlayName, title]);
    const number = (seen.get(key) ?? 0) + 1;
    seen.set(key, number);
    return (
      <Control
        key={JSON.stringify([item.overlayId, item.layerId, item.generation])}
        item={item}
        title={number === 1 ? title : `${title} (${number})`}
        online={online}
        request={request}
      />
    );
  });
}
function Control({
  item,
  title,
  online,
  request,
}: { item: WidgetControl; title: string } & Pick<Props, "online" | "request">) {
  const { overlayId, layerId, revision, generation, control, overlayName } =
    item;
  const [pending, setPending] = useState<WidgetCommand["action"] | null>(null);
  const [error, setError] = useState("");
  const clock = control.kind === "timer" ? control.clock : undefined;
  const ms = useCountdown(clock);
  const running = clock?.status === "running" && ms > 0;
  const disabled = !!pending || !online;
  async function send(action: WidgetCommand["action"]) {
    if (disabled) return;
    setError("");
    setPending(action);
    try {
      await request("/api/live/widget", {
        action,
        layerId,
        overlayId,
        generation,
        revision,
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Check the current value before trying again.",
      );
    } finally {
      setPending(null);
    }
  }
  return (
    <section
      aria-label={overlayName + " / " + title}
      {...stylex.props(styles.control)}
    >
      <div {...stylex.props(styles.name)}>
        <strong>{title}</strong>{" "}
        <Text size="small" tone="muted">
          {overlayName}
        </Text>
      </div>
      <div {...stylex.props(styles.row)}>
        <output aria-live="off" {...stylex.props(styles.reading)}>
          {control.kind === "timer" ? formatCountdown(ms) : control.value}
        </output>
        {control.kind === "timer" ? (
          <>
            <Button
              size="small"
              disabled={disabled || !ms}
              loading={pending === "start" || pending === "pause"}
              onClick={() => void send(running ? "pause" : "start")}
            >
              {running ? <Pause size={13} /> : <Play size={13} />}{" "}
              {running ? "Pause" : "Start"}
            </Button>
            <Button
              size="small"
              disabled={disabled || ms >= widgetLimits.minutes * 60000}
              loading={pending === "addMinute"}
              onClick={() => void send("addMinute")}
            >
              Add 1 min
            </Button>
          </>
        ) : (
          <>
            <Button
              size="small"
              disabled={
                disabled || control.value - control.step < -widgetLimits.count
              }
              loading={pending === "decrement"}
              onClick={() => void send("decrement")}
            >
              −{control.step}
            </Button>
            <Button
              size="small"
              disabled={
                disabled || control.value + control.step > widgetLimits.count
              }
              loading={pending === "increment"}
              onClick={() => void send("increment")}
            >
              +{control.step}
            </Button>
          </>
        )}
        <Button
          size="small"
          variant="quiet"
          disabled={disabled}
          loading={pending === "reset"}
          title={
            control.kind === "timer"
              ? "Pause and return to " + control.minutes + " min"
              : "Return to " + control.initial
          }
          onClick={() => void send("reset")}
        >
          <RotateCcw size={12} /> Reset
        </Button>
      </div>
      {control.kind === "timer" && control.perSubscription > 0 && (
        <Text size="small" tone="muted">
          One subscription adds {control.perSubscription} seconds while running.
        </Text>
      )}
      {error && (
        <Text tone="danger" role="alert">
          {error}
        </Text>
      )}
    </section>
  );
}
const styles = stylex.create({
  scroll: { minHeight: 0, overflowY: "auto" },
  intro: { paddingInline: space.lg, paddingBlock: space.md },
  control: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    paddingBlock: space.lg,
    paddingInline: space.lg,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  name: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
    overflowWrap: "anywhere",
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    flexWrap: "wrap",
  },
  reading: {
    fontVariantNumeric: "tabular-nums",
    fontSize: 22,
    fontWeight: 600,
    marginInlineEnd: "auto",
  },
});
