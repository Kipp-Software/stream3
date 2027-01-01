import { CaptureDeviceSchema } from "@stream3/contracts";
import * as Schema from "effect/Schema";

// Only the trusted desktop can request one of these system panes. Never
// interpret renderer input as an application URL or a settings suffix.
export function captureSettingsUrl(platform: NodeJS.Platform, input: unknown) {
  const device = Schema.decodeUnknownSync(CaptureDeviceSchema)(input);
  if (platform === "darwin") {
    const pane = {
      camera: "Camera",
      screen: "ScreenCapture",
      microphone: "Microphone",
    }[device];
    return `x-apple.systempreferences:com.apple.preference.security?Privacy_${pane}`;
  }
  if (platform === "win32") {
    const page = {
      camera: "webcam",
      screen: "graphicscaptureprogrammatic",
      microphone: "microphone",
    }[device];
    return `ms-settings:privacy-${page}`;
  }
  throw new Error(
    "Your desktop manages capture permissions when you select a device.",
  );
}

// Authorize external navigation by exact provider endpoint, never by a hostname suffix.
export function externalUrl(input: unknown, labOrigin?: string): string {
  if (typeof input !== "string" || input.length > 16384)
    throw new Error("Invalid external URL");
  const url = new URL(input);
  if (labOrigin && isMockAuthorizationUrl(url, labOrigin)) return url.href;
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    throw new Error("URL is not allowlisted");
  const oauth =
    (url.hostname === "accounts.google.com" &&
      url.pathname === "/o/oauth2/v2/auth") ||
    (url.hostname === "www.twitch.tv" && url.pathname === "/activate") ||
    (url.hostname === "id.kick.com" && url.pathname === "/oauth/authorize");
  const dashboard =
    [
      "studio.youtube.com",
      "dashboard.kick.com",
      "dashboard.twitch.tv",
    ].includes(url.hostname) &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  if (
    (labOrigin || (!oauth && !dashboard)) &&
    url.href !== "https://www.npmjs.com/package/@stream3/sdk" &&
    url.href !== "https://github.com/Kipp-Software/stream3-sdk#readme"
  )
    throw new Error("URL is not allowlisted");
  return url.href;
}

/** Desktop navigation permits only the simulator's provider authorization pages. */
const live = "http://127.0.0.1:43911";
const callbacks = new Map([
  [
    "/proxy/accounts.google.com/o/oauth2/v2/auth",
    live + "/oauth/callback/youtube",
  ],
  [
    "/proxy/id.kick.com/oauth/authorize",
    "https://mock-gateway.invalid/oauth/kick/callback",
  ],
  [
    "/proxy/www.patreon.com/oauth2/authorize",
    live + "/oauth/integrations/patreon/callback",
  ],
  [
    "/proxy/streamlabs.com/api/v2.0/authorize",
    live + "/oauth/integrations/streamlabs-wheel/callback",
  ],
  [
    "/proxy/my-shop.fourthwall.com/admin/platform-apps/mock-client/connect",
    live + "/oauth/integrations/fourthwall/callback",
  ],
]);
function isMockAuthorizationUrl(url: URL, labOrigin: string): boolean {
  if (url.origin !== labOrigin || url.username || url.password || url.hash)
    return false;
  const redirects = url.searchParams.getAll("redirect_uri");
  if (url.pathname === "/proxy/www.twitch.tv/activate")
    return redirects.length === 0;
  return redirects.length === 1 && callbacks.get(url.pathname) === redirects[0];
}
