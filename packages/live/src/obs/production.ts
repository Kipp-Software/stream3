import { randomUUID } from "node:crypto";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import {
  AudioValuesSchema,
  productionLimits,
  SegmentStateSchema,
  type AudioPatch,
  type AudioOutput,
  type AudioValues,
  type SourceLibrary,
  type SourceFilters,
  type FilterCommand,
  type ObsSourceField,
  type SegmentState,
  type SegmentReceipt,
  type ApiInput,
} from "@stream3/contracts";
import { EngineRequestError, type ObsRequests } from "./client.ts";
import { isBrowserWidget } from "./common-source-kinds.ts";
import { configurableSourceKind } from "./source-creation.ts";

import {
  sameObsValue as equal,
  settleChange,
  decideReturn,
  unreachable,
  type SegmentChange,
} from "./segment-state.ts";
const decodeInputs = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      inputUuid: Schema.String,
      inputName: Schema.String,
      inputKind: Schema.String,
    }),
  ),
);
const decodeScenes = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({ sceneUuid: Schema.String, sceneName: Schema.String }),
  ),
);
const decodeItems = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      sourceUuid: Schema.String,
      sourceName: Schema.String,
      sceneItemId: Schema.Int,
      sceneItemEnabled: Schema.Boolean,
      isGroup: Schema.optional(Schema.NullOr(Schema.Boolean)),
    }),
  ),
);
const decodeFilters = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      filterName: Schema.String,
      filterKind: Schema.String,
      filterEnabled: Schema.Boolean,
      filterIndex: Schema.Int,
      filterSettings: Schema.Record(Schema.String, Schema.Unknown),
    }),
  ),
);
const conflict = (message: string) => new RequestError(message, 409);
const field = (
  key: string,
  label: string,
  min: number,
  max: number,
  step = 1,
): ObsSourceField => ({
  key,
  label,
  type: "number",
  min,
  max,
  step,
  options: [],
});
const filters: Record<string, { label: string; fields: ObsSourceField[] }> = {
  gain_filter: {
    label: "Gain",
    fields: [field("db", "Gain (dB)", -30, 30, 0.1)],
  },
  noise_suppress_filter_v2: {
    label: "Noise suppression",
    fields: [
      {
        key: "method",
        label: "Method",
        type: "list",
        options: [
          { label: "RNNoise", value: "rnnoise", disabled: false },
          { label: "Speex", value: "speex", disabled: false },
        ],
      },
      field("suppress_level", "Suppression (dB)", -60, 0),
    ],
  },
  noise_gate_filter: {
    label: "Noise gate",
    fields: [
      field("open_threshold", "Open threshold (dB)", -96, 0),
      field("close_threshold", "Close threshold (dB)", -96, 0),
      field("attack_time", "Attack (ms)", 0, 1000),
      field("hold_time", "Hold (ms)", 0, 2000),
      field("release_time", "Release (ms)", 0, 2000),
    ],
  },
  compressor_filter: {
    label: "Compressor / music ducking",
    fields: [
      field("ratio", "Ratio", 1, 32, 0.1),
      field("threshold", "Threshold (dB)", -60, 0, 0.1),
      field("attack_time", "Attack (ms)", 1, 500),
      field("release_time", "Release (ms)", 1, 1000),
      field("output_gain", "Output gain (dB)", 0, 30, 0.1),
      {
        key: "sidechain_source",
        label: "Ducking source",
        type: "list",
        options: [],
      },
    ],
  },
  limiter_filter: {
    label: "Limiter",
    fields: [
      field("threshold", "Threshold (dB)", -60, 0, 0.1),
      field("release_time", "Release (ms)", 1, 1000),
    ],
  },
  color_filter_v2: {
    label: "Color correction",
    fields: [
      field("gamma", "Gamma", -3, 3, 0.01),
      field("contrast", "Contrast", -4, 4, 0.01),
      field("brightness", "Brightness", -1, 1, 0.01),
      field("saturation", "Saturation", -1, 5, 0.01),
      field("hue_shift", "Hue", -180, 180),
      field("opacity", "Opacity", 0, 1, 0.01),
    ],
  },
  chroma_key_filter_v2: {
    label: "Chroma key",
    fields: [
      {
        key: "key_color_type",
        label: "Key color",
        type: "list",
        options: [
          { label: "Green", value: "green", disabled: false },
          { label: "Blue", value: "blue", disabled: false },
          { label: "Magenta", value: "magenta", disabled: false },
        ],
      },
      field("similarity", "Similarity", 1, 1000),
      field("smoothness", "Smoothness", 1, 1000),
      field("spill", "Spill reduction", 1, 1000),
    ],
  },
  clut_filter: {
    label: "Apply LUT",
    fields: [
      {
        key: "image_path",
        label: "LUT file on this computer",
        type: "text",
        options: [],
      },
      field("clut_amount", "Strength", 0, 1, 0.01),
    ],
  },
  crop_filter: {
    label: "Crop / pad",
    fields: [
      { key: "relative", label: "Relative crop", type: "boolean", options: [] },
      field("left", "Left", -8192, 8192),
      field("right", "Right", -8192, 8192),
      field("top", "Top", -8192, 8192),
      field("bottom", "Bottom", -8192, 8192),
    ],
  },
};

