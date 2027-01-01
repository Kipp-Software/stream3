type ClipboardDestination = {
  desktop?: { copyText?: (text: string) => Promise<void> };
  browser?: { writeText: (text: string) => Promise<void> };
};

export async function copyText(
  text: string,
  destination: ClipboardDestination = {
    desktop: window.stream3,
    browser: navigator.clipboard,
  },
) {
  if (destination.desktop?.copyText) {
    await destination.desktop.copyText(text);
    return;
  }
  if (!destination.browser) throw new Error("Clipboard is unavailable");
  await destination.browser.writeText(text);
}

export function readStepClipboard(): Promise<string> {
  if (window.stream3?.readStepClipboard)
    return window.stream3.readStepClipboard();
  return navigator.clipboard.readText();
}
