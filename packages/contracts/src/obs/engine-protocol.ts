import type { ObsImageStoreReplies } from "./obs-image-store";
import type { obsMediaActions } from "./obs-production";
import type { ObsProtocolEventName } from "./obs-protocol-events";

// The native method vocabulary for Live, Broadcast and offline maintenance.
// Dynamic settings and output payloads have feature-specific runtime decoders.
type Fields = Record<string, unknown>;
type Input = { inputName?: string; inputUuid?: string };
type Scene = { sceneName?: string; sceneUuid?: string };
type Source = { sourceName?: string; sourceUuid?: string };
type Placement = Scene & { sceneItemId: number };
type Filter = Source & { filterName: string };
type NamedScene = { sceneName: string; sceneUuid: string; sceneIndex?: number };
type SceneItem = Fields & {
  sceneItemId: number;
  sourceName: string;
  sourceUuid: string;
  sceneItemEnabled: boolean;
  sceneItemLocked: boolean;
  sceneItemIndex: number;
  sceneItemTransform: Fields;
};
type SourceFilter = Fields & {
  filterName: string;
  filterEnabled: boolean;
  filterKind: string;
  filterIndex: number;
  filterSettings: Fields;
};
type Output = {
  outputActive: boolean;
  outputDuration: number;
  outputBytes: number;
  outputTimecode: string;
};
type AudioTracks = { inputAudioTracks: Record<string, boolean> };
type Setting = { parameterCategory: string; parameterName: string };
type Persistent = { realm: "profile"; slotName: string };
type Screenshot = Source & {
  imageFormat: string;
  imageWidth?: number;
  imageHeight?: number;
  imageCompressionQuality?: number;
};
type Read<Result, Input = undefined> = [Input, Result];
type Write<Input = undefined, Result = void> = [Input, Result];

export type EngineOutputMethod =
  | "engineIdentity"
  | "outputSettings"
  | "configureOutput"
  | "arm"
  | "feed"
  | "stopFeed"
  | "heartbeat"
  | "startPrimary"
  | "stopPrimary"
  | "release"
  | "status";
type ControlMethod =
  | EngineOutputMethod
  | "retireEngine"
  | "streamClock"
  | "screenCaptureTargets"
  | "captureAccess"
  | "prepareMediaFrame"
  | keyof typeof ObsImageStoreReplies;
