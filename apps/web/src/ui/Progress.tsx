import { Progress } from "@base-ui/react/progress";
import * as stylex from "@stylexjs/stylex";
import { accessibility } from "./accessibility.stylex";
import { shape, space } from "./tokens.stylex";

/** Discrete steps on a fixed dark cover, with the status visible while reconnecting. */
export function StepProgress({
  label,
  value,
  max,
  status,
}: {
  label: string;
  value: number | null;
  max: number;
  status: string;
}) {
  return (
    <>
      <Progress.Root
        render={<span />}
        aria-label={label}
        value={value}
        max={max}
        getAriaValueText={() => status}
        {...stylex.props(value === null && accessibility.visuallyHidden)}
      >
        {value !== null && (
          <Progress.Track
            render={<span />}
            aria-hidden="true"
            {...stylex.props(styles.track)}
          >
            {Array.from({ length: max }, (_, index) => (
              <span
                key={index}
                {...stylex.props(
                  styles.segment,
                  index < value && styles.complete,
                )}
              />
            ))}
          </Progress.Track>
        )}
      </Progress.Root>
      {status}
    </>
  );
}

const styles = stylex.create({
  track: { display: "flex", gap: space.xs },
  segment: {
    width: 44,
    height: 5,
    borderRadius: shape.control,
    backgroundColor: "#475548",
  },
  complete: { backgroundColor: "#b6ee69" },
});
