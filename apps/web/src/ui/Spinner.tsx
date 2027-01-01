import { LoaderCircle, type LucideProps } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
export function Spinner(props: Omit<LucideProps, "className" | "style">) {
  return (
    <LoaderCircle
      aria-hidden="true"
      {...props}
      {...stylex.props(styles.spin)}
    />
  );
}
const rotate = stylex.keyframes({ to: { transform: "rotate(360deg)" } });
const styles = stylex.create({
  spin: {
    flexShrink: 0,
    animationName: rotate,
    animationDuration: "1s",
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
    animationPlayState: {
      default: "running",
      "@media (prefers-reduced-motion: reduce)": "paused",
    },
  },
});