type Methods = Record<ControlMethod, [Fields, Fields]> & {
  GetVersion: Read<{
    obsVersion: string;
    availableRequests: string[];
    supportedImageFormats: string[];
  }>;
  GetStats: Read<{
    sceneSaveFailed?: boolean;
    activeFps: number;
    cpuUsage: number;
    renderSkippedFrames: number;
    previewTotalFrames: number;
  }>;
  GetVideoSettings: Read<{
    baseWidth: number;
    baseHeight: number;
    outputWidth: number;
    outputHeight: number;
    fpsNumerator: number;
    fpsDenominator: number;
  }>;
  GetProgramFrame: Read<{ imageData: string }>;
  GetPersistentData: Read<{ slotValue: unknown }, Persistent>;
  SetPersistentData: Write<Persistent & { slotValue: unknown }>;
  GetProfileList: Read<{ currentProfileName: string; profiles: string[] }>;
  GetProfileParameter: Read<
    { parameterValue: string | null; defaultParameterValue: string | null },
    Setting
  >;
  SetProfileParameter: Write<Setting & { parameterValue: string | null }>;
  GetSceneCollectionList: Read<{
    currentSceneCollectionName: string;
    sceneCollections: string[];
  }>;
  GetSceneList: Read<{
    currentProgramSceneName: string;
    currentProgramSceneUuid: string;
    currentPreviewSceneName: string | null;
    scenes: NamedScene[];
  }>;
  GetGroupList: Read<{ groups: string[] }>;
  CreateScene: Write<{ sceneName: string }, { sceneUuid: string }>;
  RemoveScene: Write<Scene>;
  SetSceneName: Write<Scene & { newSceneName: string }>;
  GetCurrentProgramScene: Read<NamedScene>;
  SetCurrentProgramScene: Write<Scene>;
  GetCurrentPreviewScene: Read<NamedScene>;
  SetCurrentPreviewScene: Write<Scene>;
  GetStudioModeEnabled: Read<{ studioModeEnabled: boolean }>;
  SetStudioModeEnabled: Write<{ studioModeEnabled: boolean }>;
  GetSceneTransitionList: Read<{
    transitions: Array<{ transitionKind: string; transitionName: string }>;
  }>;
  GetCurrentSceneTransition: Read<Fields>;
  SetCurrentSceneTransition: Write<{ transitionName: string }>;
  SetCurrentSceneTransitionDuration: Write<{ transitionDuration: number }>;
  GetCurrentSceneTransitionCursor: Read<{ transitionCursor: number }>;
  GetSceneItemList: Read<{ sceneItems: SceneItem[] }, Scene>;
  GetGroupSceneItemList: Read<{ sceneItems: SceneItem[] }, Scene>;
  GetSceneItemId: Read<
    { sceneItemId: number },
    Scene & Source & { searchOffset?: number }
  >;
  GetSceneItemSource: Read<
    { sourceName: string; sourceUuid: string },
    Placement
  >;
  GetSceneItemIndex: Read<{ sceneItemIndex: number }, Placement>;
  SetSceneItemIndex: Write<Placement & { sceneItemIndex: number }>;
  GetSceneItemTransform: Read<{ sceneItemTransform: Fields }, Placement>;
  SetSceneItemTransform: Write<Placement & { sceneItemTransform: Fields }>;
  GetSceneItemEnabled: Read<{ sceneItemEnabled: boolean }, Placement>;
  SetSceneItemEnabled: Write<Placement & { sceneItemEnabled: boolean }>;
  GetSceneItemLocked: Read<{ sceneItemLocked: boolean }, Placement>;
  SetSceneItemLocked: Write<Placement & { sceneItemLocked: boolean }>;
  GetSceneItemBlendMode: Read<{ sceneItemBlendMode: string }, Placement>;
  SetSceneItemBlendMode: Write<Placement & { sceneItemBlendMode: string }>;
  CreateSceneItem: Write<
    Scene & Source & { sceneItemEnabled?: boolean },
    { sceneItemId: number }
  >;
  RemoveSceneItem: Write<Placement>;
  GetInputList: Read<
    {
      inputs: Array<{
        inputName: string;
        inputUuid: string;
        inputKind: string;
        unversionedInputKind?: string;
      }>;
    },
    { inputKind?: string }
  >;
  GetInputKindList: Read<{ inputKinds: string[] }, { unversioned?: boolean }>;
  GetInputVolumeMeters: Read<{ inputs: unknown[] }>;
  GetSpecialInputs: Read<Record<string, string | null>>;
  GetInputDefaultSettings: Read<
    { defaultInputSettings: Fields },
    { inputKind: string }
  >;
  GetInputSettings: Read<{ inputKind: string; inputSettings: Fields }, Input>;
  SetInputSettings: Write<Input & { inputSettings: Fields; overlay?: boolean }>;
  GetInputPropertiesListPropertyItems: Read<
    { propertyItems: Fields[] },
    Input & { propertyName: string }
  >;
  PressInputPropertiesButton: Write<Input & { propertyName: string }>;
  SetInputName: Write<Input & { newInputName: string }>;
  CreateInput: Write<
    Scene & {
      inputName: string;
      inputKind: string;
      inputSettings?: Fields;
      sceneItemEnabled?: boolean;
    },
    { inputUuid: string; sceneItemId: number }
  >;
  RemoveInput: Write<Input>;
  GetInputMute: Read<{ inputMuted: boolean }, Input>;
  SetInputMute: Write<Input & { inputMuted: boolean }>;
  GetInputVolume: Read<
    { inputVolumeMul: number; inputVolumeDb: number },
    Input
  >;
  SetInputVolume: Write<
    Input & { inputVolumeMul?: number; inputVolumeDb?: number }
  >;
  GetInputAudioBalance: Read<{ inputAudioBalance: number }, Input>;
  SetInputAudioBalance: Write<Input & { inputAudioBalance: number }>;
  GetInputAudioSyncOffset: Read<{ inputAudioSyncOffset: number }, Input>;
  SetInputAudioSyncOffset: Write<Input & { inputAudioSyncOffset: number }>;
  GetInputAudioMonitorType: Read<{ monitorType: string }, Input>;
  SetInputAudioMonitorType: Write<Input & { monitorType: string }>;
  GetInputAudioTracks: Read<AudioTracks, Input>;
  SetInputAudioTracks: Write<Input & AudioTracks>;
  GetSourceActive: Read<
    { videoActive: boolean; videoShowing: boolean },
    Source
  >;
  GetSourceScreenshot: Read<{ imageData: string }, Screenshot>;
  SaveSourceScreenshot: Write<Screenshot & { imageFilePath: string }>;
  GetSourceFilterKindList: Read<{ sourceFilterKinds: string[] }>;
  GetSourceFilterList: Read<{ filters: SourceFilter[] }, Source>;
  GetSourceFilter: Read<SourceFilter, Filter>;
  GetSourceFilterDefaultSettings: Read<
    { defaultFilterSettings: Fields },
    { filterKind: string }
  >;
  CreateSourceFilter: Write<
    Filter & { filterKind: string; filterSettings?: Fields }
  >;
  RemoveSourceFilter: Write<Filter>;
  SetSourceFilterEnabled: Write<Filter & { filterEnabled: boolean }>;
  SetSourceFilterIndex: Write<Filter & { filterIndex: number }>;
  SetSourceFilterSettings: Write<
    Filter & { filterSettings: Fields; overlay?: boolean }
  >;
  GetMediaInputStatus: Read<
    { mediaState: string; mediaDuration: number; mediaCursor: number },
    Input
  >;
  SetMediaInputCursor: Write<Input & { mediaCursor: number }>;
  OffsetMediaInputCursor: Write<Input & { mediaCursorOffset: number }>;
  TriggerMediaInputAction: Write<
    Input & { mediaAction: (typeof obsMediaActions)[number] }
  >;
  GetOutputList: Read<{ outputs: Fields[] }>;
  GetRecordStatus: Read<Output & { outputPaused: boolean }>;
  StartRecord: Write;
  StopRecord: Write<undefined, { outputPath: string }>;
  PauseRecord: Write;
  ResumeRecord: Write;
  CreateRecordChapter: Write<{ chapterName?: string }>;
  GetReplayBufferStatus: Read<{ outputActive: boolean }>;
  GetLastReplayBufferReplay: Read<{ savedReplayPath: string }>;
  StartReplayBuffer: Write;
  StopReplayBuffer: Write;
  SaveReplayBuffer: Write;
  GetStreamStatus: Read<
    Output & {
      outputReconnecting: boolean;
      outputSkippedFrames: number;
      outputTotalFrames: number;
    }
  >;
  StopStream: Write;
};
export type EngineRequests = { [M in keyof Methods]: Methods[M][0] };
export type EngineResults = { [M in keyof Methods]: Methods[M][1] };

type EventData = {
  InputVolumeMeters: { inputs: unknown[] };
  ReplayBufferStateChanged: { outputActive: boolean; outputState: string };
  ReplayBufferSaved: { savedReplayPath: string };
  MediaInputPlaybackStarted: { inputName: string };
  MediaInputPlaybackEnded: { inputName: string };
};
export type EngineEvents = {
  [E in ObsProtocolEventName]: E extends keyof EventData
    ? EventData[E]
    : unknown;
};
