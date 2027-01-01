import {
  encodeAutomationText,
  escapeAutomationRegex,
  isAutomationValue,
  type AutomationValue,
} from "@stream3/contracts";

/** Native complete words preserve literal-space delimiters, including empty words. */
export function inputTextFacts(text: string): Record<string, AutomationValue> {
  try {
    const words = text.split(" ");
    if (words.length > 100) return { input_words_status: "overflow" };
    const fields = {
      input_words_status: "available",
      rawInputUrlEncoded: encodeAutomationText(text),
      rawInputEscaped: escapeAutomationRegex(text),
      inputWords: words,
      inputUrlEncodedWords: words.map(encodeAutomationText),
      inputEscapedWords: words.map(escapeAutomationRegex),
    };
    if (isAutomationValue(fields)) return fields;
  } catch {
    // Encoding expansion never removes the original message.
  }
  return { input_words_status: "overflow" };
}
