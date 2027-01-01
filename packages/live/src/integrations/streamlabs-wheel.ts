import { providerFetch as fetch } from "@stream3/providers/testing-transport";
import { OperationError } from "@stream3/workflows/errors";

export class StreamlabsWheelError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
    readonly authorizationRejected = false,
  ) {
    super(outcome, message);
  }
}

/** OAuth wheel.write credential only. A socket token does not authorize this API. */
export async function spinStreamlabsWheel(
  accessToken: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  if (
    !accessToken ||
    accessToken.length > 16384 ||
    /\s/.test(accessToken) ||
    Array.from(accessToken).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    throw new StreamlabsWheelError(
      "failure",
      "Authorize Streamlabs wheel access in Connections before spinning.",
    );
  if (signal.aborted)
    throw new StreamlabsWheelError(
      "failure",
      "Streamlabs wheel request was cancelled before dispatch.",
    );
  try {
    const response = await fetcher(
      "https://streamlabs.com/api/v2.0/wheel/spin",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    // The API documents HTTP 200 acknowledgement, without a winner/completion payload.
    // Discard the unneeded body without buffering any provider content.
    void response.body?.cancel().catch(() => {});
    if (response.status === 200) return { acknowledged: true as const };
    const rejected = [400, 401, 403, 404, 422, 429].includes(response.status);
    throw new StreamlabsWheelError(
      rejected ? "failure" : "unknown",
      response.status === 401 || response.status === 403
        ? "Streamlabs rejected wheel access. Reconnect with wheel.write permission."
        : response.status === 429
          ? "Streamlabs rate limit reached. The wheel request was not retried."
          : rejected
            ? "Streamlabs rejected the wheel request. Check the account's wheel settings."
            : "Streamlabs did not confirm the wheel request. Check the wheel before trying again.",
      response.status === 401 || response.status === 403,
    );
  } catch (error) {
    if (error instanceof StreamlabsWheelError) throw error;
    throw new StreamlabsWheelError(
      "unknown",
      "Streamlabs did not confirm the wheel request. Check the wheel before trying again.",
    );
  }
}
