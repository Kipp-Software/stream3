import * as Schema from "effect/Schema";
import { engineOutputProtocol } from "@stream3/live/engine/transport";
import type { EngineOutputMethod } from "@stream3/contracts";
import {
  BroadcastSetupSchema,
  OutputSettingsSchema,
  type BroadcastSetup,
  type FeedProfile,
  type ObsFeed,
  type OutputSettingsInput,
  type VerticalLayout,
} from "@stream3/contracts";
import type { ObsController } from "@stream3/live/obs/controller";
import { RequestError } from "@stream3/workflows/errors";

const Reply = Schema.Struct({
  success: Schema.Boolean,
  version: Schema.Literal(engineOutputProtocol),
  reason: Schema.optional(Schema.String),
});
const EngineIdentity = Schema.Struct({
  instanceId: Schema.String.check(Schema.isUUID()),
  busy: Schema.Boolean,
  activity: Schema.Literals(["recording", "replay", "other", "idle"]),
  leased: Schema.Boolean,
});
const unavailable = (message: string): BroadcastSetup => ({
  available: false,
  profileKnown: false,
  enhanced: false,
  portrait: false,
  mainLandscape: false,
  audio: { channels: 0, sampleRate: 0 },
  size: null,
  fps: null,
  bitrate: null,
  primary: { state: "idle", bytes: 0 },
  tracks: [],
  outputs: [],
  message,
});

function outputFailure(reason: string | undefined) {
  switch (reason) {
    case "busy":
      return new RequestError(
        "Stop broadcasts, recordings and replay before changing output settings.",
        409,
      );
    case "conflict":
      return new RequestError(
        "Output settings changed. Reload them before saving.",
        409,
      );
    case "path":
      return new RequestError(
        "Choose an existing recording folder on this computer.",
      );
    case "monitor":
      return new RequestError(
        "The monitoring device is unavailable. Reload output settings and choose another device.",
      );
    case "invalid":
      return new RequestError(
        "Check the video settings and recording folder before saving.",
      );
    default:
      return new RequestError(
        "The production engine could not apply these settings. Reload output settings before trying again.",
        503,
      );
  }
}

/** Never expose native errors, which may include a key or the recording path. */
export function obsBridge(obs: ObsController) {
  const call = async (
    requestType: EngineOutputMethod,
    requestData: Record<string, unknown> = {},
  ) => {
    const response = await obs.client
      .call(requestType, requestData)
      .catch(() => {
        throw new RequestError(
          "The production engine did not respond. Check its status before trying again.",
          503,
        );
      });
    const result = Schema.decodeUnknownOption(Reply)(response);
    if (result._tag === "None")
      throw new RequestError(
        "The production engine returned an invalid response. Restart stream3 while idle.",
        503,
      );
    if (!result.value.success) {
      if (requestType === "configureOutput" || requestType === "outputSettings")
        throw outputFailure(result.value.reason);
      if (requestType === "startPrimary")
        throw new RequestError(
          "The production engine could not start Enhanced Broadcasting. Check Twitch and your output settings before trying again.",
          409,
        );
      throw new RequestError(
        requestType === "feed"
          ? "Could not prepare the requested feed. Check encoder capacity and end the session before changing video quality."
          : requestType === "arm" && result.value.reason === "portrait"
            ? "The portrait canvas could not start. Check the portrait layout and available video memory."
            : "The production engine could not confirm ownership of this broadcast. End the session and try again.",
        409,
      );
    }
    return response;
  };
  const status = (response: unknown) => {
    const result = Schema.decodeUnknownOption(BroadcastSetupSchema)(response);
    if (result._tag === "None")
      throw new RequestError(
        "The production engine returned an invalid broadcast status.",
        503,
      );
    return result.value;
  };
  const output = async (input?: OutputSettingsInput) => {
    const response = input
      ? await call("configureOutput", input)
      : await call("outputSettings");
    const result = Schema.decodeUnknownOption(OutputSettingsSchema)(response);
    if (result._tag === "None")
      throw new RequestError(
        "The production engine returned invalid output settings. Reload them before trying again.",
        503,
      );
    return result.value;
  };
  return {
    async identity() {
      const response = await call("engineIdentity");
      const result = Schema.decodeUnknownOption(EngineIdentity)(response);
      if (result._tag === "None")
        throw new RequestError(
          "Could not verify the production engine identity.",
          503,
        );
      return result.value;
    },
    async inspect(): Promise<BroadcastSetup> {
      if (!obs.state.connected)
        return unavailable(
          "The production engine is unavailable. Retry the connection before going live.",
        );
      try {
        return status(await call("status"));
      } catch {
        return unavailable(
          "Could not read the production engine's output settings. Retry the connection before going live.",
        );
      }
    },
    output,
    arm: (
      owner: string,
      layout: VerticalLayout,
      primary?: { key: string; dual: boolean },
    ) =>
      call(
        "arm",
        primary
          ? {
              owner,
              layout,
              mode: "twitch",
              key: primary.key,
              dual: primary.dual,
            }
          : { owner, layout, mode: "feeds", dual: false },
      ),
    startFeed: (
      owner: string,
      profile: FeedProfile,
      input: { server: string; key: string },
    ) => call("feed", { owner, ...profile, ...input }),
    stopFeed: (owner: string, feed: ObsFeed) =>
      call("stopFeed", { owner, feed }),
    async heartbeat(owner: string) {
      return status(await call("heartbeat", { owner }));
    },
    async startPrimary(owner: string) {
      await call("startPrimary", { owner });
      await obs.waitForOutput("GetStreamStatus", true);
      await obs.refreshOutput();
    },
    async stopPrimary(owner: string) {
      const response = await call("stopPrimary", { owner });
      if (response.primaryStopped !== true)
        throw new RequestError(
          "The production engine did not confirm stopping Twitch. Check delivery before trying again.",
          503,
        );
      await obs.waitForOutput("GetStreamStatus", false);
      await obs.refreshOutput();
    },
    release: (owner: string) => call("release", { owner }),
  };
}
export type ObsBridge = ReturnType<typeof obsBridge>;
