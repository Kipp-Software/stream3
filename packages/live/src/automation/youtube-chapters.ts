import { randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import type { ApiInput } from "@stream3/contracts";
import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type {
  ChapterRequest,
  ArchiveProposal,
} from "../accounts/youtube-archive.ts";
import type { automationRunStore } from "./run-store.ts";
import type { AutomationValues } from "./values.ts";
import type { ownerControls } from "./owner-controls.ts";

export type OwnerArchive = (
  request: ChapterRequest,
  signal: AbortSignal,
  commit?: { reviewed: ArchiveProposal; authorize: Workflow<void> },
) => Promise<ArchiveProposal>;
const stale = () =>
  new RequestError(
    "This chapter review changed or expired. Prepare and review it again.",
    409,
  );
type Review = {
  runId: string;
  mutationId: string;
  proposal: ArchiveProposal;
  expiresAt: number;
};
export function youtubeChapterReviews(
  runs: Pick<ReturnType<typeof automationRunStore>, "getRun">,
  controls: Pick<ReturnType<typeof ownerControls>, "lookup">,
  values: Pick<AutomationValues, "versioned">,
  archive?: OwnerArchive,
) {
  const reviews = new Map<string, Review>();
  const current = (id: string, expected?: Review) =>
    workflow(
      Effect.gen(function* () {
        const run = yield* runs.getRun(id);
        const owner = run?.ownerControl;
        if (
          !run ||
          run.status !== "completed" ||
          run.input.type !== "manual" ||
          run.dryRun ||
          !owner?.confirmed
        )
          throw stale();
        const { control } = yield* controls.lookup({
          ...owner,
          id: run.automationId,
          expectedRevision: run.revision,
        });
        const result = control.result;
        if (!result?.youtubeChapters || !control.confirm) throw stale();
        const value = yield* values.versioned("global", result.youtubeChapters);
        const record = value?.value;
        const videoId = run.input.fields.video;
        const lines = run.log.findLast(
          (row) => row.output && Object.hasOwn(row.output, result.key),
        )?.output?.[result.key];
        if (
          !record ||
          Array.isArray(record) ||
          typeof record !== "object" ||
          !value?.mutationId ||
          value.writer !== run.automationId ||
          typeof videoId !== "string" ||
          record.video !== videoId ||
          record.active !== false ||
          typeof lines !== "string" ||
          !lines ||
          record.lines !== lines ||
          (expected &&
            (expected.mutationId !== value.mutationId ||
              Date.now() >= expected.expiresAt))
        )
          throw stale();
        return { request: { videoId, lines }, mutationId: value.mutationId };
      }),
    );
  const prepare = ({
    runId,
  }: ApiInput<"/api/automations/youtube-chapters/review">) =>
    workflow(
      Effect.gen(function* () {
        if (!archive)
          throw new RequestError("Connect YouTube to review an archive.", 403);
        const source = yield* current(runId);
        const proposal = yield* external((signal) =>
          archive(source.request, signal),
        );
        const expiresAt = Date.now() + 300000;
        const review = {
          runId,
          proposal,
          expiresAt,
          mutationId: source.mutationId,
        };
        yield* current(runId, review);
        for (const [key, item] of reviews)
          if (item.expiresAt <= Date.now() || item.runId === runId)
            reviews.delete(key);
        if (reviews.size >= 16)
          throw new RequestError(
            "Too many open chapter reviews. Wait five minutes and try again.",
            429,
          );
        const reviewId = randomUUID();
        reviews.set(reviewId, review);
        return {
          reviewId,
          expiresAt,
          videoId: proposal.videoId,
          channelId: proposal.channelId,
          title: proposal.snippet.title,
          endedAt: proposal.endedAt,
          original: proposal.original,
          proposed: proposal.snippet.description,
        };
      }),
    );
  const publish = ({
    reviewId,
    confirmVideo,
  }: ApiInput<"/api/automations/youtube-chapters/publish">) =>
    workflow(
      Effect.gen(function* () {
        const review = reviews.get(reviewId);
        if (!archive || !review || review.proposal.videoId !== confirmVideo)
          throw stale();
        // Consume before any asynchronous work. Ambiguous writes are never replayed.
        reviews.delete(reviewId);
        const source = yield* current(review.runId, review);
        yield* external((signal) =>
          archive(source.request, signal, {
            reviewed: review.proposal,
            authorize: Effect.asVoid(current(review.runId, review)),
          }),
        );
        return { confirmed: true as const, videoId: confirmVideo };
      }),
    );
  return { prepare, publish };
}
