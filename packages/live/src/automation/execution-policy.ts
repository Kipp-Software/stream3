import {
  elgatoExecutionOutput,
  pointsExecutionOutput,
  coreControlExecutionOutput,
  coreExecutionOutput,
  coreDesktopExecutionOutput,
  YoutubeChatSendPlanSchema,
  youtubeChatSendPlanMatches,
  platformExecutionMode,
  obsActionCatalog,
  obsExecutionOutput,
  FirstWordsResetPlanSchema,
  TwitchSubCounterSetPlanSchema,
  twitchSubCounterSetPlanMatches,
  KickChatSendPlanSchema,
  kickChatSendPlanMatches,
  TwitchChatSendPlanSchema,
  TwitchChatAnnouncementPlanSchema,
  twitchChatSendPlanMatches,
  twitchChatAnnouncementPlanMatches,
  UserGroupPlanSchema,
  userGroupPlanMatches,
  TwitchGuestStarMutationPlanSchema,
  isTwitchGuestStarOperation,
  isPreparedPlatformOperation,
  twitchGuestStarPlanMatches,
  TwitchUserSelectionPlanSchema,
  isTwitchUserSelectionOperation,
  twitchUserSelectionPlanMatches,
  resolvePlatformOperation,
  platformExecutionOutput,
  isTwitchChatStep,
  twitchChatStepError,
  twitchChatSendResultCapacity,
  twitchChatSendExample,
  youtubeChatResultCapacity,
  youtubeChatExample,
  youtubeChatStepError,
  obsItemPropertiesExample,
  kickChatResultCapacity,
  kickChatError,
  resolveAutomationStep,
  resolveBindings,
  AutomationReferenceError,
  resolveObsColor,
  resolveObsScreenshot,
  AutomationStepSchema,
  type AutomationPlanStep,
  type AutomationRuntimeFields,
  type AutomationStep,
} from "@stream3/contracts";

import type { ExternalStep } from "./actions.ts";

import { RequestError } from "@stream3/workflows/errors";

import * as Schema from "effect/Schema";

type ExecutableStep = Extract<
  AutomationStep,
  {
    type:
      | "quote"
      | "core"
      | "core-control"
      | "elgato"
      | "core-desktop"
      | "points"
      | "midi"
      | "audio"
      | "first-words-reset"
      | "streamlabs-wheel"
      | "discord"
      | "http"
      | "platform"
      | "obs-read"
      | "obs"
      | "chat"
      | "alert";
  }
>;
export const isKickChatStep = (
  step: AutomationPlanStep,
): step is Extract<AutomationStep, { type: "chat" }> =>
  step.type === "chat" && step.provider === "kick";
export const hasOwnedOutcome = (step: AutomationPlanStep) =>
  (step.type === "core" && step.operation.type === "app-whisper-code") ||
  executionPolicy(step).owned;
