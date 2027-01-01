import { RequestError } from "@stream3/workflows/errors";

/** Provider boundary: finite response/timeout, no redirect credential forwarding or response-body errors. */
export async function oauthJson(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetcher(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  }).catch(() => {
    throw new RequestError(
      "The provider request could not be confirmed. Check the provider's webhook settings before connecting again.",
      502,
    );
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new RequestError(
      `The provider rejected setup (HTTP ${response.status}). Check the app registration and granted permissions.`,
      502,
    );
  }
  const reader = response.body?.getReader();
  if (!reader)
    throw new RequestError(
      "The provider returned an empty setup response.",
      502,
    );
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 131072)
        throw new RequestError(
          "The provider setup response exceeded 128 KiB.",
          502,
        );
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch (cause) {
    if (cause instanceof RequestError) throw cause;
    throw new RequestError(
      "The provider setup response could not be verified. Inspect its webhook settings before retrying.",
      502,
    );
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function oauthDecode<A>(
  provider: string,
  decoder: (value: unknown) => A,
  value: unknown,
): A {
  try {
    return decoder(value);
  } catch {
    throw new RequestError(
      `${provider} returned an invalid setup response. Inspect its webhook settings before retrying.`,
      502,
    );
  }
}
