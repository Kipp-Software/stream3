import * as Schema from "effect/Schema";
import { bindCatalog } from "./automation-catalog-core";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
export const CoreVoiceConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  executable: text(4096),
  model: text(4096),
  language: text(16),
});
export type CoreVoiceConfiguration = typeof CoreVoiceConfigurationSchema.Type;
export const CoreVoiceCommandSchema = Schema.Struct({
  id: text(100),
  phrase: text(200),
  enabled: Schema.Boolean,
});
export type CoreVoiceCommand = typeof CoreVoiceCommandSchema.Type;
export const coreVoiceOperationSchemas = {
  "voice-command": Schema.Struct({
    type: Schema.Literal("voice-command"),
    configuration: CoreVoiceCommandSchema,
  }),
  "voice-command-state": Schema.Struct({
    type: Schema.Literal("voice-command-state"),
    id: text(100),
    enabled: Schema.Boolean,
  }),
};
export const coreVoiceActionCatalog = bindCatalog(coreVoiceOperationSchemas, {
  "voice-command": {
    label: "Set voice command",
    output: Schema.Struct({ configured: Schema.Boolean }),
    policy: { effect: "write", retry: "never" },
    create: () => ({
      type: "voice-command" as const,
      configuration: { id: "command", phrase: "", enabled: true },
    }),
  },
  "voice-command-state": {
    label: "Set voice command state",
    output: Schema.Struct({ configured: Schema.Boolean }),
    policy: { effect: "write", retry: "never" },
    create: () => ({
      type: "voice-command-state" as const,
      id: "command",
      enabled: true,
    }),
  },
});
