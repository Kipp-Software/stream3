/** Bound IPC input before passing it to Electron's native text clipboard. */
export async function writeClipboardText(
  text: unknown,
  write: (text: string) => Promise<void>,
) {
  if (typeof text !== "string" || Buffer.byteLength(text) > 256 * 1024)
    throw new Error("Clipboard text must be a string up to 256 KiB");
  await write(text);
}

/** Only the automation clipboard format can leave the native paste boundary. */
export function readStepClipboardText(text: string) {
  if (Buffer.byteLength(text) > 256 * 1024)
    throw new Error("The copied steps are too large.");
  let format: unknown;
  try {
    format = JSON.parse(text)?.format;
  } catch {
    // Other clipboard formats are private to their originating applications.
  }
  if (format !== "stream3.automation-steps")
    throw new Error("Copy a step or block from an automation first.");
  return text;
}
