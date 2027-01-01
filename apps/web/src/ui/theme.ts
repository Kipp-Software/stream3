import * as stylex from "@stylexjs/stylex";
import { colors, syntax, chatText, type } from "./tokens.stylex";

const light = stylex.createTheme(colors, {
  "--bg": "#fff",
  "--sidebar": "#fafafa",
  "--panel": "#fcfcfd",
  "--raised": "#f1f1f4",
  "--hover": "#e9e9ee",
  "--text": "#27272a",
  "--muted": "#82828c",
  "--line": "#e4e4e9",
  "--control-outline": "#757580",
  "--accent": "#3759bd",
  "--info": "#315f94",
  "--logic": "#765199",
  "--data": "#267565",
  "--warning": "#876015",
  "--danger": "#c23540",
  "--accent-ink": "#fff",
  "--input": "#fff",
  "--accent-hover": "#456acf",
  "--success": "#32751b",
  "--focus": "#b6ee69",
});
const lightSyntax = stylex.createTheme(syntax, {
  "--css-comment": "#008000",
  "--css-keyword": "#af00db",
  "--css-number": "#098658",
  "--css-selector": "#800000",
  "--css-property": "#e50000",
  "--css-value": "#a31515",
  "--css-function": "#795e26",
  "--css-punctuation": "#000000",
  selection: "#add6ff80",
});
const lightChatText = stylex.createTheme(chatText, {
  nameLightness: "min(0.48, l)",
});
export function applyTheme(theme: string) {
  document.documentElement.className =
    stylex.props(
      documentStyles.root,
      theme === "light" ? documentStyles.light : documentStyles.dark,
      theme === "light" && light,
      theme === "light" && lightSyntax,
      theme === "light" && lightChatText,
    ).className ?? "";
  document.documentElement.dataset.theme = theme;
}

const documentStyles = stylex.create({
  root: {
    fontFamily: type.family,
    fontSize: type.body,
    fontSynthesis: "none",
    color: colors["--text"],
    backgroundColor: colors["--bg"],
  },
  light: { colorScheme: "light" },
  dark: { colorScheme: "dark" },
});
