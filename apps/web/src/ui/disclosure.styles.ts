import * as stylex from "@stylexjs/stylex";
import { colors, shape, space, type } from "./tokens.stylex";
export const disclosureStyles = stylex.create({
  surface: {
    borderWidth: 0,
    borderRadius: shape.panel,
    backgroundColor: {
      default: "transparent",
      ":is([data-open])": colors["--raised"],
    },
    transitionProperty: "background-color",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  triggerShape: {
    borderRadius: shape.control,
    borderBottomLeftRadius: {
      default: shape.control,
      ":is([data-panel-open])": 0,
    },
    borderBottomRightRadius: {
      default: shape.control,
      ":is([data-panel-open])": 0,
    },
  },
  divider: {
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  animatedPanel: {
    height: {
      default: "var(--collapsible-panel-height)",
      ":is([data-starting-style], [data-ending-style])": 0,
    },
    opacity: {
      default: 1,
      ":is([data-starting-style], [data-ending-style])": 0,
    },
    overflow: "hidden",
    transitionProperty: "height, opacity",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  accordionPanel: {
    height: {
      default: "var(--accordion-panel-height)",
      ":is([data-starting-style], [data-ending-style])": 0,
    },
  },
  itemRoot: {
    borderTopWidth: 0,
    borderBottomWidth: 0,
  },
  itemTrigger: {
    alignItems: "center",
    paddingBlock: space.md,
  },
  itemTitle: { flex: 1, minWidth: 0 },
  itemContent: {
    paddingInline: space.xl,
    fontSize: type.label,
  },
  root: {
    borderWidth: 0,
  },
  trigger: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: space.sm,
    width: "100%",
    minHeight: 36,
    paddingBlock: 0,
    paddingInline: space.md,
    borderWidth: 0,
    backgroundColor: { default: "transparent", ":hover": colors["--hover"] },
    transitionProperty: "background-color",
    transitionDuration: {
      default: "160ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    color: colors["--text"],
    fontFamily: "inherit",
    fontSize: type.body,
    fontWeight: 500,
    lineHeight: 1.5,
    textAlign: "left",
    cursor: "pointer",
    outline: {
      default: "none",
      ":focus-visible": `2px solid ${colors["--focus"]}`,
    },
    outlineOffset: -2,
  },
  chevron: {
    flexShrink: 0,
    color: {
      default: colors["--muted"],
      ":hover": colors["--text"],
      [stylex.when.ancestor(":focus-visible")]: colors["--text"],
    },
    transitionProperty: "transform, color",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transform: {
      default: "rotate(0deg)",
      [stylex.when.ancestor("[data-panel-open]")]: "rotate(90deg)",
    },
  },
  icon: { display: "flex", flexShrink: 0, color: colors["--muted"] },
  hint: {
    flexShrink: 0,
    color: colors["--muted"],
    fontSize: type.caption,
    fontWeight: 400,
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minWidth: 0,
    paddingTop: space.lg,
    paddingBottom: space.lg,
    paddingInline: space.xl,
  },
});
