import {
  isAutomationValue,
  AutomationRuntimeFieldsSchema,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import type {
  AutomationHttpRequest,
  AutomationValue,
} from "@stream3/contracts";
import { external } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { mockApplicationEndpoint } from "@stream3/providers/testing-transport";

const responseLimit = 1024 * 1024;
const own = (value: unknown, key: string): unknown =>
  value !== null && typeof value === "object" && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;

export function projectHttpResult(
  value: unknown,
  select: Record<string, string>,
) {
  const output: Record<string, AutomationValue> = Object.create(null);
  if (Object.keys(select).length > 32)
    throw new RequestError("Select at most 32 HTTP output fields");
  for (const [key, path] of Object.entries(select)) {
    if (!/^[a-z][a-z0-9_]{0,59}$/.test(key) || key === "status")
      throw new RequestError(
        "HTTP output names use lowercase identifiers; status is reserved",
      );
    if (!path || path.split(".").length > 16)
      throw new RequestError("Choose a JSON path with at most 16 segments");
    let selected = value;
    for (const segment of path.split(".")) selected = own(selected, segment);
    if (selected === undefined) output[key] = null;
    else if (isAutomationValue(selected)) output[key] = selected;
    else
      throw new RequestError(
        `HTTP output ${key} exceeds typed value limits (depth 4, 100 items, 64 keys, 512 nodes, 64 KiB)`,
      );
  }
  if (!Schema.is(AutomationRuntimeFieldsSchema)(output))
    throw new RequestError("Selected HTTP output exceeds 256 KiB");
  return output;
}

/** Fetch is the Promise boundary; the caller's Effect owns cancellation. Never retry writes. */
export function executeAutomationHttp(
  request: AutomationHttpRequest,
  fetcher: typeof fetch = fetch,
) {
  return external(async (signal) => {
    projectHttpResult(null, request.select);
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      throw new RequestError("Enter an absolute HTTP URL");
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new RequestError(
        "Use HTTP or HTTPS without credentials in the URL",
      );
    const scoped = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
    const response = await fetcher(mockApplicationEndpoint(url), {
      method: request.method,
      headers: request.headers,
      ...(request.method !== "GET" && request.body
        ? { body: request.body }
        : {}),
      signal: scoped,
      redirect: "error",
    });
    const reader = response.body?.getReader();
    if (!response.ok) {
      await reader?.cancel();
      throw new RequestError(`HTTP request returned status ${response.status}`);
    }
    if (Number(response.headers.get("content-length")) > responseLimit) {
      await reader?.cancel();
      throw new RequestError("HTTP response exceeds 1 MB");
    }
    if (!Object.keys(request.select).length) {
      await reader?.cancel();
      return { status: response.status };
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      if (reader)
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.length;
          if (size > responseLimit)
            throw new RequestError("HTTP response exceeds 1 MB");
          chunks.push(chunk.value);
        }
    } finally {
      await reader?.cancel();
    }
    let value: unknown;
    try {
      value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new RequestError("HTTP response is not valid JSON");
    }
    return {
      status: response.status,
      ...projectHttpResult(value, request.select),
    };
  });
}
