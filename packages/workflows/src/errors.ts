export class RequestError extends Error {
  readonly _tag = "RequestError";
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** Provider owners classify acknowledgement uncertainty once, at their boundary. */
export class OperationError extends RequestError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(message);
  }
}
