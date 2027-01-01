import { reloadRelease } from "./rendering/reload-release";
import "./style.css";
import { applyTheme } from "./ui/theme";

const broadcast = window.location.pathname === "/overlay";
if (!broadcast) applyTheme(localStorage.getItem("stream3-theme") ?? "dark");

// A host update replaces chunk filenames while an older editor may remain open.
// Reload once to adopt the new build; beforeunload persists unfinished drafts.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadRelease()) event.preventDefault();
});

// OBS never needs to download the editor, account screens, or CSS tools.
if (broadcast) void import("./broadcast-entry");
else void import("./main");
