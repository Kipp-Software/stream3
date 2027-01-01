import * as Effect from "effect/Effect";
import type { Workflow } from "@stream3/workflows";
import * as Schema from "effect/Schema";
import { createHash } from "node:crypto";
import {
  PublicationReceiptSchema,
  deploymentContent,
  type PublicationActivation,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

// A transport failure can follow a successful activation. Keep it retryable
// under the original operation ID and preserve explicit HTTP refusals.
const send = <A>(request: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: request,
    catch: (error) =>
      error instanceof RequestError
        ? error
        : new RequestError(
            error instanceof Error
              ? error.message
              : "Live publication transfer interrupted",
            503,
          ),
  }).pipe(
    Effect.timeoutOrElse({
      duration: "15 seconds",
      orElse: () =>
        Effect.fail(
          new RequestError(
            "Live publication request timed out. Check the receipt before retrying.",
            503,
          ),
        ),
    }),
  );

/** Unknown HTTP outcomes are reconciled by operation ID; activation is never
 * reconstructed from a newer draft or retried under a fresh identity. */
export function publicationClient(connection: { url: string; token: string }) {
  const headers = { Authorization: `Bearer ${connection.token}` };
  const json = async (response: Response) => {
    const data = await response.json();
    if (!response.ok)
      throw new RequestError(
        typeof data.error === "string" ? data.error : "Live publication failed",
        response.status,
      );
    return data;
  };
  const verifyReceipt = (request: PublicationActivation, result: unknown) => {
    const receipt = Schema.decodeUnknownSync(PublicationReceiptSchema)(result);
    const contentHash = createHash("sha256")
      .update(deploymentContent(request))
      .digest("hex");
    if (
      receipt.operationId !== request.operationId ||
      receipt.overlayId !== request.overlayId ||
      receipt.generation !== request.expectedGeneration + 1 ||
      receipt.contentHash !== contentHash
    )
      throw new RequestError(
        "Live receipt does not match the requested publication",
        409,
      );
    return receipt;
  };
  const receipt = (request: PublicationActivation) =>
    send(async (signal) => {
      const result = await json(
        await fetch(
          new URL(
            `/internal/publication/receipt?id=${encodeURIComponent(request.operationId)}`,
            connection.url,
          ),
          { headers, signal },
        ),
      );
      if (result === null) return null;
      return verifyReceipt(request, result);
    });
  return {
    receipt,
    release: (request: PublicationActivation) =>
      send(async (signal) => {
        const result = Schema.decodeUnknownSync(
          Schema.Struct({ receipt: Schema.NullOr(PublicationReceiptSchema) }),
        )(
          await json(
            await fetch(
              new URL("/internal/publication/release", connection.url),
              {
                method: "POST",
                headers: { ...headers, "Content-Type": "application/json" },
                body: JSON.stringify(request),
                signal,
              },
            ),
          ),
        );
        return {
          receipt:
            result.receipt === null
              ? null
              : verifyReceipt(request, result.receipt),
        };
      }),
    transfer: Effect.fn(function* (
      request: PublicationActivation,
      asset: (id: string) => Workflow<Uint8Array>,
    ) {
      const completed = yield* receipt(request);
      if (completed) return completed;
      for (const reference of request.publication?.assets ?? []) {
        const bytes = yield* asset(reference.id);
        if (
          bytes.byteLength !== reference.bytes ||
          createHash("sha256").update(bytes).digest("hex") !== reference.hash
        )
          return yield* Effect.fail(
            new RequestError(
              "Studio publication asset changed or is damaged",
              409,
            ),
          );
        yield* send(async (signal) =>
          json(
            await fetch(
              new URL(`/internal/assets/${reference.hash}`, connection.url),
              { method: "PUT", headers, body: Buffer.from(bytes), signal },
            ),
          ),
        );
      }
      yield* send(async (signal) =>
        json(
          await fetch(
            new URL("/internal/publication/activate", connection.url),
            {
              method: "POST",
              headers: { ...headers, "Content-Type": "application/json" },
              body: JSON.stringify(request),
              signal,
            },
          ),
        ),
      );
      // Read the authoritative receipt even if the activation response was transformed.
      const committed = yield* receipt(request);
      if (!committed)
        return yield* Effect.fail(
          new RequestError("Publication acknowledgement is unavailable", 503),
        );
      return committed;
    }),
  };
}
