import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import { youtubeCommonLabels } from "./youtube";
import {
  youtubePollFieldsSchema,
  youtubePollExample,
  type YoutubePollEvent,
} from "../../youtube/youtube-poll-events";
const labels = {
  ...youtubeCommonLabels,
  eventId: "Poll message ID (event alias)",
  poll_id: "Poll ID",
  status: "Observed poll status",
  poll_event: "Native poll event",
  observation_kind: "Observation kind",
  continuity: "Observation continuity",
  provenance: "Observation source",
  observed_at: "Local observation time",
  question: "Question",
  options: "Ordered options",
  totalOptions: "Observed option count",
  totalVotes: "Total votes",
  totalVotesExact: "Exact total votes",
  "poll.question": "Question (source alias)",
  "poll.options.count": "Observed option count (source alias)",
  "poll.totalVotes": "Total votes (source alias)",
  "poll.totalVotesExact": "Exact total votes",
  "poll.option0.text": "Option 0 text",
  "poll.option0.votes": "Option 0 votes",
  "poll.option0.votesExact": "Option 0 exact votes",
  "poll.option1.text": "Option 1 text",
  "poll.option1.votes": "Option 1 votes",
  "poll.option1.votesExact": "Option 1 exact votes",
  "poll.option2.text": "Option 2 text",
  "poll.option2.votes": "Option 2 votes",
  "poll.option2.votesExact": "Option 2 exact votes",
  "poll.option3.text": "Option 3 text",
  "poll.option3.votes": "Option 3 votes",
  "poll.option3.votesExact": "Option 3 exact votes",
  "poll.winningOption.text": "First winning option text",
  "poll.winningOption.votes": "Winning votes",
  "poll.winningOption.votesExact": "Exact winning votes",
};
function pollEvent(event: YoutubePollEvent, label: string) {
  return defineSchemaEvent({
    source: "youtube",
    event,
    visibility: "public",
    delivery: "durable",
    payload: youtubePollFieldsSchema(event),
    example: youtubePollExample(event),
    labels,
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
export const youtubePollAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.poll_started": pollEvent(
    "stream3.youtube.poll_started",
    "YouTube Poll Started / observations",
  ),
  "youtube:stream3.youtube.poll_updated": pollEvent(
    "stream3.youtube.poll_updated",
    "YouTube Poll Updated / observations",
  ),
  "youtube:stream3.youtube.poll_closed": pollEvent(
    "stream3.youtube.poll_closed",
    "YouTube Poll Closed / source fields",
  ),
});
