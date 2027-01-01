import * as stylex from "@stylexjs/stylex";

// Stable variable names also support CodeMirror and user-authored CSS previews.
export const colors = stylex.defineVars({
  "--bg": "#111113",
  "--sidebar": "#0b0b0d",
  "--panel": "#151517",
  "--raised": "#1b1b1f",
  "--hover": "#222226",
  "--text": "#e9e9ed",
  "--muted": "#9c9ca6",
  "--line": "#27272d",
  "--control-outline": "#82828c",
  "--accent": "#b6ee69",
  "--info": "#91b9e8",
  "--logic": "#baa2db",
  "--data": "#80c2b2",
  "--warning": "#e0b87a",
  "--danger": "#f78d91",
  "--accent-ink": "#1b2811",
  "--input": "#101012",
  "--accent-hover": "#c6f78c",
  "--success": "#b6ee69",
  "--focus": "#b6ee69",
});
export const space = stylex.defineVars({
  xs: "4px",
  sm: "6px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  section: "20px",
});
export const shape = stylex.defineVars({
  control: "6px",
  panel: "8px",
  popup: "10px",
});
export const type = stylex.defineVars({
  family:
    '"stream3 Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  caption: "10px",
  label: "11px",
  body: "12px",
  title: "14px",
});

export const compactControl = stylex.defineConsts({
  height: "28px",
  paddingBlock: "4px",
  paddingInline: "6px",
});

export const controls = stylex.defineVars({
  height: "36px",
  paddingBlock: "8px",
  paddingInline: "10px",
  background: "var(--input)",
  border: "var(--line)",
});

export const syntax = stylex.defineVars({
  "--css-comment": "#6a9955",
  "--css-keyword": "#c586c0",
  "--css-number": "#b5cea8",
  "--css-selector": "#d7ba7d",
  "--css-property": "#9cdcfe",
  "--css-value": "#ce9178",
  "--css-function": "#dcdcaa",
  "--css-punctuation": "#d4d4d4",
  selection: "#264f7870",
});

export const brands = stylex.defineVars({
  twitch: "#9146ff",
  youtube: "#ff0033",
  kick: "#53fc18",
});

// Selection aids are drawn over video and keep a fixed contrast palette.
export const canvasGuide = stylex.defineVars({
  outline: "#b5bdca",
  selected: "#b6ee69",
  edge: "#ffffff",
  empty: "#151515",
  mediaVeil: "#18181bcc",
  cameraLabel: "#ffffff55",
  snap: "#ff65dc",
});

export const chatText = stylex.defineVars({ nameLightness: "max(0.72, l)" });

// Fixed contrast colors for provider marks drawn over broadcast content.
export const broadcastBrands = stylex.defineVars({
  twitch: "#b69cff",
  youtube: "#ff7777",
  kick: "#83de73",
});
