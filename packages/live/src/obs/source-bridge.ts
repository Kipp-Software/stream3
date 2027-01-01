import * as Schema from "effect/Schema";
import type { ObsRequests } from "./client.ts";

export async function sourceRequest(
  client: ObsRequests,
  requestType: "screenCaptureTargets" | "captureAccess" | "prepareMediaFrame",
  requestData: Record<string, string | boolean>,
) {
  return client.call(requestType, requestData);
}

const mediaFrame = Schema.Union([
  Schema.Struct({ success: Schema.Literal(true), ready: Schema.Boolean }),
  Schema.Struct({ success: Schema.Literal(false), error: Schema.String }),
]);

/** Only ask for a preloaded frame if a local video has no image yet. */
export async function prepareMediaFrame(
  client: ObsRequests,
  inputUuid: string,
) {
  const { inputKind, inputSettings } = await client.call("GetInputSettings", {
    inputUuid,
  });
  if (
    inputKind !== "ffmpeg_source" ||
    inputSettings.is_local_file === false ||
    !inputSettings.local_file
  )
    return false;
  const reply = await sourceRequest(client, "prepareMediaFrame", { inputUuid });
  if (!Schema.is(mediaFrame)(reply))
    throw new Error("The production engine returned an invalid media preview.");
  if (!reply.success) throw new Error(reply.error);
  if (!reply.ready)
    throw new Error(
      "No video frame yet. Check that the file contains video and is available on this computer.",
    );
  return true;
}
