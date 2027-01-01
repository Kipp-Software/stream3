import * as Schema from "effect/Schema";
import { audienceProviders } from "../integrations/platform-capabilities";
export { audienceProviders } from "../integrations/platform-capabilities";
const text = Schema.String;
const choice = Schema.Struct({
  id: text,
  title: text,
  votes: Schema.NullOr(Schema.Number),
});
export const AudienceResourcesSchema = Schema.Struct({
  rewards: Schema.Array(
    Schema.Struct({
      id: text,
      title: text,
      cost: Schema.Number,
      prompt: text,
      enabled: Schema.Boolean,
      paused: Schema.Boolean,
      manageable: Schema.NullOr(Schema.Boolean),
    }),
  ),
  polls: Schema.Array(
    Schema.Struct({
      id: text,
      title: text,
      status: text,
      choices: Schema.Array(choice),
    }),
  ),
  predictions: Schema.Array(
    Schema.Struct({
      id: text,
      title: text,
      status: text,
      winningOutcomeId: Schema.NullOr(text),
      outcomes: Schema.Array(
        Schema.Struct({
          id: text,
          title: text,
          users: Schema.Number,
          points: Schema.Number,
        }),
      ),
    }),
  ),
  redemptions: Schema.Array(
    Schema.Struct({
      id: text,
      rewardId: text,
      user: text,
      input: text,
      status: text,
      redeemedAt: text,
    }),
  ),
});
export type AudienceResources = Schema.Schema.Type<
  typeof AudienceResourcesSchema
>;
export const AudienceCatalogSchema = Schema.Union([
  Schema.Struct({
    section: Schema.Literal("rewards"),
    provider: Schema.Literals(audienceProviders.rewards),
    canManage: Schema.Boolean,
    data: AudienceResourcesSchema.fields.rewards,
  }),
  Schema.Struct({
    section: Schema.Literal("polls"),
    provider: Schema.Literals(audienceProviders.polls),
    canManage: Schema.Boolean,
    data: AudienceResourcesSchema.fields.polls,
  }),
  Schema.Struct({
    section: Schema.Literal("predictions"),
    provider: Schema.Literals(audienceProviders.predictions),
    canManage: Schema.Boolean,
    data: AudienceResourcesSchema.fields.predictions,
  }),
  Schema.Struct({
    section: Schema.Literal("redemptions"),
    provider: Schema.Literals(audienceProviders.rewards),
    rewardId: Schema.String,
    canManage: Schema.Boolean,
    data: AudienceResourcesSchema.fields.redemptions,
  }),
]);
export type AudienceCatalog = Schema.Schema.Type<typeof AudienceCatalogSchema>;
export const AudienceQuerySchema = Schema.Union([
  Schema.Struct({
    provider: Schema.Literals(audienceProviders.rewards),
    section: Schema.Literal("rewards"),
  }),
  Schema.Struct({
    provider: Schema.Literals(audienceProviders.polls),
    section: Schema.Literal("polls"),
  }),
  Schema.Struct({
    provider: Schema.Literals(audienceProviders.predictions),
    section: Schema.Literal("predictions"),
  }),
  Schema.Struct({
    section: Schema.Literal("redemptions"),
    provider: Schema.Literals(audienceProviders.rewards),
    rewardId: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  }),
]);
export type AudienceQuery = Schema.Schema.Type<typeof AudienceQuerySchema>;

/** Shared authoring and execution bounds. Provider wire formats stay in adapters. */
export const audienceInteractions = {
  polls: {
    titleLength: 60,
    choiceLength: 25,
    minChoices: 2,
    maxChoices: 5,
    minDuration: 15,
    maxDuration: 1800,
    defaultDuration: 60,
  },
  predictions: {
    titleLength: 45,
    choiceLength: 25,
    minChoices: 2,
    maxChoices: 10,
    minDuration: 30,
    maxDuration: 1800,
    defaultDuration: 120,
  },
} as const;

/** Shared errors for resolved questions; draft templates are validated after expansion. */
export function audienceQuestionError(
  kind: keyof typeof audienceInteractions,
  title: string,
  choices: readonly string[],
  duration: number,
): string | undefined {
  const limits = audienceInteractions[kind];
  if (!title.trim() || choices.some((choice) => !choice.trim()))
    return "Enter a question and each choice.";
  if (
    title.length > limits.titleLength ||
    choices.some((choice) => choice.length > limits.choiceLength)
  )
    return `Use a title up to ${limits.titleLength} characters and choices up to ${limits.choiceLength} characters.`;
  if (choices.length < limits.minChoices || choices.length > limits.maxChoices)
    return `Use ${limits.minChoices} to ${limits.maxChoices} choices.`;
  if (
    new Set(choices.map((choice) => choice.trim().toLowerCase())).size !==
    choices.length
  )
    return "Each choice must be different.";
  if (
    !Number.isInteger(duration) ||
    duration < limits.minDuration ||
    duration > limits.maxDuration
  )
    return `Use a duration from ${limits.minDuration} to ${limits.maxDuration} seconds.`;
}

export const youtubePollLimits = {
  titleLength: 100,
  choiceLength: 35,
  minChoices: 2,
  maxChoices: 4,
} as const;
export function youtubePollError(
  title: string,
  choices: readonly string[],
): string | undefined {
  if (!title.trim() || choices.some((choice) => !choice.trim()))
    return "Enter a question and each choice.";
  if (
    title.length > youtubePollLimits.titleLength ||
    choices.some((choice) => choice.length > youtubePollLimits.choiceLength)
  )
    return "Use a question up to 100 characters and choices up to 35 characters.";
  if (choices.length < 2 || choices.length > 4)
    return "YouTube polls require 2 to 4 choices.";
  if (
    new Set(choices.map((choice) => choice.trim().toLowerCase())).size !==
    choices.length
  )
    return "Each choice must be different.";
}
export const rewardTitleLength = { twitch: 45, kick: 50 } as const;
