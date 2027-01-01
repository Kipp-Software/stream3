import { RequestError } from "@stream3/workflows/errors";

/** Retain the same captured chat origin until this optional consumer can recover. */
export class TwitchPyramidAdmissionError extends RequestError {
  constructor(
    readonly reason: "capacity" | "range" | "superseded",
    message: string,
  ) {
    super(message, 409);
  }
}
