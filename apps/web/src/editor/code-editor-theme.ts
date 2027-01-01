import { EditorView } from "@codemirror/view";
import { colors, controls, syntax } from "../ui/tokens.stylex";

// CodeMirror owns its internal DOM. Its theme adapter consumes the shared
// StyleX tokens; application controls and layout stay in StyleX components.
export const codeEditorTheme = EditorView.theme({
  "&": {
    background: "transparent",
    color: `${syntax["--css-punctuation"]}`,
    fontSize: "12px",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-content": {
    padding: "14px 0 20px",
    caretColor: `${colors["--text"]}`,
  },
  ".cm-line": {
    padding: "0 14px 0 10px",
  },
  ".cm-scroller": {
    overflow: "visible",
    lineHeight: "1.85",
    fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
  },
  ".cm-gutters": {
    background: "transparent",
    color: `${colors["--muted"]}`,
    border: "none",
    fontSize: "10px",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 6px 0 12px",
  },
  ".cm-cursor": {
    borderLeft: `2px solid ${colors["--text"]}`,
  },
  ".cm-tooltip": {
    background: `${colors["--raised"]}`,
    color: `${colors["--text"]}`,
    border: `1px solid ${colors["--line"]}`,
    borderRadius: "6px",
    boxShadow: "0 6px 20px #0003",
    fontFamily: "inherit",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete > ul": {
    maxWidth: "min(360px, 80vw)",
    fontFamily: "inherit",
  },
  ".cm-tooltip-autocomplete ul li": {
    padding: "5px 9px",
  },
  ".cm-completionDetail": {
    display: "none",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    background: `${colors["--hover"]}`,
    color: `${colors["--text"]}`,
  },
  ".cm-selectionBackground, .cm-focused .cm-selectionBackground": {
    background: syntax.selection,
  },
  ".cm-content ::selection": {
    background: syntax.selection,
  },
  ".cm-matchingBracket": {
    background: "#80808030",
    outline: "1px solid #80808060",
  },
  ".cm-lintRange-error": {
    backgroundImage: "none",
    textDecoration: `underline wavy ${colors["--danger"]}`,
    textDecorationSkipInk: "none",
    textUnderlineOffset: "3px",
  },
  ".cm-lintPoint-error::after": {
    borderBottomColor: colors["--danger"],
  },
  ".cm-diagnostic-error": {
    borderLeft: `2px solid ${colors["--danger"]}`,
  },
});

export const referenceEditorTheme = EditorView.theme({
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "inherit",
    lineHeight: "1.5",
    overflow: "visible",
  },
  ".cm-content": {
    padding: `${controls.paddingBlock} 0`,
    caretColor: colors["--text"],
  },
  ".cm-line": { padding: "0 9px", overflowWrap: "anywhere" },
  ".cm-cursor": { borderLeftColor: colors["--text"] },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
    backgroundColor: colors["--hover"],
  },
  ".cm-placeholder": { color: colors["--muted"] },
});
export const multilineReferenceTheme = EditorView.theme({
  ".cm-content": { minHeight: "62px" },
});
