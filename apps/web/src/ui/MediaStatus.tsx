import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { canvasGuide } from "./tokens.stylex";

// Editor-only feedback over media uses fixed contrast in broadcast coordinates.
export function MediaStatus({ children }: { children: ReactNode }) {
  return <output {...stylex.props(styles.root)}>{children}</output>;
}
const styles = stylex.create({
  root: {
    position: "absolute",
    inset: 0,
    display: "grid",
    placeItems: "center",
    backgroundColor: canvasGuide.mediaVeil,
    color: canvasGuide.edge,
    fontSize: 24,
    textAlign: "center",
  },
});
