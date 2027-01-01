import * as stylex from "@stylexjs/stylex";
import onInk from "../../../../brand/ink/transparent/stream3-on-ink.svg";
import onPaper from "../../../../brand/paper/transparent/stream3-on-paper.svg";
import shortOnInk from "../../../../brand/ink/transparent/s3-on-ink.svg";
import shortOnPaper from "../../../../brand/paper/transparent/s3-on-paper.svg";

export function Wordmark({ theme, width }: { theme: string; width: number }) {
  return (
    <img
      src={theme === "light" ? onPaper : onInk}
      alt="stream3"
      width={width}
      draggable={false}
    />
  );
}

export function TitleBarWordmark({ theme }: { theme: string }) {
  return (
    <span {...stylex.props(styles.frame)}>
      <img
        alt=""
        draggable={false}
        src={theme === "light" ? onPaper : onInk}
        {...stylex.props(styles.layer, styles.word)}
      />
      <img
        alt="stream3"
        draggable={false}
        src={theme === "light" ? shortOnPaper : shortOnInk}
        {...stylex.props(styles.layer, styles.mark)}
      />
    </span>
  );
}

// The sidebar owns both pinned and temporary expansion. Follow its visible
// state without re-rendering the workspace on hover or keyboard preview.
const collapsed = ":has(~ [data-sidebar-collapsed])";
const styles = stylex.create({
  frame: {
    position: "relative",
    flexShrink: 0,
    pointerEvents: "none",
    height: "calc(82px * 162 / 739)",
    width: {
      default: 82,
      [stylex.when.ancestor(collapsed)]: "calc(82px * 205 / 739)",
    },
    transitionProperty: "width",
    transitionDuration: "var(--sidebar-duration)",
    transitionTimingFunction: "var(--sidebar-easing)",
  },
  layer: {
    position: "absolute",
    top: 0,
    left: 0,
    height: "100%",
    width: "auto",
    maxWidth: "none",
    transitionTimingFunction: "var(--sidebar-easing)",
    transitionDuration: "var(--sidebar-duration), 0ms",
    // Swap the clipped s for the exact short artwork only on arrival.
    transitionDelay: {
      default: "0ms",
      [stylex.when.ancestor(collapsed)]: "0ms, var(--sidebar-duration)",
    },
  },
  word: {
    // Both cuts follow x + y/3 = constant in the 739 × 162 wordmark.
    "--cut": { default: "640.11882", [stylex.when.ancestor(collapsed)]: "107" },
    clipPath:
      "polygon(0 0, calc(100% * var(--cut) / 739) 0, calc(100% * (var(--cut) - 54) / 739) 100%, 0 100%)",
    visibility: {
      default: "visible",
      [stylex.when.ancestor(collapsed)]: "hidden",
    },
    transitionProperty: "clip-path, visibility",
  },
  mark: {
    // The 3 and dot travel as one. Cut between the s and 3 in the 205 × 162 mark.
    transform: {
      default: "translateX(calc(100% * 533.11882 / 205))",
      [stylex.when.ancestor(collapsed)]: "translateX(0)",
    },
    clipPath: {
      default:
        "polygon(calc(11000% / 205) 0, 100% 0, 100% 100%, calc(5600% / 205) 100%)",
      [stylex.when.ancestor(collapsed)]:
        "polygon(0 0, 100% 0, 100% 100%, 0 100%)",
    },
    transitionProperty: "transform, clip-path",
  },
});
