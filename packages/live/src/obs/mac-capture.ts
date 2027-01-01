import type {
  CaptureAccess,
  CaptureDevice,
  ObsSourceField,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { sourceRequest } from "./source-bridge.ts";
import type { ObsRequests } from "./client.ts";

const text = Schema.String.check(
  Schema.isPattern(/\S/),
  Schema.isMaxLength(4096),
);
// Core Graphics display IDs are CFUUID strings, without a required UUID version.
const displayId = Schema.String.check(
  Schema.isPattern(/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i),
);
const choices = (value: typeof Schema.String) =>
  Schema.Array(Schema.Struct({ label: text, value })).check(
    Schema.isMaxLength(512),
  );
const failure = Schema.Struct({ success: Schema.Literal(false), error: text });
const decodeTargets = Schema.decodeUnknownOption(
  Schema.Union([
    Schema.Struct({
      success: Schema.Literal(true),
      displays: choices(displayId),
      applications: choices(text),
    }),
    failure,
  ]),
);
const decodeAccess = Schema.decodeUnknownOption(
  Schema.Union([
    Schema.Struct({
      success: Schema.Literal(true),
      status: Schema.Literals([
        "authorized",
        "unknown",
        "denied",
        "restricted",
        "undetermined",
      ]),
    }),
    failure,
  ]),
);
async function accessStatus(
  client: ObsRequests,
  device: CaptureDevice,
  request: boolean,
): Promise<CaptureAccess["screen"]> {
  const response = await sourceRequest(client, "captureAccess", {
    device,
    request,
  });
  const decoded = decodeAccess(response);
  if (decoded._tag === "None")
    throw new Error(
      "Could not verify capture permissions. Reconnect the production engine.",
    );
  const reply = decoded.value;
  if (!reply.success) throw new Error(reply.error);
  return reply.status === "authorized" ? "granted" : reply.status;
}

/** Only prompt for a device the operator selected. Background reviews are read-only. */
export async function captureAccess(
  client: ObsRequests,
  kind?: CaptureDevice,
): Promise<CaptureAccess> {
  const [screen, camera, microphone] = await Promise.all([
    accessStatus(client, "screen", kind === "screen"),
    accessStatus(client, "camera", kind === "camera"),
    accessStatus(client, "microphone", kind === "microphone"),
  ]);
  return {
    platform:
      process.platform === "darwin"
        ? "macos"
        : process.platform === "win32"
          ? "windows"
          : "linux",
    screen,
    camera,
    microphone,
  };
}

// Only an explicit add or edit may prompt for permission.
export async function requireMacCaptureAccess(
  client: ObsRequests,
  device: CaptureDevice,
  request: boolean,
) {
  const status = await accessStatus(client, device, request);
  if (status === "granted") return;
  const pane = {
    camera: "Camera",
    microphone: "Microphone",
    screen: "Screen & System Audio Recording",
  }[device];
  const settings = "System Settings → Privacy & Security → " + pane;
  throw new Error(
    request && status === "undetermined"
      ? `Allow stream3 to use the ${device} in the macOS prompt, then try again. If needed, open ${settings}.`
      : `Allow stream3 to use the ${device} in Capture & devices or ${settings}, then refresh choices.`,
  );
}

// Both mac-capture lists contain null placeholders. Use the typed native
// target reader to skip them and return stable display and application IDs.
async function captureTargets(client: ObsRequests, inputUuid: string) {
  const response = await sourceRequest(client, "screenCaptureTargets", {
    inputUuid,
  });
  const decoded = decodeTargets(response);
  if (decoded._tag === "None")
    throw new Error(
      "Invalid screen capture choices. Reconnect the production engine.",
    );
  const reply = decoded.value;
  if (!reply.success) throw new Error(reply.error);
  return reply;
}

function targetList(
  key: string,
  label: string,
  items: readonly { label: string; value: string }[],
): ObsSourceField {
  return {
    key,
    label,
    type: "list",
    options: items.map((item) => ({ ...item, disabled: false })),
  };
}

export async function macCaptureTargets(
  client: ObsRequests,
  inputUuid: string,
  method: 0 | 2 | "audio",
) {
  const targets = await captureTargets(client, inputUuid);
  const fields: ObsSourceField[] = [];
  if (method !== "audio")
    fields.push(targetList("display_uuid", "Display", targets.displays));
  if (method !== 0)
    fields.push(targetList("application", "Application", targets.applications));
  return fields;
}
