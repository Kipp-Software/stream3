/** Capture only Electron accelerator keys supported by the live shortcut contract. */
export function capturedShortcut(event: {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
}): string | null {
  if (event.repeat) return null;
  const named: Record<string, string> = {
    " ": "Space",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Enter: "Enter",
    Escape: "Escape",
  };
  const key =
    named[event.key] ??
    (/^[a-z0-9]$/i.test(event.key)
      ? event.key.toUpperCase()
      : /^F(?:[1-9]|1[0-9]|2[0-4])$/.test(event.key)
        ? event.key
        : /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code)
          ? event.code.slice(-1)
          : null);
  if (!key) return null;
  return [
    event.ctrlKey && "Control",
    event.metaKey && "Super",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
    key,
  ]
    .filter(Boolean)
    .join("+");
}
