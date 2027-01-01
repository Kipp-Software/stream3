import { useControlDisabled } from "./Fieldset";
import { Slider as BaseSlider } from "@base-ui/react/slider";
import * as stylex from "@stylexjs/stylex";
import { colors } from "./tokens.stylex";

type SliderProps = Omit<BaseSlider.Root.Props<number>, "className" | "style">;
export function Slider({
  "aria-label": label,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-valuetext": valueText,
  ...props
}: SliderProps) {
  const disabled = useControlDisabled(props.disabled);
  const vertical = props.orientation === "vertical";
  return (
    <BaseSlider.Root
      {...props}
      disabled={disabled}
      {...stylex.props(styles.root, vertical && styles.verticalRoot)}
    >
      <BaseSlider.Control
        {...stylex.props(styles.control, vertical && styles.verticalControl)}
      >
        <BaseSlider.Track
          {...stylex.props(styles.track, vertical && styles.verticalTrack)}
        >
          <BaseSlider.Indicator {...stylex.props(styles.indicator)} />
          <BaseSlider.Thumb
            aria-label={label}
            aria-labelledby={labelledBy}
            aria-describedby={describedBy}
            aria-valuetext={valueText}
            {...stylex.props(styles.thumb)}
          />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}
const styles = stylex.create({
  root: {
    display: "flex",
    alignItems: "center",
    minWidth: 0,
    flexGrow: 1,
    width: "100%",
    opacity: { default: 1, ":is([data-disabled])": 0.38 },
    touchAction: "none",
    userSelect: "none",
  },
  control: { display: "flex", alignItems: "center", width: "100%", height: 28 },
  track: {
    position: "relative",
    width: "100%",
    height: 3,
    backgroundColor: colors["--line"],
    borderRadius: 2,
  },
  verticalRoot: { height: "100%", width: 28 },
  verticalControl: { height: "100%", width: 28, justifyContent: "center" },
  verticalTrack: { height: "100%", width: 3 },
  indicator: { backgroundColor: colors["--accent"], borderRadius: 2 },
  thumb: {
    width: 11,
    height: 11,
    borderRadius: "50%",
    backgroundColor: colors["--accent"],
    outline: {
      default: "none",
      ":has(:focus-visible)": `2px solid ${colors["--focus"]}`,
    },
    outlineOffset: 3,
  },
});
