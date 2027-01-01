/** Admission permission is the viewer's trigger role, never an OAuth scope. */
const reasons = {
  "source-range": {
    label: "Higher-priority range matched",
    next: "Another eligible source-priority trigger matched a higher rank. Review its range or enable Always run on this trigger.",
  },
  trigger: {
    label: "No matching trigger",
    next: "Check the input type, source, event or chat pattern against the saved trigger.",
  },
  "event-variant": {
    label: "Event variant filtered",
    next: "The event identity matched, but its selected subtype or field filter did not. Compare the selected gift/reward variant and ranges with the received event; a manual preview bypasses admission.",
  },
  "first-words": {
    label: "First Words not eligible",
    next: "Check the selected session or until-reset policy and this verified viewer’s observed-message history. Observed chat participation is not watch time.",
  },
  "timer-live-unknown": {
    label: "Waiting for stream status",
    next: "Retry the production engine in Capture & devices. This timer waits for a fresh stream status.",
  },
  "timer-offline": {
    label: "Timer waiting for live",
    next: "This due timer requires an active stream. An in-action branch cannot run before the timer is admitted.",
  },
  permission: {
    label: "Viewer role not allowed",
    next: "Check the trigger’s allowed role. A moderator-only command needs a moderator or broadcaster.",
  },
  viewer: {
    label: "Viewer excluded",
    next: "Check this viewer’s ID against the trigger’s allow and deny lists.",
  },
  arguments: {
    label: "Command arguments invalid",
    next: "Check required arguments, number/boolean types and extra words. Quote arguments containing spaces.",
  },
  condition: {
    label: "Conditions not met",
    next: "Compare the input fields with the action’s conditions, including provider and reward IDs.",
  },
  disabled: {
    label: "Action disabled",
    next: "Save the action and enable it before trying again.",
  },
  duplicate: {
    label: "Already received",
    next: "This input was already handled. Open its existing run; a repeated delivery does not start another run.",
  },
  cooldown: {
    label: "Cooldown active",
    next: "Wait for the global or viewer cooldown, or adjust its duration and save.",
  },
  preview: {
    label: "Preview admitted",
    next: "Open the preview run to inspect its result. Preview does not perform live effects.",
  },
  admitted: {
    label: "Run admitted",
    next: "Open the run to see queued work, completed steps or execution errors. Admission alone does not mean completion.",
  },
  matched: {
    label: "Trigger matches",
    next: "Matching checks the saved trigger and conditions; it does not test connectivity, cooldowns or execute steps.",
  },
  "matched-draft": {
    label: "Saved draft matches",
    next: "This checks this saved action only. Cross-action source priority, live enablement, connectivity, cooldowns and execution are not tested.",
  },
  "matched-disabled": {
    label: "Matches, but disabled",
    next: "The sample matches. Save the action and enable it before expecting live runs.",
  },
  "show-mode": {
    label: "Suspended by show mode",
    next: "Check the active show mode’s selected actions. Switch to Normal or remove this action from the mode to allow new audience runs.",
  },
} satisfies Record<string, { label: string; next: string }>;
export function explainAutomationDecision(reason: string): {
  label: string;
  next: string;
} {
  const messages = /^timer-messages:(\d+)\/(\d+)$/.exec(reason);
  if (messages)
    return {
      label: `Timer waiting for chat (${messages[1]}/${messages[2]})`,
      next: "This is the count at the blocking transition, not a live counter. The baseline resets at a confirmed live transition or action revision; repeated blocked ticks are coalesced.",
    };
  if (Object.prototype.hasOwnProperty.call(reasons, reason))
    return reasons[reason as keyof typeof reasons];
  return {
    label: reason || "Unknown decision",
    next: "Inspect this decision and the run history for details.",
  };
}
