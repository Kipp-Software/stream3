/** Reload into the installed renderer once; a broken deployment must not loop.
 * beforeunload persists unfinished editor drafts, and overlay tokens stay in URLs. */
export function reloadRelease() {
  const key = "stream3-last-build-reload";
  try {
    const previous = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - previous < 10000) return;
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}
