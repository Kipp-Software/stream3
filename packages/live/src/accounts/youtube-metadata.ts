import { OperationError } from "@stream3/workflows/errors";

/** A metadata write may have succeeded even when transport acknowledgement was lost. */
export class YoutubeMetadataError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function youtubeMetadataFailure(
  status: number | undefined,
  dispatched: boolean,
  error: unknown,
): undefined {
  if (status !== undefined && status >= 200 && status < 300) return undefined;
  if (dispatched && !(status !== undefined && status >= 400 && status < 500))
    throw new YoutubeMetadataError(
      "unknown",
      "YouTube did not confirm the metadata update. Check YouTube Studio before trying again.",
    );
  if (status === 412)
    throw new YoutubeMetadataError(
      "failure",
      "The YouTube video changed while saving. Reload its details before trying again.",
    );
  throw new YoutubeMetadataError(
    "failure",
    error instanceof Error
      ? error.message
      : "YouTube metadata could not be updated.",
  );
}
export type YoutubeMetadataDispatch =
  | { phase: "idle" }
  | { phase: "dispatched"; videoId: string }
  | { phase: "response"; videoId: string; status: number };