export async function readAudio(
  client: ObsRequests,
  inputUuid: string,
): Promise<AudioValues> {
  const id = { inputUuid };
  const mute = await client.call("GetInputMute", id);
  const [volume, balance, sync, monitor, tracks] = await Promise.all([
    client.call("GetInputVolume", id),
    client.call("GetInputAudioBalance", id),
    client.call("GetInputAudioSyncOffset", id),
    client.call("GetInputAudioMonitorType", id),
    client.call("GetInputAudioTracks", id),
  ]);
  return Schema.decodeUnknownSync(AudioValuesSchema)({
    muted: mute.inputMuted,
    volumeDb: Math.max(-100, volume.inputVolumeDb),
    balance: balance.inputAudioBalance,
    syncOffset: sync.inputAudioSyncOffset,
    monitor: monitor.monitorType,
    tracks: Object.entries(tracks.inputAudioTracks)
      .filter(([, on]) => on)
      .map(([key]) => Number(key)),
  });
}
async function writeAudio(
  client: ObsRequests,
  inputUuid: string,
  patch: AudioPatch,
) {
  if (patch.volumeDb !== undefined)
    await client.call("SetInputVolume", {
      inputUuid,
      inputVolumeDb: patch.volumeDb,
    });
  if (patch.muted !== undefined)
    await client.call("SetInputMute", { inputUuid, inputMuted: patch.muted });
  if (patch.balance !== undefined)
    await client.call("SetInputAudioBalance", {
      inputUuid,
      inputAudioBalance: patch.balance,
    });
  if (patch.syncOffset !== undefined)
    await client.call("SetInputAudioSyncOffset", {
      inputUuid,
      inputAudioSyncOffset: patch.syncOffset,
    });
  if (patch.monitor !== undefined)
    await client.call("SetInputAudioMonitorType", {
      inputUuid,
      monitorType: patch.monitor,
    });
  if (patch.tracks !== undefined)
    await client.call("SetInputAudioTracks", {
      inputUuid,
      inputAudioTracks: Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((t) => [String(t), patch.tracks!.includes(t)]),
      ),
    });
}

/** Owns OBS production mutations. No queued live clicks and no automatic retries.
 * Segment definitions and return receipts live in the OBS profile, separately per collection. */