export function resolveExecutableStep(
  step: ExecutableStep,
  fields: AutomationRuntimeFields,
  draw: number,
  literal = false,
  reviewCommand = false,
): ExecutableStep {
  let templated = step;
  if ("bindings" in templated && templated.bindings?.length) {
    if (literal)
      throw new AutomationReferenceError(
        "Step bindings cannot be used as literal inputs",
      );
    const bound = resolveBindings(templated, fields, (value) =>
      resolveAutomationStep(value, fields),
    );
    if (
      Schema.decodeUnknownExit(AutomationStepSchema, {
        onExcessProperty: "error",
      })(bound)._tag === "Failure"
    )
      throw new AutomationReferenceError(
        "Invalid resolved input for " +
          bound.type +
          "." +
          bound.operation.type +
          " at " +
          templated.bindings.map((b) => b.field).join(", ") +
          ". Check the result type and range.",
      );
    templated = bound;
  } else if (!literal) templated = resolveAutomationStep(step, fields);
  if (templated.type === "platform")
    templated = {
      ...templated,
      operation: resolvePlatformOperation(templated.operation),
    };
  const resolved =
    templated.type === "obs" && templated.operation.type === "color-source"
      ? {
          ...templated,
          operation: resolveObsColor(templated.operation, draw),
        }
      : templated.type === "obs" && templated.operation.type === "screenshot"
        ? {
            ...templated,
            operation: resolveObsScreenshot(templated.operation),
          }
        : templated;
  Schema.decodeUnknownSync(AutomationStepSchema)(resolved);
  if (isTwitchChatStep(resolved)) {
    const error = twitchChatStepError(resolved, true);
    if (error) throw new Error(error);
    if (
      resolved.text.trimStart().startsWith("!") &&
      (!reviewCommand || !resolved.twitchCommandApp || literal)
    )
      throw new Error("Automation replies cannot start with a command prefix");
  }

  if (isKickChatStep(resolved)) {
    const error = kickChatError({ ...resolved, provider: "kick" }, true);
    if (error) throw new Error(error);
  }
  if (resolved.type === "chat" && resolved.provider === "youtube") {
    const invalid = youtubeChatStepError(resolved, true);
    if (invalid) throw new Error(invalid);
  }

  return resolved;
}
export function executionCapacity(
  resolved: ExecutableStep,
): AutomationRuntimeFields | undefined {
  if (resolved.type === "elgato")
    return elgatoExecutionOutput(resolved.operation, "capacity");
  if (resolved.type === "core-desktop")
    return coreDesktopExecutionOutput(resolved.operation, "capacity");
  if (resolved.type === "points")
    return pointsExecutionOutput(resolved.operation, "capacity");
  if (resolved.type === "core-control")
    return coreControlExecutionOutput(resolved.operation, "capacity");
  if (resolved.type === "core")
    return coreExecutionOutput(resolved.operation, "capacity");
  if (resolved.type === "first-words-reset") return { reset: true };
  if (isTwitchChatStep(resolved)) return twitchChatSendResultCapacity;
  if (resolved.type === "chat" && resolved.provider === "youtube")
    return youtubeChatResultCapacity;
  if (resolved.type === "platform")
    return platformExecutionOutput(resolved.operation, "capacity");
  if (isKickChatStep(resolved)) return kickChatResultCapacity;
  if (resolved.type === "obs")
    return obsExecutionOutput(resolved.operation, "capacity");
  return undefined;
}
export function executionPreview(
  resolved: ExecutableStep,
  selectionDraw: number | undefined,
): AutomationRuntimeFields | undefined {
  if (resolved.type === "elgato")
    return elgatoExecutionOutput(resolved.operation, "preview");
  if (resolved.type === "core-desktop")
    return coreDesktopExecutionOutput(resolved.operation, "preview");
  if (resolved.type === "points")
    return pointsExecutionOutput(resolved.operation, "preview");
  if (resolved.type === "core-control")
    return coreControlExecutionOutput(resolved.operation, "preview");
  if (resolved.type === "core")
    return coreExecutionOutput(resolved.operation, "preview");
  if (isTwitchChatStep(resolved))
    return {
      ...twitchChatSendExample,
      sender: resolved.twitchSender ?? "user",
      sender_id: resolved.twitchSender === "bot" ? "456" : "123",
    };
  if (resolved.type === "chat" && resolved.provider === "youtube")
    return { ...youtubeChatExample, sender: resolved.youtubeSender ?? "user" };
  if (resolved.type === "platform")
    return platformExecutionOutput(resolved.operation, "preview");
  if (
    resolved.type === "obs-read" &&
    resolved.operation.type === "item-properties"
  )
    return obsItemPropertiesExample;
  if (resolved.type === "obs")
    return obsExecutionOutput(resolved.operation, "preview", selectionDraw);
  if (resolved.type === "first-words-reset") return { reset: true };
  if (isKickChatStep(resolved))
    return {
      ...kickChatResultCapacity,
      details_available: true,
      sender: resolved.kickSender ?? "user",
    };
  return undefined;
}

