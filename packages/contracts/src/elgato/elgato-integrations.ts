import * as Schema from "effect/Schema";
import {
  ElgatoStudioConfigurationSchema,
  elgatoStudioOperationSchemas,
} from "../automation/automation-elgato-studio";
import {
  CameraHubConfigurationSchema,
  cameraHubOperationSchemas,
} from "../automation/automation-elgato-camera-hub";
import {
  WaveLinkConfigurationSchema,
  waveLinkOperationSchemas,
} from "../automation/automation-elgato-wave-link";
import {
  WaveLink3ConfigurationSchema,
  waveLink3OperationSchemas,
} from "../automation/automation-elgato-wave-link-3";
import {
  ControlCenterDeviceSchema,
  controlCenterOperationSchemas,
} from "../automation/automation-elgato-control-center";
const revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const ElgatoDeckConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  mcp: Schema.Boolean,
});
export const ElgatoSetupSchema = Schema.Union([
  elgatoStudioOperationSchemas["studio-configure"],
  cameraHubOperationSchemas["camera-hub-configure"],
  waveLinkOperationSchemas["wave-link-configure"],
  waveLink3OperationSchemas["wave-link-3-configure"],
  controlCenterOperationSchemas["control-center-configure"],
  controlCenterOperationSchemas["control-center-remove"],
  Schema.Struct({
    type: Schema.Literal("stream-deck-configure"),
    configuration: ElgatoDeckConfigurationSchema,
    expectedRevision: revision,
  }),
]);
export type ElgatoSetup = typeof ElgatoSetupSchema.Type;
function socket<C extends Schema.Top>(configuration: C) {
  return Schema.Struct({
    configuration,
    revision,
    connected: Schema.Boolean,
    error: Schema.String,
  });
}
export const ElgatoIntegrationsSchema = Schema.Struct({
  studio: socket(ElgatoStudioConfigurationSchema),
  camera: socket(CameraHubConfigurationSchema),
  wave: socket(WaveLinkConfigurationSchema),
  wave3: socket(WaveLink3ConfigurationSchema),
  lights: Schema.Array(
    Schema.Struct({
      device: ControlCenterDeviceSchema,
      revision,
      connected: Schema.Boolean,
      error: Schema.String,
    }),
  ).check(Schema.isMaxLength(32)),
  deck: Schema.Struct({
    configuration: ElgatoDeckConfigurationSchema,
    revision,
  }),
});
export type ElgatoIntegrations = typeof ElgatoIntegrationsSchema.Type;
export function isElgatoSetupOperation(type: string): boolean {
  return [
    "studio-configure",
    "camera-hub-configure",
    "wave-link-configure",
    "wave-link-3-configure",
    "wave-link-3-remove",
    "control-center-configure",
    "control-center-remove",
  ].includes(type);
}

import type {
  AutomationPlacement,
  AutomationRoot,
} from "../automation/automation-placement";
export function configuredElgatoProducts(
  settings: ElgatoIntegrations,
): AutomationRoot[] {
  return [
    ...(settings.studio.revision > 0 ? ["elgato-studio" as const] : []),
    ...(settings.camera.revision > 0 ? ["elgato-camera-hub" as const] : []),
    ...(settings.wave.revision > 0 ? ["elgato-wave-link" as const] : []),
    ...(settings.wave3.revision > 0 ? ["elgato-wave-link-3" as const] : []),
    ...(settings.lights.length ? ["elgato-control-center" as const] : []),
    ...(settings.deck.configuration.enabled || settings.deck.configuration.mcp
      ? ["elgato-stream-deck" as const]
      : []),
  ];
}
export function elgatoPlacementAvailable(
  placement: AutomationPlacement,
  settings: ElgatoIntegrations | null,
): boolean {
  if (placement.root !== "elgato-stream-deck") return true;
  return Boolean(
    placement.group === "mcp"
      ? settings?.deck.configuration.mcp
      : settings?.deck.configuration.enabled,
  );
}
