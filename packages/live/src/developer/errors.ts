import { RequestError } from "@stream3/workflows/errors";
import type { DeveloperError, DeveloperErrorCode } from "@stream3/contracts";

export class DeveloperRequestError extends RequestError {
  constructor(
    readonly code: DeveloperErrorCode,
    message: string,
    status: number,
  ) {
    super(message, status);
  }
}

/** Preserve owner classifications without parsing diagnostic messages */
export function developerError(error: unknown): DeveloperError {
  if (!(error instanceof RequestError))
    return {
      code: "internal_error",
      status: 500,
      message: "Developer request failed",
    };
  const code =
    error instanceof DeveloperRequestError
      ? error.code
      : statusCode(error.status);
  return { code, status: error.status, message: error.message };
}
function statusCode(status: number): DeveloperErrorCode {
  switch (status) {
    case 400:
    case 422:
      return "invalid_request";
    case 401:
      return "unauthenticated";
    case 403:
      return "permission_denied";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 413:
      return "payload_too_large";
    case 429:
      return "capacity_exceeded";
    case 503:
      return "unavailable";
    default:
      return "internal_error";
  }
}