export class ObsProduction {
  private busy = false;
  private reading: Promise<SourceLibrary> | undefined;
  constructor(readonly client: ObsRequests) {}
  async mutate<T>(f: (client: ObsRequests) => Promise<T>): Promise<T> {
    if (this.busy)
      throw conflict(
        "Another production change is running. Wait for it to finish.",
      );
    this.busy = true;
    try {
      return await f(this.client);
    } finally {
      this.busy = false;
    }
  }
  sourceScene(request: ApiInput<"/api/obs/source-scene">) {
    return this.mutate(async () => {
      const inputs = decodeInputs(
        (await this.client.call("GetInputList")).inputs,
      );
      const input = inputs.find(
        (input) => input.inputUuid === request.inputUuid,
      );
      if (!input)
        throw conflict(
          "This source no longer exists. Refresh the source library.",
        );
      const scenes = decodeScenes(
        (await this.client.call("GetSceneList")).scenes,
      );
      if (!scenes.some((scene) => scene.sceneUuid === request.sceneUuid))
        throw conflict(
          "This scene no longer exists. Refresh the source library.",
        );
      const items = decodeItems(
        (
          await this.client.call("GetSceneItemList", {
            sceneUuid: request.sceneUuid,
          })
        ).sceneItems,
      ).filter((item) => item.sourceUuid === request.inputUuid);
      if (!items.length && request.enabled) {
        // Overlay installation also places its native layers and records
        // ownership. Copying just its browser anchor would orphan those layers.
        if (
          input.inputKind === "browser_source" &&
          !isBrowserWidget(
            (
              await this.client.call("GetInputSettings", {
                inputUuid: input.inputUuid,
              })
            ).inputSettings,
          )
        )
          throw conflict(
            "Add published overlays to scenes from the overlay editor.",
          );
        await this.client.call("CreateSceneItem", {
          sceneUuid: request.sceneUuid,
          sourceUuid: request.inputUuid,
          sceneItemEnabled: true,
        });
      } else {
        for (const item of items) {
          if (item.sceneItemEnabled === request.enabled) continue;
          await this.client.call("SetSceneItemEnabled", {
            sceneUuid: request.sceneUuid,
            sceneItemId: item.sceneItemId,
            sceneItemEnabled: request.enabled,
          });
        }
      }
      return { ok: true as const };
    });
  }
  library() {
    return (this.reading ??= this.readLibrary().finally(() => {
      this.reading = undefined;
    }));
  }
  private async readLibrary(): Promise<SourceLibrary> {
    const inputs = decodeInputs(
      (await this.client.call("GetInputList")).inputs,
    );
    const scenes = decodeScenes(
      (await this.client.call("GetSceneList")).scenes,
    );
    if (
      inputs.length > productionLimits.sources ||
      scenes.length > productionLimits.scenes
    )
      throw new Error(
        "This workspace supports up to 256 sources and 128 scenes.",
      );
    const sources: (Omit<SourceLibrary["sources"][number], "placements"> & {
      placements: Array<SourceLibrary["sources"][number]["placements"][number]>;
    })[] = [];
    for (const input of inputs) {
      let audio: AudioValues | null = null;
      try {
        audio = await readAudio(this.client, input.inputUuid);
      } catch (error) {
        // A missing source or transport error invalidates the observation.
        if (!(error instanceof EngineRequestError && error.code === 604))
          throw error;
      }
      sources.push({
        inputUuid: input.inputUuid,
        inputName: input.inputName,
        inputKind: input.inputKind,
        configurable:
          input.inputKind === "browser_source"
            ? isBrowserWidget(
                (
                  await this.client.call("GetInputSettings", {
                    inputUuid: input.inputUuid,
                  })
                ).inputSettings,
              )
            : configurableSourceKind(input.inputKind),
        placements: [],
        audio,
      });
    }
    const byUuid = new Map(sources.map((s) => [s.inputUuid, s]));
    const visited = new Set<string>();
    const scan = async (
      sceneUuid: string,
      sceneName: string,
      group = false,
      depth = 0,
    ): Promise<void> => {
      if (depth > 16 || visited.size >= productionLimits.containers)
        throw new Error("Scene nesting exceeds the source library limit.");
      if (visited.has(sceneUuid)) return;
      visited.add(sceneUuid);
      const sceneItems = decodeItems(
        (
          await this.client.call(
            group ? "GetGroupSceneItemList" : "GetSceneItemList",
            { sceneUuid },
          )
        ).sceneItems,
      );
      for (const item of sceneItems) {
        byUuid.get(item.sourceUuid)?.placements.push({
          sceneUuid,
          sceneName,
          sceneItemId: item.sceneItemId,
          group,
          enabled: item.sceneItemEnabled,
        });
        if (item.isGroup)
          await scan(item.sourceUuid, item.sourceName, true, depth + 1);
      }
    };
    for (const scene of scenes)
      await scan(String(scene.sceneUuid), String(scene.sceneName));
    return { sources };
  }
  audioUpdate(request: ApiInput<"/api/obs/audio-update">) {
    return this.mutate(async () => {
      const current = await readAudio(this.client, request.inputUuid);
      for (const key of Object.keys(request.patch) as (keyof AudioPatch)[]) {
        if (!equal(current[key], request.expected[key]))
          throw conflict(
            "Audio changed. Your edits are preserved. Refresh, discard the conflicting edit and try again.",
          );
      }
      await writeAudio(this.client, request.inputUuid, request.patch);
      return { ok: true as const };
    });
  }
  async sourceFilters(inputUuid: string): Promise<SourceFilters> {
    const current = decodeFilters(
      (await this.client.call("GetSourceFilterList", { sourceUuid: inputUuid }))
        .filters,
    );
    const { sourceFilterKinds } = await this.client.call(
      "GetSourceFilterKindList",
    );
    const inputs = decodeInputs(
      (await this.client.call("GetInputList")).inputs,
    );
    const defaults = new Map<string, Record<string, unknown>>();
    for (const kind of new Set(current.map((f) => f.filterKind)))
      if (filters[kind])
        defaults.set(
          kind,
          (
            await this.client.call("GetSourceFilterDefaultSettings", {
              filterKind: kind,
            })
          ).defaultFilterSettings,
        );
    return {
      available: sourceFilterKinds
        .filter((k) => filters[k])
        .map((kind) => ({ kind, label: filters[kind].label })),
      filters: current.map((f) => {
        const definition = filters[f.filterKind];
        const fields =
          definition?.fields.map((field) =>
            field.key === "sidechain_source"
              ? {
                  ...field,
                  options: [
                    { label: "None", value: "", disabled: false },
                    ...inputs
                      .filter((i) => i.inputUuid !== inputUuid)
                      .map((i) => ({
                        label: i.inputName,
                        value: i.inputName,
                        disabled: false,
                      })),
                  ],
                }
              : field,
          ) ?? [];
        return {
          name: f.filterName,
          kind: f.filterKind,
          enabled: f.filterEnabled,
          index: f.filterIndex,
          configurable: !!definition,
          settings: Object.fromEntries(
            fields.flatMap((field) => {
              const value =
                f.filterSettings[field.key] ??
                defaults.get(f.filterKind)?.[field.key];
              return typeof value === "string" ||
                typeof value === "number" ||
                typeof value === "boolean"
                ? [[field.key, value]]
                : [];
            }),
          ),
          fields,
        };
      }),
    };
  }
  filterCommand(command: FilterCommand) {
    return this.mutate(async () => {
      const state = await this.sourceFilters(command.inputUuid);
      const id = { sourceUuid: command.inputUuid, filterName: command.name };
      if (command.action === "create") {
        if (state.filters.length >= 64)
          throw new Error("A source can have at most 64 filters here.");
        if (!state.available.some((f) => f.kind === command.kind))
          throw new Error("This filter is not installed in managed storage.");
        if (state.filters.some((f) => f.name === command.name))
          throw conflict("A filter with this name already exists.");
        await this.client.call("CreateSourceFilter", {
          ...id,
          filterKind: command.kind,
          filterSettings: {},
        });
      } else {
        const filter = state.filters.find((f) => f.name === command.name);
        if (!filter)
          throw conflict("The filter was removed. Refresh the source.");
        switch (command.action) {
          case "remove":
            await this.client.call("RemoveSourceFilter", id);
            break;
          case "enabled":
            await this.client.call("SetSourceFilterEnabled", {
              ...id,
              filterEnabled: command.enabled,
            });
            break;
          case "move":
            if (command.index >= state.filters.length)
              throw new Error("Invalid filter position.");
            await this.client.call("SetSourceFilterIndex", {
              ...id,
              filterIndex: command.index,
            });
            break;
          case "update":
            for (const [key, value] of Object.entries(command.settings)) {
              const field = filter.fields.find((f) => f.key === key);
              if (!field) throw new Error("Unsupported filter setting.");
              if (
                field.type === "number" &&
                (typeof value !== "number" ||
                  !Number.isFinite(value) ||
                  value < field.min! ||
                  value > field.max!)
              )
                throw new Error(`Invalid ${field.label}.`);
              if (
                (field.type === "text" && typeof value !== "string") ||
                (field.type === "boolean" && typeof value !== "boolean")
              )
                throw new Error(`Invalid ${field.label}.`);
              if (
                field.type === "list" &&
                !field.options.some((o) => o.value === value && !o.disabled)
              )
                throw new Error(`Refresh ${field.label} choices.`);
            }
            await this.client.call("SetSourceFilterSettings", {
              ...id,
              filterSettings: command.settings,
              overlay: true,
            });
            break;
        }
      }
      return { ok: true as const };
    });
  }
  private async parameter(category: string, name: string, fallback: string) {
    const p = await this.client.call("GetProfileParameter", {
      parameterCategory: category,
      parameterName: name,
    });
    return p.parameterValue ?? p.defaultParameterValue ?? fallback;
  }
  async audioOutput(): Promise<AudioOutput> {
    const { currentProfileName: profile } =
      await this.client.call("GetProfileList");
    const category = "SimpleOutput";
    const vodEnabled =
      (await this.parameter(category, "UseAdvanced", "false")) === "true" &&
      (await this.parameter(category, "VodTrackEnabled", "false")) === "true";
    const mask = Number(await this.parameter(category, "RecTracks", "1"));
    const [record, stream] = await Promise.all([
      this.client.call("GetRecordStatus"),
      this.client.call("GetStreamStatus"),
    ]);
    return {
      profile,
      vodEnabled,
      recordingTracks: [1, 2, 3, 4, 5, 6].filter((t) => mask & (1 << (t - 1))),
      recording: record.outputActive,
      streaming: stream.outputActive,
    };
  }
  audioOutputSave(request: ApiInput<"/api/obs/audio-output-save">) {
    return this.mutate(async () => {
      const current = await this.audioOutput();
      if (
        current.streaming ||
        current.recording ||
        (await this.client.call("GetOutputList")).outputs.some(
          (output) => output.outputActive === true,
        )
      )
        throw conflict(
          "Stop streaming, recording and the replay buffer before changing output tracks.",
        );
      if (!equal(current, request.expected))
        throw conflict("Output settings changed. Refresh before saving.");
      if (request.vodEnabled === current.vodEnabled)
        return { ok: true as const };
      const set = async (parameterName: string, value: string) => {
        if (
          (await this.client.call("GetProfileList")).currentProfileName !==
          current.profile
        )
          throw conflict(
            "Profile changed. Refresh before saving output routing.",
          );
        return this.client.call("SetProfileParameter", {
          parameterCategory: "SimpleOutput",
          parameterName,
          parameterValue: value,
        });
      };
      // Keep the VOD mix disabled until both settings have been applied.
      if (request.vodEnabled) {
        await set("VodTrackEnabled", "false");
        await set("UseAdvanced", "true");
      }
      await set("VodTrackEnabled", String(request.vodEnabled));
      const confirmed = await this.audioOutput();
      if (
        confirmed.profile !== current.profile ||
        confirmed.vodEnabled !== request.vodEnabled
      )
        throw conflict(
          "Output routing could not be confirmed. Refresh the mixer.",
        );
      return { ok: true as const };
    });
  }
  private async context() {
    const { currentSceneCollectionName } = await this.client.call(
      "GetSceneCollectionList",
    );
    const { currentProfileName } = await this.client.call("GetProfileList");
    return JSON.stringify([currentProfileName, currentSceneCollectionName]);
  }
  private key(collection: string) {
    return `stream3.production.segments.v1.${collection}`;
  }
  async segments(): Promise<SegmentState> {
    const collection = await this.context();
    const { slotValue } = await this.client.call("GetPersistentData", {
      realm: "profile",
      slotName: this.key(collection),
    });
    if (slotValue == null)
      return { collection, revision: 0, segments: [], active: null };
    const state = Schema.decodeUnknownSync(SegmentStateSchema)(slotValue);
    if (state.collection !== collection)
      throw conflict("Scene collection changed. Refresh show segments.");
    return state;
  }
  private async persist(state: SegmentState) {
    if ((await this.context()) !== state.collection)
      throw conflict(
        "Scene collection changed; no more show changes were applied.",
      );
    const next = { ...state, revision: state.revision + 1 };
    await this.client.call("SetPersistentData", {
      realm: "profile",
      slotName: this.key(state.collection),
      slotValue: next,
    });
    return next;
  }
  saveSegments(request: ApiInput<"/api/obs/segments-save">) {
    return this.mutate(async () => {
      const state = await this.segments();
      if (
        state.collection !== request.collection ||
        state.revision !== request.baseRevision
      )
        throw conflict("Show segments changed. Refresh before saving.");
      if (state.active)
        throw conflict(
          "Return from the current segment before editing definitions.",
        );
      if (
        new Set(request.segments.map((s) => s.id)).size !==
        request.segments.length
      )
        throw new Error("Segment IDs must be unique.");
      if (
        request.segments.some(
          (s) =>
            new Set(s.audio.map((a) => a.inputUuid)).size !== s.audio.length,
        )
      )
        throw new Error("Each audio source can appear once in a segment.");
      return this.persist({ ...state, segments: request.segments });
    });
  }
  private async plan(request: ApiInput<"/api/obs/segment-run">) {
    const state = await this.segments();
    if (
      state.revision !== request.baseRevision ||
      state.collection !== request.collection
    )
      throw conflict("Show segments changed. Refresh before running.");
    if (state.active)
      throw conflict(
        "Return from the current segment before starting another.",
      );
    const segment = state.segments.find((s) => s.id === request.id);
    if (!segment) throw new Error("Segment no longer exists.");
    const scenes = await this.client.call("GetSceneList");
    if (!scenes.scenes.some((s) => s.sceneUuid === segment.sceneUuid))
      throw new Error("The segment scene is missing.");
    const changes: SegmentChange[] = [];
    // Mute/volume before switching scenes. Never create or publish a layout.
    for (const input of segment.audio) {
      const before = await readAudio(this.client, input.inputUuid);
      if (before.muted !== input.muted)
        changes.push({
          kind: "muted",
          target: input.inputUuid,
          before: before.muted,
          after: input.muted,
          status: "pending",
        });
      if (!equal(before.volumeDb, input.volumeDb))
        changes.push({
          kind: "volumeDb",
          target: input.inputUuid,
          before: before.volumeDb,
          after: input.volumeDb,
          status: "pending",
        });
    }
    if (scenes.currentProgramSceneUuid !== segment.sceneUuid)
      changes.push({
        kind: "scene",
        target: "program",
        before: scenes.currentProgramSceneUuid,
        after: segment.sceneUuid,
        status: "pending",
      });
    return { state, segment, changes };
  }
  async previewSegment(request: ApiInput<"/api/obs/segment-preview">) {
    const { changes } = await this.plan(request);
    const inputs = decodeInputs(
      (await this.client.call("GetInputList")).inputs,
    );
    const scenes = decodeScenes(
      (await this.client.call("GetSceneList")).scenes,
    );
    return {
      changes: changes.map((c) =>
        c.kind === "scene"
          ? `Switch to ${scenes.find((s) => s.sceneUuid === c.after)?.sceneName ?? c.after}`
          : `${inputs.find((i) => i.inputUuid === c.target)?.inputName ?? c.target}: ${c.kind === "muted" ? (c.after ? "mute" : "unmute") : `${c.after} dB`}`,
      ),
    };
  }
  private async readChange(change: SegmentReceipt["changes"][number]) {
    switch (change.kind) {
      case "scene":
        return (await this.client.call("GetCurrentProgramScene")).sceneUuid;
      case "muted":
        return (
          await this.client.call("GetInputMute", { inputUuid: change.target })
        ).inputMuted;
      case "volumeDb":
        return Math.max(
          -100,
          (
            await this.client.call("GetInputVolume", {
              inputUuid: change.target,
            })
          ).inputVolumeDb,
        );
      default:
        return unreachable(change);
    }
  }
  private async writeChange(
    change: SegmentReceipt["changes"][number],
    restore = false,
  ) {
    switch (change.kind) {
      case "scene":
        await this.client.call("SetCurrentProgramScene", {
          sceneUuid: restore ? change.before : change.after,
        });
        break;
      case "muted":
        await writeAudio(this.client, change.target, {
          muted: restore ? change.before : change.after,
        });
        break;
      case "volumeDb":
        await writeAudio(this.client, change.target, {
          volumeDb: restore ? change.before : change.after,
        });
        break;
      default:
        return unreachable(change);
    }
  }

