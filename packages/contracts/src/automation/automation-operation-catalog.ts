import { elgatoActionCatalog } from "./automation-elgato";
import { coreControlActionCatalog } from "./automation-core-controls";
import { pointsActionCatalog } from "./automation-points";
import { coreOperationCatalog } from "./automation-core";
import { coreDesktopActionCatalog } from "./automation-core-desktop";
import { calculationInvocationCatalog } from "./automation-calculation-catalog";
import { KickChatSenderSchema } from "../kick/kick-chat";
import { signalActionCatalog } from "./automation-signals";
import * as Schema from "effect/Schema";
import {
  bindCatalog,
  defineCatalog,
  namespaceCatalog,
  type CatalogInput,
  type CatalogOutput,
} from "./automation-catalog-core";
import { AutomationStepSchemas } from "./automation";
import { obsActionCatalog } from "./automation-obs-catalog";
export { obsActionCatalog } from "./automation-obs-catalog";
import { obsReadCatalog } from "./automation-obs-read";
export { obsReadCatalog } from "./automation-obs-read";
import { AutomationAudioSchemas, SpeechVoiceSchema } from "./automation-media";
import {
  AutomationQuoteOperationSchemas,
  AutomationQuoteMetadataSchema,
} from "./automation-data";
import { platformActionCatalog } from "./automation-platform-catalog";
import { AutomationRuntimeFieldsSchema } from "./automation-value";

const acknowledged = Schema.Struct({ acknowledged: Schema.Boolean });
const empty = Schema.Void;
const mutation = { effect: "write", retry: "never" } as const;
const read = { effect: "read", retry: "safe" } as const;
const local = { effect: "local", retry: "never" } as const;
const operation = <const S extends Schema.Top>(
  output: S,
  policy = mutation as {
    effect: "write" | "read" | "local";
    retry: "never" | "safe";
  },
) => ({ output, policy });

const quote = Schema.Struct({
  quote_id: Schema.Number,
  quote_text: Schema.String,
  quote_author: Schema.String,
  quote_created: Schema.Number,
  quote_platform: AutomationQuoteMetadataSchema.fields.platform,
  quote_user_id: Schema.String,
  quote_game: Schema.String,
  quote_time: Schema.Number,
});
export const quoteActionCatalog = bindCatalog(AutomationQuoteOperationSchemas, {
  add: operation(quote, local),
  get: operation(quote, read),
  show: operation(quote, local),
  random: operation(quote, read),
  count: operation(Schema.Struct({ quote_count: Schema.Number }), read),
  search: operation(
    Schema.Union([
      Schema.Struct({
        found: Schema.Literal(false),
        quote_count: Schema.Number,
      }),
      Schema.Struct({
        found: Schema.Literal(true),
        quote_count: Schema.Number,
        quote_position: Schema.Number,
        quote_revision: Schema.Number,
        quote_book_revision: Schema.String,
        ...quote.fields,
      }),
    ]),
    read,
  ),
  remove: operation(quote, local),
});
export const audioActionCatalog = bindCatalog(AutomationAudioSchemas, {
  "sound-file": operation(Schema.Struct({ completed: Schema.Boolean })),
  "sound-folder": operation(Schema.Struct({ completed: Schema.Boolean })),
  stop: operation(Schema.Struct({ completed: Schema.Boolean })),
  "stop-all": operation(Schema.Struct({ completed: Schema.Boolean })),
  sound: operation(Schema.Struct({ completed: Schema.Boolean })),
  speech: operation(Schema.Struct({ completed: Schema.Boolean })),
  "speech-stop": operation(Schema.Struct({ completed: Schema.Boolean })),
  voices: operation(
    Schema.Struct({
      voices: Schema.mutable(Schema.Array(SpeechVoiceSchema)).check(
        Schema.isMaxLength(20),
      ),
      nextOffset: Schema.NullOr(Schema.Int),
      truncated: Schema.Boolean,
      observedAt: Schema.Number,
    }),
    read,
  ),
});
/** Stable names identify concrete operations. Dynamic HTTP/custom outputs remain bounded records. */
export const automationOperationCatalog = defineCatalog({
  ...namespaceCatalog("elgato", elgatoActionCatalog),
  ...namespaceCatalog("platform", platformActionCatalog),
  ...namespaceCatalog("points", pointsActionCatalog),
  ...namespaceCatalog("core", coreOperationCatalog),
  ...namespaceCatalog("core-control", coreControlActionCatalog),
  ...namespaceCatalog("core-desktop", coreDesktopActionCatalog),
  ...namespaceCatalog("obs", obsActionCatalog),
  ...namespaceCatalog("obs-read", obsReadCatalog),
  ...namespaceCatalog("quote", quoteActionCatalog),
  ...namespaceCatalog("audio", audioActionCatalog),
  ...namespaceCatalog("signal", signalActionCatalog),
  ...namespaceCatalog("calculate", calculationInvocationCatalog),
  "chat.send": {
    input: AutomationStepSchemas.chat,
    ...operation(
      Schema.Struct({
        ok: Schema.Boolean,
        message_id: Schema.optional(Schema.NullOr(Schema.String)),
        details_available: Schema.optional(Schema.Boolean),
        sender: Schema.optional(KickChatSenderSchema),
        fallback_used: Schema.optional(Schema.Boolean),
      }),
    ),
  },
  "http.request": {
    input: AutomationStepSchemas.http,
    ...operation(AutomationRuntimeFieldsSchema),
  },
  "obs.request": {
    input: AutomationStepSchemas["obs-request"],
    ...operation(AutomationRuntimeFieldsSchema),
  },
  "discord.send": {
    input: AutomationStepSchemas.discord,
    ...operation(
      Schema.Struct({
        message_id: Schema.String,
        confirmed: Schema.Boolean,
        thread_id: Schema.optional(Schema.String),
      }),
    ),
  },
  "midi.send": {
    input: AutomationStepSchemas.midi,
    ...operation(empty),
  },
  "streamlabs-wheel.spin": {
    input: AutomationStepSchemas["streamlabs-wheel"],
    ...operation(acknowledged),
  },
  "first-words.reset": {
    input: AutomationStepSchemas["first-words-reset"],
    ...operation(Schema.Struct({ reset: Schema.Boolean }), local),
  },
  "alert.play": {
    input: AutomationStepSchemas.alert,
    ...operation(AutomationRuntimeFieldsSchema),
  },
});

export type AutomationOperationId = keyof typeof automationOperationCatalog;
export type AutomationOperationInput<K extends AutomationOperationId> =
  CatalogInput<typeof automationOperationCatalog, K>;
export type AutomationOperationOutput<K extends AutomationOperationId> =
  CatalogOutput<typeof automationOperationCatalog, K>;
/** Transport implementations must use durable admission; this does not expose raw adapters. */
export type AutomationOperationClient = {
  invoke<K extends AutomationOperationId>(
    id: K,
    input: AutomationOperationInput<K>,
    options?: { requestId?: string; signal?: AbortSignal },
  ): Promise<AutomationOperationOutput<K>>;
};
