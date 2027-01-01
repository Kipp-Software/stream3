import * as Schema from "effect/Schema";
import { EngineRequestError } from "./client.ts";
import {
  ObsCustomRequestSchema,
  AutomationRuntimeFieldsSchema,
  obsCustomRequestBytes,
  obsJsonPointer,
  obsSelectedValue,
  type ObsCustomRequest,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import {
  ObsAutomationError,
  obsRejectionDetails,
} from "./automation-command.ts";
import type { ObsClient } from "./client.ts";
import { credentialMessage } from "../credential-error.ts";

const acknowledgement = (): AutomationRuntimeFields => ({
  acknowledged: true,
  details_available: false,
  data: null,
});
function containsSecret(value: unknown, secrets: readonly string[]): boolean {
  if (typeof value === "string")
    return secrets.some((secret) => value.includes(secret));
  if (value && typeof value === "object")
    return Object.entries(value).some(
      ([key, entry]) =>
        secrets.some((secret) => key.includes(secret)) ||
        containsSecret(entry, secrets),
    );
  return false;
}
/** One retained budget covers vault preparation and the existing engine transport. */
export class ObsCustomRequests {
  private pending = 0;
  constructor(
    private client: Pick<ObsClient, "callRaw">,
    private readSecret: (name: string) => Promise<string | null>,
  ) {}
  async execute(
    input: ObsCustomRequest,
    check: () => void,
    cancellation?: AbortSignal,
  ): Promise<AutomationRuntimeFields> {
    if (this.pending >= 16)
      throw new ObsAutomationError(
        "failure",
        "Too many custom production requests are pending. Wait before trying again.",
      );
    const request = Schema.decodeUnknownSync(ObsCustomRequestSchema)(
      structuredClone(input),
    );
    this.pending++;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      ...(cancellation ? [cancellation] : []),
    ]);
    let attempted = false,
      acknowledged = false,
      rejected = false;
    const work = (async () => {
      signal.throwIfAborted();
      check();
      const data = structuredClone(request.data);
      const values = new Map<string, string>();
      for (const [pointer, name] of Object.entries(request.secrets)) {
        const parts = obsJsonPointer(pointer)!;
        const parent = obsSelectedValue(data, parts.slice(0, -1));
        const key = parts.at(-1)!;
        if (
          !parent ||
          typeof parent !== "object" ||
          !Object.hasOwn(parent, key) ||
          (Array.isArray(parent) && !/^(0|[1-9]\d*)$/.test(key))
        )
          throw new ObsAutomationError(
            "failure",
            "A secret binding targets a missing parameter. Add an empty value at that JSON path.",
          );
        let value = values.get(name);
        if (value === undefined) {
          try {
            value = (await this.readSecret(name)) ?? undefined;
          } catch (error) {
            throw new ObsAutomationError(
              "failure",
              credentialMessage(
                error,
                "The system credential store could not read a production request secret.",
                "Unlock it and try again.",
              ),
            );
          }
          signal.throwIfAborted();
          check();
          if (!value || value.length > 1024)
            throw new ObsAutomationError(
              "failure",
              `Store the named production request secret ${name} on this host before running it.`,
            );
          values.set(name, value);
        }
        Object.defineProperty(parent, key, {
          value,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      }
      if (
        !Schema.is(AutomationRuntimeFieldsSchema)(data) ||
        new TextEncoder().encode(JSON.stringify(data)).byteLength >
          obsCustomRequestBytes
      )
        throw new ObsAutomationError(
          "failure",
          "The resolved production request exceeds its typed input limits.",
        );
      signal.throwIfAborted();
      check();
      let response: unknown;
      try {
        response = await this.client.callRaw(request.requestType, data, () => {
          signal.throwIfAborted();
          check();
          attempted = true;
        });
        acknowledged = true;
      } catch (error) {
        rejected =
          error instanceof EngineRequestError &&
          error.code >= 200 &&
          error.code < 1000;
        throw error;
      }
      try {
        const selected = Object.fromEntries(
          Object.entries(request.select).map(([name, pointer]) => [
            name,
            obsSelectedValue(response, obsJsonPointer(pointer)!) ?? null,
          ]),
        );
        const projected = Schema.decodeUnknownSync(
          AutomationRuntimeFieldsSchema,
        )({ acknowledged: true, details_available: true, data: selected });
        if (
          new TextEncoder().encode(JSON.stringify(selected)).byteLength >
            obsCustomRequestBytes ||
          containsSecret(selected, [...values.values()])
        )
          return acknowledgement();
        return projected;
      } catch {
        return acknowledgement();
      }
    })();
    void work.then(
      () => {
        this.pending--;
      },
      () => {
        this.pending--;
      },
    );
    const timer = setTimeout(
      () =>
        controller.abort(
          new Error("Custom production request deadline elapsed"),
        ),
      8000,
    );
    let abort!: () => void;
    const interrupted = new Promise<never>((_resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
    try {
      return await Promise.race([work, interrupted]);
    } catch (error) {
      if (acknowledged) return acknowledgement();
      if (!attempted && error instanceof ObsAutomationError) throw error;
      throw new ObsAutomationError(
        attempted && !rejected ? "unknown" : "failure",
        attempted && !rejected
          ? "The production engine did not confirm the custom request. Check the production engine before trying again."
          : error instanceof EngineRequestError && rejected
            ? `Custom production request rejected. ${obsRejectionDetails(error)}`
            : "Custom production request could not complete. Check the connection, parameters and named secrets.",
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
}