  runSegment(request: ApiInput<"/api/obs/segment-run">) {
    return this.mutate(async () => {
      const { state, segment, changes } = await this.plan(request);
      let receipt: SegmentReceipt = {
        id: randomUUID(),
        name: segment.name,
        collection: state.collection,
        startedAt: Date.now(),
        status: "applying",
        changes,
      };
      let current = await this.persist({ ...state, active: receipt });
      try {
        for (const [index, change] of changes.entries()) {
          if ((await this.context()) !== state.collection)
            throw conflict("Scene collection changed.");
          if (!equal(await this.readChange(change), change.before))
            throw conflict(
              "A production control changed during the segment. Use Return to review recovery.",
            );
          await this.writeChange(change);
          receipt = settleChange(receipt, index, "applied");
          current = await this.persist({
            ...current,
            active: receipt,
          });
        }
        return await this.persist({
          ...current,
          active: { ...receipt, status: "active" },
        });
      } catch (error) {
        // The pre-written receipt remains recoverable even if OBS disconnected.
        await this.persist({
          ...current,
          active: { ...receipt, status: "interrupted" },
        }).catch(() => {});
        throw error;
      }
    });
  }
  returnSegment(request: ApiInput<"/api/obs/segment-return">) {
    return this.mutate(async () => {
      let state = await this.segments();
      if (
        state.collection !== request.collection ||
        state.active?.id !== request.id
      )
        throw conflict("The active segment changed. Refresh before returning.");
      let receipt: SegmentReceipt = { ...state.active, status: "returning" };
      state = await this.persist({ ...state, active: receipt });
      // A deleted resource is preserved, not recreated. Transport failures remain
      // failures so an interrupted Return can be retried from its durable receipt.
      for (let index = receipt.changes.length - 1; index >= 0; index--) {
        const change = receipt.changes[index];
        if (change.status === "restored" || change.status === "preserved")
          continue;
        if ((await this.context()) !== state.collection)
          throw conflict("Scene collection changed. Return is paused.");
        const exists =
          change.kind === "scene"
            ? (await this.client.call("GetSceneList")).scenes.some(
                (s) => s.sceneUuid === change.before,
              )
            : (await this.client.call("GetInputList")).inputs.some(
                (i) => i.inputUuid === change.target,
              );
        const decision = decideReturn(
          change,
          exists
            ? { kind: "value", value: await this.readChange(change) }
            : { kind: "missing" },
        );
        switch (decision) {
          case "complete":
            continue;
          case "restore":
            await this.writeChange(change, true);
            break;
          case "preserve":
            break;
          default:
            unreachable(decision);
        }
        receipt = settleChange(
          receipt,
          index,
          decision === "restore" ? "restored" : "preserved",
        );
        state = await this.persist({ ...state, active: receipt });
      }
      return this.persist({ ...state, active: null });
    });
  }
}
