import { automationEventCatalog } from "./automation-event-catalog";
import type { EventEnvelope } from "./automation-event-contract";
import {
  createEventCodec,
  type EventClient,
  type EventMetadata,
} from "./automation-event-codec";

export type AutomationEventId = keyof typeof automationEventCatalog;
export type AutomationEvent<K extends AutomationEventId = AutomationEventId> =
  EventEnvelope<typeof automationEventCatalog, K>;
export type AutomationEventData<K extends AutomationEventId> =
  AutomationEvent<K>["data"];
export type AutomationEventMetadata = EventMetadata;
/** Public boundaries authorize subscriptions before selecting and projecting an event. */
export const {
  has: isAutomationEventId,
  project: projectAutomationEvent,
  decode: decodeAutomationEvent,
} = createEventCodec(automationEventCatalog);
export type AutomationEventClient = EventClient<typeof automationEventCatalog>;
