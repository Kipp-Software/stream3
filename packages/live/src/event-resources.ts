import * as Context from "effect/Context";
import type { DatabaseConnection } from "@stream3/workflows";
import type { stageActivity } from "./activity-handlers.ts";
import type { stageAutomationInputs } from "./automation/event-intake.ts";
import type { ActivityJournal } from "./activity-journal.ts";

/** The live admission transaction owns receipts, readings, threshold crossings,
 * activities and pinned alert/automation intents. No studio document writer. */
export type EventResources = {
  orm: DatabaseConnection["Service"];
  events: ActivityJournal;
  publicationIdentity: () => readonly unknown[];
};

export const EventResources = Context.Service<EventResources>(
  "stream3/EventResources",
);

export class ActivityHandlers extends Context.Service<
  ActivityHandlers,
  {
    readonly stageActivity: typeof stageActivity;
    readonly stageInputs: typeof stageAutomationInputs;
  }
>()("stream3/ActivityHandlers") {}
