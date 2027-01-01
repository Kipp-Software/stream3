import type { MultistreamState, ObsState } from "@stream3/contracts";
import type { TitleBarOverlay } from "electron";

// Electron centers the macOS traffic lights in this height. Windows and
// Linux also need the workspace colors for their native caption buttons.
export function studioTitleBarOverlay(
  platform: NodeJS.Platform,
  theme: "light" | "dark" = "dark",
): TitleBarOverlay {
  const height = 40;
  if (platform === "darwin") return { height };
  return theme === "light"
    ? { height, color: "#fafafa", symbolColor: "#27272a" }
    : { height, color: "#0b0b0d", symbolColor: "#e9e9ed" };
}

type BroadcastStatus = {
  obs: Pick<ObsState, "streaming" | "recording" | "replayActive">;
  multistream?: Pick<MultistreamState, "session">;
};

export function hasBroadcastSession({ obs, multistream }: BroadcastStatus) {
  return (
    obs.streaming ||
    obs.recording ||
    obs.replayActive ||
    (multistream?.session.state ?? "idle") !== "idle"
  );
}

export type StudioTarget = "/live" | "/connections";

export function initialStudioPath(
  requested: StudioTarget | undefined,
  state: BroadcastStatus | null,
) {
  return requested ?? (state && hasBroadcastSession(state) ? "/live" : "/");
}
