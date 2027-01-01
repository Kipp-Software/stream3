import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Dialog, DialogActions, dialogLayout } from "../ui/Dialog";
import { Field, Input, Textarea } from "../ui/Field";
import { OperationError } from "../ui/OperationError";
import { Text } from "../ui/Text";

type Review = ApiOutput<"/api/automations/youtube-chapters/review">;
type State =
  | { type: "closed" }
  | { type: "loading" }
  | { type: "ready" | "publishing"; review: Review; confirmation: string }
  | { type: "error"; message: string }
  | { type: "published"; videoId: string };
export function YoutubeChapterReview({
  client,
  runId,
}: {
  client: Stream3Client;
  runId: string;
}) {
  const [state, setState] = useState<State>({ type: "closed" });
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [client, runId]);
  async function load() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setState({ type: "loading" });
    try {
      const review = await client.request(
        "/api/automations/youtube-chapters/review",
        { runId },
        { signal: controller.signal },
      );
      if (!controller.signal.aborted)
        setState({ type: "ready", review, confirmation: "" });
    } catch (cause) {
      if (!controller.signal.aborted)
        setState({
          type: "error",
          message:
            cause instanceof Error
              ? cause.message
              : "Could not read this archive.",
        });
    } finally {
      pending.current = null;
    }
  }
  async function publish() {
    if (
      state.type !== "ready" ||
      state.confirmation !== state.review.videoId ||
      pending.current
    )
      return;
    const controller = new AbortController();
    pending.current = controller;
    setState({ ...state, type: "publishing" });
    try {
      const result = await client.request(
        "/api/automations/youtube-chapters/publish",
        { reviewId: state.review.reviewId, confirmVideo: state.confirmation },
        { signal: controller.signal },
      );
      if (!result.confirmed || result.videoId !== state.confirmation)
        throw Error("YouTube returned a different video.");
      if (!controller.signal.aborted)
        setState({ type: "published", videoId: result.videoId });
    } catch (cause) {
      if (!controller.signal.aborted)
        setState({
          type: "error",
          message:
            (cause instanceof Error
              ? cause.message
              : "No confirmation received.") +
            " Check the current description in YouTube Studio before reviewing again.",
        });
    } finally {
      pending.current = null;
    }
  }
  if (state.type === "published")
    return (
      <Text size="small" as="output">
        YouTube confirmed chapters for {state.videoId}.
      </Text>
    );
  const busy = state.type === "publishing";
  return (
    <>
      <Button
        size="small"
        loading={state.type === "loading"}
        disabled={busy}
        onClick={() => void load()}
      >
        Review YouTube description
      </Button>
      {state.type === "error" && <OperationError message={state.message} />}
      {(state.type === "ready" || state.type === "publishing") && (
        <Dialog
          title="Review YouTube chapters"
          busy={busy}
          onClose={() => setState({ type: "closed" })}
          xstyle={[dialogLayout.column, dialogLayout.wide]}
        >
          <div {...stylex.props(dialogLayout.scroll)}>
            <Text size="small">{state.review.title}</Text>
            <Text size="small" tone="muted">
              Channel {state.review.channelId} · Video {state.review.videoId} ·
              Ended {state.review.endedAt}
            </Text>
            <Field label="Current description" size="reading">
              <Textarea rows={4} readOnly value={state.review.original} />
            </Field>
            <Field label="Proposed description" size="reading">
              <Textarea rows={7} readOnly value={state.review.proposed} />
            </Field>
            <Text size="small">
              Publishing updates this archived video on YouTube. Verify every
              timestamp and the text above. This review expires in five minutes.
            </Text>
            <Field
              label={"Type " + state.review.videoId + " to confirm"}
              size="reading"
            >
              <Input
                value={state.confirmation}
                maxLength={11}
                autoComplete="off"
                disabled={busy}
                onChange={(e) =>
                  setState({ ...state, confirmation: e.target.value })
                }
              />
            </Field>
          </div>
          <DialogActions>
            <Button
              size="small"
              disabled={busy}
              onClick={() => setState({ type: "closed" })}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="small"
              disabled={busy || state.confirmation !== state.review.videoId}
              loading={busy}
              onClick={() => void publish()}
            >
              Publish chapters
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
