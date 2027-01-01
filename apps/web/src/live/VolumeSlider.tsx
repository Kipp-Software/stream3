import * as stylex from "@stylexjs/stylex";
import { Button } from "../ui/Button";
import { Slider } from "../ui/Slider";
import { colors } from "../ui/tokens.stylex";
import { positionToVolume, volumeToPosition } from "./volume-scale";

export function VolumeSlider({
  name,
  value,
  disabled,
  onChange,
}: {
  name: string;
  value: number;
  disabled: boolean;
  onChange: (db: number) => void;
}) {
  return (
    <div {...stylex.props(styles.root)}>
      <Slider
        aria-label={`${name} volume`}
        aria-valuetext={`${value.toFixed(1)} dB${value > 10 || value < -60 ? "; outside slider range" : ""}`}
        min={0}
        max={100}
        step={0.25}
        value={volumeToPosition(value)}
        disabled={disabled}
        onValueChange={(position) => onChange(positionToVolume(position))}
      />
      <span {...stylex.props(styles.zero(volumeToPosition(0)))}>
        <span aria-hidden="true" {...stylex.props(styles.tick)} />
        <Button
          type="button"
          variant="quiet"
          size="small"
          disabled={disabled}
          aria-label={`Reset ${name} volume to 0 dB`}
          title="Reset volume to 0 dB"
          xstyle={styles.label}
          onClick={() => onChange(0)}
        >
          0 dB
        </Button>
      </span>
    </div>
  );
}
const styles = stylex.create({
  root: { position: "relative", flex: 1, minWidth: 0, width: "100%" },
  zero: (position: number) => ({
    position: "absolute",
    left: `${position}%`,
    top: 0,
    bottom: 0,
    pointerEvents: "none",
  }),
  tick: {
    position: "absolute",
    top: 9,
    height: 10,
    width: 1,
    backgroundColor: colors["--muted"],
  },
  label: {
    position: "absolute",
    top: 18,
    pointerEvents: "auto",
    minHeight: 12,
    height: 12,
    paddingBlock: 0,
    paddingInline: 2,
    transform: "translateX(-50%)",
    fontSize: 8,
    lineHeight: "8px",
    whiteSpace: "nowrap",
    color: colors["--muted"],
  },
});