/** Interpreter policy is independent of provider names and operation variants. */
export function executionPolicy(step: AutomationPlanStep): {
  owned: boolean;
  prepared: boolean;
  randomSelection: boolean;
  progress: boolean;
} {
  let owned = false,
    prepared = false,
    randomSelection = false,
    progress = false;
  if (step.type === "platform") {
    const mode = platformExecutionMode(step.operation);
    owned = mode !== "direct";
    prepared = mode === "prepared";
  } else if (step.type === "obs") {
    return obsActionCatalog[step.operation.type].execution;
  } else if (step.type === "chat" && step.provider === "youtube") {
    owned = true;
    prepared = true;
  } else if (
    isTwitchChatStep(step) ||
    isKickChatStep(step) ||
    step.type === "first-words-reset"
  ) {
    owned = prepared = true;
  } else owned = step.type === "obs-request";
  return { owned, prepared, randomSelection, progress };
}
export function validateExecutionPreparation(
  step: AutomationStep,
  fields: unknown,
) {
  if (step.type === "platform" && step.operation.type === "sub-counter-set") {
    const plan = Schema.decodeUnknownSync(TwitchSubCounterSetPlanSchema)(
      fields,
    );
    if (!twitchSubCounterSetPlanMatches(step.operation, plan))
      throw new RequestError(
        "Prepared Twitch sub counter desired count changed before commit.",
        409,
      );
  }
  if (
    step.type === "platform" &&
    isTwitchUserSelectionOperation(step.operation)
  ) {
    const plan = Schema.decodeUnknownSync(TwitchUserSelectionPlanSchema)(
      fields,
    );
    if (!twitchUserSelectionPlanMatches(step.operation, plan))
      throw new RequestError(
        "Prepared Twitch user selection changed before admission.",
        409,
      );
  }
  if (
    step.type === "platform" &&
    isTwitchGuestStarOperation(step.operation) &&
    isPreparedPlatformOperation(step.operation)
  ) {
    const plan = Schema.decodeUnknownSync(TwitchGuestStarMutationPlanSchema)(
      fields,
    );
    if (!twitchGuestStarPlanMatches(step.operation, plan))
      throw new RequestError(
        "Prepared Guest Star intent changed before dispatch.",
        409,
      );
  }
  if (
    step.type === "platform" &&
    (step.operation.type === "user-group-add" ||
      step.operation.type === "user-group-remove")
  ) {
    const plan = Schema.decodeUnknownSync(UserGroupPlanSchema)(fields);
    if (!userGroupPlanMatches(step.operation, plan))
      throw new RequestError(
        "Prepared user group intent changed before commit.",
        409,
      );
  }
  if (isTwitchChatStep(step)) {
    const plan = Schema.decodeUnknownSync(TwitchChatSendPlanSchema)(fields);
    if (!twitchChatSendPlanMatches(step, plan))
      throw new RequestError(
        "Prepared Twitch send changed before dispatch.",
        409,
      );
  }
  if (step.type === "platform" && step.operation.type === "chat-announcement") {
    const plan = Schema.decodeUnknownSync(TwitchChatAnnouncementPlanSchema)(
      fields,
    );
    if (!twitchChatAnnouncementPlanMatches(step.operation, plan))
      throw new RequestError(
        "Prepared Twitch announcement changed before dispatch.",
        409,
      );
  }
  if (step.type === "chat" && step.provider === "youtube") {
    const plan = Schema.decodeUnknownSync(YoutubeChatSendPlanSchema)(fields);
    if (!youtubeChatSendPlanMatches(step, plan))
      throw new RequestError(
        "Prepared YouTube send changed before dispatch.",
        409,
      );
  }
  if (isKickChatStep(step)) {
    const plan = Schema.decodeUnknownSync(KickChatSendPlanSchema)(fields);
    if (!kickChatSendPlanMatches(step, plan))
      throw new RequestError(
        "Prepared Kick send changed before dispatch.",
        409,
      );
  }
  if (step.type === "first-words-reset") {
    const plan = Schema.decodeUnknownSync(FirstWordsResetPlanSchema)(fields);
    if (plan.provider !== step.provider)
      throw new RequestError(
        "First Words reset account changed before preparation.",
        409,
      );
  }
}

export function ownsExecution(
  step: AutomationPlanStep,
): step is Exclude<ExternalStep, { type: "core-desktop" | "elgato" }> {
  return executionPolicy(step).owned;
}
