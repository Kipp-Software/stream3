import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import { youtubeCommonLabels } from "./youtube";
import {
  youtubeModeFieldsSchema,
  youtubeModeExample,
  type YoutubeModeEvent,
} from "../../youtube/youtube-mode-events";
function modeEvent(event: YoutubeModeEvent, label: string) {
  return defineSchemaEvent({
    source: "youtube",
    event,
    visibility: "public",
    delivery: "durable",
    payload: youtubeModeFieldsSchema(event),
    example: youtubeModeExample(event),
    labels: {
      ...youtubeCommonLabels,
      status: "Observed members-only transition",
    },
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        key: `youtube:${event}`,
        event,
        label,
        source: "youtube",
        platform: "youtube",
      },
    ],
  });
}
export const youtubeModeAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.sponsor_only_started": modeEvent(
    "stream3.youtube.sponsor_only_started",
    "YouTube Sponsor Only Started",
  ),
  "youtube:stream3.youtube.sponsor_only_ended": modeEvent(
    "stream3.youtube.sponsor_only_ended",
    "YouTube Sponsor Only Ended",
  ),
});
