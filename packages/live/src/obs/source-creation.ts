import {
  type ApiInput,
  type ApiOutput,
  type ObsSourceField,
  type ObsInputSettings,
  productionLimits,
  retryCapture,
  validObsFilePath,
  validObsBrowserUrl,
  visualSourceKind,
  ObsSourceConfigurationSchema,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import type { ObsRequests } from "./client.ts";
import { macCaptureTargets, requireMacCaptureAccess } from "./mac-capture.ts";
import {
  browserDefaults,
  isBrowserWidget,
  commonSourceFields,
  commonSourceKinds,
  commonSourcePatch,
} from "./common-source-kinds.ts";
import {
  platformSourceFields,
  platformSourceKinds,
} from "./platform-source-kinds.ts";

export type Field = Omit<ObsSourceField, "options"> & {
  options?: ObsSourceField["options"];
};
const list = (key: string, label: string): Field => ({
  key,
  label,
  type: "list",
});
const field = (
  key: string,
  label: string,
  type: Field["type"],
  description?: string,
): Field => ({ key, label, type, description });
const obsText = Schema.decodeUnknownSync(Schema.String);
type SourceKind = {
  label: string;
  fields: Field[];
  access?: "camera" | "microphone" | "screen";
};
const captureMethod = (labels: string[]): Field => ({
  ...list("type", "Capture method"),
  refreshOnChange: true,
  options: labels.map((label, value) => ({ label, value, disabled: false })),
});
const camera = { ...list("device", "Camera"), refreshOnChange: true };
const presetMode = {
  ...field("use_preset", "Use preset", "boolean"),
  refreshOnChange: true,
};

const sourceKinds: Record<string, SourceKind> = {
  ...commonSourceKinds,
  ...platformSourceKinds,
  coreaudio_input_capture: {
    label: "Microphone",
    access: "microphone",
    fields: [list("device_id", "Device")],
  },
  sck_audio_capture: {
    label: "macOS audio capture",
    access: "screen",
    fields: [captureMethod(["Desktop Audio", "Application Audio"])],
  },
  "macos-avcapture": {
    label: "Camera",
    access: "camera",
    fields: [camera, presetMode],
  },
  "macos-avcapture-fast": {
    label: "Camera (fast)",
    access: "camera",
    fields: [camera],
  },
  "syphon-input": {
    label: "Syphon client",
    fields: [
      list("uuid", "Syphon source"),
      field("allow_transparency", "Allow transparency", "boolean"),
    ],
  },
  screen_capture: {
    label: "Screen capture",
    access: "screen",
    fields: [
      captureMethod([
        "Display Capture",
        "Window Capture",
        "Application Capture",
      ]),
    ],
  },
};

const baseKind = (kind: string) => kind.replace(/_v\d+$/, "");
function definition(kind: string) {
  const key = baseKind(kind);
  if (configurableSourceKind(kind)) return sourceKinds[key]!;
  throw new Error("This source type cannot be created in stream3.");
}
export async function sourceCatalog(client: ObsRequests) {
  const [kinds, scenes] = await Promise.all([
    client.call("GetInputKindList"),
    client.call("GetSceneList"),
  ]);
  const available = new Set(kinds.inputKinds.map(baseKind));
  return {
    kinds: kinds.inputKinds
      .filter((kind) => {
        const key = baseKind(kind);
        // OBS still advertises deprecated macOS capture plugins.
        if (key === "window_capture" && available.has("screen_capture"))
          return false;
        return configurableSourceKind(kind);
      })
      .map((value) => ({ value, label: definition(value).label })),
    scenes: scenes.scenes.map((scene) => ({
      value: obsText(scene.sceneUuid),
      label: obsText(scene.sceneName),
    })),
    currentSceneUuid: scenes.currentProgramSceneUuid ?? "",
  };
}
export function configurableSourceKind(kind: string) {
  // The current X11 plugin uses xshm_input_v2 with a distinct property layout.
  return kind !== "xshm_input" && Object.hasOwn(sourceKinds, baseKind(kind));
}
export async function createSource(
  client: ObsRequests,
  request: ApiInput<"/api/obs/source-create">,
) {
  const created = await createLibrarySource(
    client,
    { ...request, sceneUuids: [request.sceneUuid] },
    {
      overlayId: request.overlayId,
      layerId: request.layerId,
    },
  );
  return {
    inputUuid: created.inputUuid,
    inputName: created.inputName,
    createdPlacement: {
      overlayId: request.overlayId,
      layerId: request.layerId,
      sceneUuid: request.sceneUuid,
      sceneItemId: created.sceneItemId,
    },
  };
}
export async function createLibrarySource(
  client: ObsRequests,
  request: ApiInput<"/api/obs/library-create">,
  owner: { overlayId: string; layerId: string } | null = null,
) {
  const { access } = definition(request.inputKind);
  if (owner && !visualSourceKind(request.inputKind))
    throw new Error("Only visual sources can be created in an overlay.");
  const catalog = await sourceCatalog(client);
  if (!catalog.kinds.some((kind) => kind.value === request.inputKind))
    throw new Error("This source type is no longer available.");
  const sceneUuids = [...new Set(request.sceneUuids)];
  const sceneUuid = sceneUuids[0];
  if (
    !sceneUuid ||
    sceneUuids.some(
      (uuid) => !catalog.scenes.some((scene) => scene.value === uuid),
    )
  )
    throw new Error("The selected scene no longer exists.");
  const inputName = request.inputName.trim();
  if (!inputName || inputName.length > 200)
    throw new Error("Enter a source name of 1–200 characters.");
  const { inputs } = await client.call("GetInputList");
  if (inputs.length >= productionLimits.sources)
    throw new Error("Remove an unused source before adding another.");
  if (
    inputs.some((input) => input.inputName === inputName) ||
    catalog.scenes.some((scene) => scene.label === inputName)
  )
    throw new Error("A source or scene with this name already exists.");
  if (access) await requireMacCaptureAccess(client, access, true);
  const { inputUuid, sceneItemId } = await client.call("CreateInput", {
    sceneUuid,
    inputName,
    inputKind: request.inputKind,
    inputSettings: {
      ...(request.inputKind === "ffmpeg_source" ? { is_local_file: true } : {}),
      ...(request.inputKind === "browser_source" ? browserDefaults : {}),
      ...(owner ? {} : { stream3LibraryPlacement: { sceneUuid } }),
    },
    sceneItemEnabled: false,
  });
  try {
    for (const target of sceneUuids.slice(1)) {
      await client.call("CreateSceneItem", {
        sceneUuid: target,
        sourceUuid: inputUuid,
        sceneItemEnabled: false,
      });
    }
  } catch (error) {
    try {
      await client.call("RemoveInput", { inputUuid });
    } catch {
      throw new Error(
        `Source "${inputName}" was created, but scene placement failed and cleanup could not finish. Remove it from the source library before retrying.`,
      );
    }
    throw error;
  }
  // All requested placements are acknowledged before returning.
  return {
    inputUuid,
    inputName,
    sceneItemId,
  };
}
async function source(client: ObsRequests, inputUuid: string) {
  const { inputs } = await client.call("GetInputList");
  const input = inputs.find((input) => input.inputUuid === inputUuid);
  if (
    !input ||
    typeof input.inputName !== "string" ||
    typeof input.inputKind !== "string"
  )
    throw new Error("This source is no longer available.");
  return {
    inputUuid,
    inputName: input.inputName,
    inputKind: input.inputKind,
  };
}
type Input = { inputKind: string; inputUuid: string };
async function sourceSettings(client: ObsRequests, input: Input) {
  const { inputKind, inputUuid } = input;
  definition(inputKind);
  const [current, fallback] = await Promise.all([
    client.call("GetInputSettings", { inputUuid }),
    client
      .call("GetInputDefaultSettings", { inputKind })
      .then((response) => response.defaultInputSettings),
  ]);
  if (current.inputKind !== inputKind)
    throw new Error("This source changed. Refresh the choices.");
  const settings = { ...fallback, ...current.inputSettings };
  const kind = baseKind(inputKind);
  if (kind === "browser_source") {
    if (!isBrowserWidget(current.inputSettings))
      throw new Error("Use the overlay editor to change a published overlay.");
    if (settings.url === browserDefaults.url) settings.url = "";
  }
  if (kind === "screen_capture" || kind === "sck_audio_capture")
    settings.type ??= 0;
  if (kind === "macos-avcapture") settings.use_preset ??= true;
  return settings;
}

// Recompute the active fields before a write. A target must still belong
// to the currently selected device and capture mode.
async function sourceFields(
  client: ObsRequests,
  input: Input,
  settings: Record<string, unknown>,
  patch?: ObsInputSettings,
): Promise<Field[]> {
  const { inputUuid, inputKind } = input;
  const kind = baseKind(inputKind);
  const fields =
    commonSourceFields(kind, settings) ??
    platformSourceFields(kind, settings) ??
    definition(inputKind).fields;

  if (patch && Object.keys(patch).length > 1) {
    const changed = fields.find(
      ({ refreshOnChange, key }) =>
        refreshOnChange &&
        Object.hasOwn(patch, key) &&
        patch[key] !== settings[key],
    );
    if (changed)
      throw new Error(
        `Change the ${changed.label.toLowerCase()} separately, then refresh choices.`,
      );
  }

  if (kind === "macos-avcapture" || kind === "macos-avcapture-fast") {
    if (patch?.device !== undefined || !settings.device) return [camera];
    // A fast camera has no default preset. OBS supplies format IDs only
    // after a device is selected, and handles frame-rate negotiation.
    const target = settings.use_preset
      ? list("preset", "Preset")
      : list("supported_format", "Video format");
    const devices = await choices(client, inputUuid, camera);
    const selected = devices.some(
      (d) => !d.disabled && d.value === settings.device,
    );
    const picker = { ...camera, options: devices };
    if (!selected) return [picker];
    return kind === "macos-avcapture"
      ? [picker, presetMode, target]
      : [picker, target];
  }
  const method = settings.type;
  if (kind === "sck_audio_capture") {
    if (method !== 1 || (patch && !("application" in patch))) return fields;
    return [
      ...fields,
      ...(await macCaptureTargets(client, inputUuid, "audio")),
    ];
  }
  if (kind !== "screen_capture") return fields;
  const targets: Field[] = [];
  if (method === 1) {
    if (!patch || "window" in patch) {
      const window = list("window", "Window");
      const options = (await choices(client, inputUuid, window)).filter(
        ({ value }) =>
          typeof value === "number" && Number.isInteger(value) && value > 0,
      );
      targets.push({ ...window, options });
    }
  } else if (method === 0 || method === 2) {
    if (!patch || "display_uuid" in patch || "application" in patch)
      targets.push(...(await macCaptureTargets(client, inputUuid, method)));
    if (method === 0)
      targets.push(field("hide_obs", "Hide stream3 from capture", "boolean"));
  }
  return [
    ...fields,
    ...targets,
    field("show_cursor", "Show cursor", "boolean"),
  ];
}

async function choices(client: ObsRequests, inputUuid: string, field: Field) {
  if (field.options) return field.options;
  if (field.type !== "list") return [];
  const { propertyItems } = await client.call(
    "GetInputPropertiesListPropertyItems",
    {
      inputUuid,
      propertyName: field.key,
    },
  );
  // Some device pickers include an empty placeholder and retain disabled
  // disconnected options. An empty row is never a capture target.
  return propertyItems.slice(0, 512).flatMap((item) => {
    const label = obsText(item.itemName);
    const value = item.itemValue;
    // The hidden engine has no window or native hotkey for selecting a game.
    if (
      field.key === "capture_mode" &&
      value !== "any_fullscreen" &&
      value !== "window"
    )
      return [];
    if (
      !label.trim() ||
      (typeof value !== "number" && typeof value !== "string")
    )
      return [];
    if (typeof value === "string" ? !value.trim() : !Number.isFinite(value))
      return [];
    return [{ label, value, disabled: item.itemEnabled !== true }];
  });
}

export async function sourceConfiguration(
  client: ObsRequests,
  inputUuid: string,
) {
  const input = await source(client, inputUuid);
  const { access } = definition(input.inputKind);
  // Even a property read can start a native device or ScreenCaptureKit query.
  if (access) await requireMacCaptureAccess(client, access, false);
  const all = await sourceSettings(client, input);
  const settings: Record<string, string | number | boolean> = {};
  const fields: ObsSourceField[] = [];
  // A small, sequential list bounds discovery requests, including slow devices.
  for (const field of await sourceFields(client, input, all)) {
    const value = all[field.key];
    if (["string", "number", "boolean"].includes(typeof value))
      settings[field.key] = value as string | number | boolean;
    const options = await choices(client, inputUuid, field);
    fields.push({ ...field, options });
  }
  if (
    access &&
    fields.every(
      (item) =>
        item.type !== "list" ||
        item.options.some(
          (option) => !option.disabled && option.value === settings[item.key],
        ),
    )
  )
    fields.push({
      key: retryCapture,
      label: "Retry capture",
      description:
        "After granting access, retry the saved capture target. Check the signal before going live.",
      type: "button",
      options: [],
    });
  return Schema.decodeUnknownSync(ObsSourceConfigurationSchema)({
    ...input,
    settings,
    fields,
  });
}
export async function configureSource(
  client: ObsRequests,
  inputUuid: string,
  settings: ObsInputSettings,
) {
  if (!Object.keys(settings).length)
    throw new Error("Choose a source setting to change.");
  const input = await source(client, inputUuid);
  const { access } = definition(input.inputKind);
  if (access) await requireMacCaptureAccess(client, access, true);
  const current = await sourceSettings(client, input);
  const fields = await sourceFields(client, input, current, settings);
  for (const [key, value] of Object.entries(settings)) {
    const field = fields.find((field) => field.key === key);
    if (!field || field.type === "button")
      throw new Error("Unsupported source setting.");
    if (field.type === "list") {
      const options = await choices(client, inputUuid, field);
      if (!options.some((item) => !item.disabled && item.value === value))
        throw new Error(
          `${field.label} is no longer available. Refresh the choices.`,
        );
    } else if (field.type === "url") {
      if (typeof value !== "string" || !validObsBrowserUrl(value))
        throw new Error(
          "Enter a valid HTTP or HTTPS widget URL without embedded credentials.",
        );
    } else if (field.type === "file") {
      if (typeof value !== "string" || !validObsFilePath(value))
        throw new Error("Enter an absolute file path on this computer.");
    } else if (field.type === "number" || field.type === "color") {
      if (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < (field.min ?? (field.type === "color" ? 0 : 1)) ||
        value > (field.max ?? (field.type === "color" ? 0xffffffff : 8192))
      )
        throw new Error(`Enter a valid ${field.label.toLowerCase()}.`);
    } else if (
      typeof value !== (field.type === "boolean" ? "boolean" : "string")
    )
      throw new Error(`Invalid ${field.label.toLowerCase()}.`);
  }
  if (access) await requireMacCaptureAccess(client, access, false);
  await client.call("SetInputSettings", {
    inputUuid,
    inputSettings: commonSourcePatch(baseKind(input.inputKind), settings),
    overlay: true,
  });
  return { inputUuid, inputName: input.inputName };
}

export async function pressSourceButton(
  client: ObsRequests,
  inputUuid: string,
  propertyName: string,
) {
  if (propertyName === retryCapture) {
    const config = await sourceConfiguration(client, inputUuid);
    if (!config.fields.some((item) => item.key === retryCapture))
      throw new Error("Select an available capture target before retrying.");
    const { access } = definition(config.inputKind);
    if (!access) throw new Error("Unsupported source action.");
    await requireMacCaptureAccess(client, access, false);
    // Update the existing native source in place. An empty overlay applies its
    // current settings without substituting a target or changing visibility.
    await client.call("SetInputSettings", {
      inputUuid,
      inputSettings: {},
      overlay: true,
    });
    return { ok: true as const };
  }
  const input = await source(client, inputUuid);
  if (
    !definition(input.inputKind).fields.some(
      (field) => field.type === "button" && field.key === propertyName,
    )
  )
    throw new Error("Unsupported source action.");
  await client.call("PressInputPropertiesButton", { inputUuid, propertyName });
  return { ok: true as const };
}

const libraryPlacementSchema = Schema.Struct({
  sceneUuid: Schema.String,
  owner: Schema.optional(
    Schema.Struct({
      overlayId: Schema.NonEmptyString,
      layerId: Schema.NonEmptyString,
    }),
  ),
  sceneItemId: Schema.optional(Schema.Int),
});
/** Only an explicitly created, unclaimed library placement can be adopted. */
export async function claimLibrarySource(
  client: ObsRequests,
  request: ApiInput<"/api/obs/source-claim">,
): Promise<ApiOutput<"/api/obs/source-claim">> {
  const input = await source(client, request.inputUuid);
  const identity = {
    inputUuid: request.inputUuid,
    inputName: obsText(input.inputName),
  };
  // Unknown plug-ins can be identified, but never adopt their placements.
  if (!configurableSourceKind(input.inputKind)) return identity;
  if (!visualSourceKind(input.inputKind))
    throw new Error("Only visual sources can be used in an overlay.");
  const { inputSettings } = await client.call("GetInputSettings", {
    inputUuid: request.inputUuid,
  });
  if (inputSettings.stream3LibraryPlacement === undefined) return identity;
  const marker = Schema.decodeUnknownSync(libraryPlacementSchema)(
    inputSettings.stream3LibraryPlacement,
  );
  if (
    marker.owner?.overlayId !== undefined &&
    (marker.owner.overlayId !== request.overlayId ||
      marker.owner.layerId !== request.layerId)
  )
    return identity;
  const { sceneItems } = await client.call("GetSceneItemList", {
    sceneUuid: marker.sceneUuid,
  });
  const matches = sceneItems.filter(
    (i) =>
      i.sourceUuid === request.inputUuid &&
      (marker.sceneItemId === undefined ||
        i.sceneItemId === marker.sceneItemId),
  );
  if (matches.length !== 1) return identity;
  const sceneItemId = Schema.decodeUnknownSync(Schema.Int)(
    matches[0].sceneItemId,
  );
  const owner = { overlayId: request.overlayId, layerId: request.layerId };
  await client.call("SetInputSettings", {
    inputUuid: request.inputUuid,
    inputSettings: {
      stream3LibraryPlacement: { ...marker, owner, sceneItemId },
    },
    overlay: true,
  });
  return {
    ...identity,
    createdPlacement: { ...owner, sceneUuid: marker.sceneUuid, sceneItemId },
  };
}
