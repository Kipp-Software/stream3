import { RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import type { ObsClient } from "./client.ts";

const Frame = Schema.is(
  Schema.Struct({
    imageData: Schema.String.check(
      Schema.isMaxLength(512 * 1024),
      Schema.isPattern(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/),
    ),
  }),
);

/** A single sample per engine session, shared by visible Studio windows. The
 * native producer owns its 12 fps cadence and never runs without a request.
 * Keep each frame for less than one interval, including capture time, so that
 * independent readers cannot build a backlog or block the next display tick. */
export class ProgramPreview {
  private pending?: Promise<string>;
  private readers = 0;
  constructor(private readonly client: Pick<ObsClient, "callRaw">) {}
  private async capture() {
    const frame = await this.client
      .callRaw("GetProgramFrame", {}, () => {})
      .catch(() => {
        throw new RequestError(
          "Program preview unavailable. Retry in a moment.",
          503,
        );
      });
    if (!Frame(frame))
      throw new RequestError(
        "The production engine returned an invalid program preview.",
        503,
      );
    return frame.imageData;
  }
  async read() {
    if (this.readers >= 8)
      throw new RequestError("Program preview busy. Retry in a moment.", 429);
    this.readers++;
    try {
      if (!this.pending) {
        const expires = performance.now() + 75;
        this.pending = this.capture().then(
          (image) => {
            const delay = expires - performance.now();
            if (delay > 0)
              setTimeout(() => {
                this.pending = undefined;
              }, delay).unref();
            else this.pending = undefined;
            return image;
          },
          (error) => {
            this.pending = undefined;
            throw error;
          },
        );
      }
      return await this.pending;
    } finally {
      this.readers--;
    }
  }
}
