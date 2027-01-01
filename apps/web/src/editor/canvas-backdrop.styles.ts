import * as stylex from "@stylexjs/stylex";
import { canvasGuide } from "../ui/tokens.stylex";

export const backdropStyles = stylex.create({
  dark: { backgroundColor: canvasGuide.empty },
  light: { backgroundColor: canvasGuide.edge },
});
