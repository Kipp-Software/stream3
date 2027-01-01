import { CurrencyDefinitionsSchema } from "../automation/loyalty";
import { CollectionModelSchema } from "../automation/automation-plugin-data";
import { TwitchCommandDeclarationSchema } from "./chat-commands";
import { WhisperDeclarationSchema } from "./whisper";
import { HueDeclarationSchema } from "./hue";
import * as Schema from "effect/Schema";
import { CommunityMediaListSchema, CommunitySoundsSchema } from "./media";
import { CommunityDirectoriesSchema } from "./directories";
const namespace = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/u),
);
const names = Schema.Array(namespace).check(
  Schema.isMaxLength(32),
  Schema.makeFilter(
    (values) =>
      new Set(values).size === values.length ||
      "Resource namespaces must be unique",
  ),
);
export const CommunityResourcesSchema = Schema.Struct({
  collections: names,
  models: Schema.optional(
    Schema.Array(CollectionModelSchema).check(Schema.isMaxLength(32)),
  ),
  twitchCommands: Schema.optional(TwitchCommandDeclarationSchema),
  whisper: Schema.optional(WhisperDeclarationSchema),
  hue: Schema.optional(HueDeclarationSchema),
  media: Schema.optional(CommunityMediaListSchema),
  sounds: Schema.optional(CommunitySoundsSchema),
  directories: Schema.optional(CommunityDirectoriesSchema),
  jobNamespaces: names,
  currencies: Schema.optional(CurrencyDefinitionsSchema),
  sharedBalances: Schema.optional(names),
}).check(
  Schema.makeFilter(
    ({ models = [], collections }) =>
      (new Set(models.map((m) => m.collection)).size === models.length &&
        models.every((m) => collections.includes(m.collection))) ||
      "Declare each typed model once under its own collection namespace.",
  ),
);
export type CommunityResources = typeof CommunityResourcesSchema.Type;
