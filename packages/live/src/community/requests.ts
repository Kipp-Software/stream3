import { setTimeout as pause } from "node:timers/promises";
import * as Schema from "effect/Schema";
import { OperationError } from "@stream3/workflows/errors";
import {
  CommunityRequestOutputSchema,
  acceptsCommunityStatus,
  isTelegramEndpoint,
  prepareCommunityRequestInput,
  supportedCredentialHeader,
} from "@stream3/contracts";
import { lookup } from "node:dns/promises";
import { mockApplicationEndpoint } from "@stream3/providers/testing-transport";
import { request as localRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupAddress } from "node:dns";
import type {
  CommunityRequest,
  CommunityRequestInput,
  CommunityRequestOutput,
} from "@stream3/contracts";
import { isPublicPluginAddress } from "../plugins/poll.ts";
import { projectHttpResult } from "../automation/http.ts";

// Only Discord's explicit webhook rejection supplies safe timing for a second attempt.
function webhookDelay(header: string | undefined, body: Buffer) {
  let seconds: unknown;
  if (header !== undefined)
    seconds = /^\d+(?:\.\d+)?$/u.test(header) ? Number(header) : undefined;
  else {
    try {
      const data: unknown = JSON.parse(body.toString("utf8"));
      if (data && typeof data === "object" && "retry_after" in data)
        seconds = data.retry_after;
    } catch {
      return;
    }
  }
  if (typeof seconds === "number" && seconds >= 0 && seconds <= 2)
    return Math.max(1, Math.ceil(seconds * 1000));
}

export function projectCommunityRequest(
  value: unknown,
  selections: CommunityRequest["select"],
): CommunityRequestOutput["fields"] {
  const projected: Record<string, unknown> = Object.create(null);
  for (const [key, selection] of Object.entries(selections)) {
    if (typeof selection === "string") {
      projected[key] = projectHttpResult(value, { [key]: selection })[key];
      continue;
    }
    let selected: unknown = value;
    for (const segment of selection.path === "$"
      ? []
      : selection.path.split("."))
      selected =
        selected !== null &&
        typeof selected === "object" &&
        Object.hasOwn(selected, segment)
          ? (selected as Record<string, unknown>)[segment]
          : undefined;
    if (!Array.isArray(selected))
      throw new Error(`HTTP output ${key} must select an array`);
    projected[key] = selected
      .slice(0, selection.limit)
      .map((item) => projectHttpResult(item, selection.fields));
  }
  // Apply the existing whole-response depth/node/byte checks after item projection.
  return projectHttpResult(
    projected,
    Object.fromEntries(Object.keys(projected).map((key) => [key, key])),
  );
}

export function prepareCommunityRequest(
  rule: CommunityRequest,
  input: CommunityRequestInput,
  secret?: string,
) {
  if (rule.secret && (!secret || /[\r\n]/.test(secret)))
    throw new Error("Configure request secret first");
  const telegram = rule.secret?.scheme === "telegram-bot";
  if (telegram) {
    if (
      !isTelegramEndpoint(rule) ||
      !secret ||
      !/^\d{1,20}:[A-Za-z0-9_-]{16,200}$/.test(secret) ||
      Object.hasOwn(input.parameters, "token")
    )
      throw new Error("Invalid Telegram endpoint or credential");
  } else if (rule.secret?.location === "path") {
    if (
      rule.secret.scheme !== "raw" ||
      !secret ||
      !/^[a-zA-Z0-9._~-]{1,2000}$/.test(secret) ||
      secret === "." ||
      secret === ".." ||
      Object.hasOwn(input.parameters, rule.secret.name)
    )
      throw new Error("Invalid path credential");
  }
  const { address, query, body } = prepareCommunityRequestInput(rule, input);
  const url = new URL(
    rule.secret?.location === "path"
      ? address.replace("{" + rule.secret.name + "}", () => secret!)
      : address,
  );
  if (
    rule.secret?.location === "path" &&
    !url.pathname.split("/").includes(telegram ? "bot" + secret : secret!)
  )
    throw new Error("Invalid credential path");
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "stream3",
  };
  for (const [name, value] of query) url.searchParams.set(name, value);
  if (rule.secret) {
    if (!secret || /[\r\n]/.test(secret))
      throw new Error("Configure request secret first");
    const value = rule.secret.scheme === "bearer" ? `Bearer ${secret}` : secret;
    if (rule.secret.location === "query")
      url.searchParams.set(rule.secret.name, value);
    else if (rule.secret.location === "header") {
      if (!supportedCredentialHeader(rule.secret.name))
        throw new Error("Unsupported credential header");
      headers[rule.secret.name] = value;
    }
  }
  if (body !== undefined)
    headers["Content-Type"] =
      rule.bodyEncoding === "text"
        ? "text/plain; charset=utf-8"
        : "application/json";
  return { url, headers, body, method: rule.method };
}

/** One host owner; bounds native DNS and requests separately, including cancelled lookups. */
export function communityRequestTransport(
  options: {
    resolve?: (host: string) => Promise<LookupAddress[]>;
    request?: typeof httpsRequest;
  } = {},
) {
  let pendingDns = 0;
  const pauses = new Map<string, number>();
  const resolve =
    options.resolve ?? ((host: string) => lookup(host, { all: true }));
  const request = options.request ?? httpsRequest;
  return async (
    rule: CommunityRequest,
    input: CommunityRequestInput,
    secret: string | undefined,
    signal: AbortSignal,
    audio?: (bytes: Buffer) => void,
  ): Promise<CommunityRequestOutput> => {
    let dispatched = false;
    try {
      const prepared = prepareCommunityRequest(rule, input, secret);
      if (audio) {
        if (rule.method !== "GET" || rule.secret || secret)
          throw new Error("Use a public audio GET request");
        prepared.headers.Accept = "audio/*, application/octet-stream";
      }
      if (prepared.url.protocol !== "https:")
        throw new Error("Requests require public HTTPS addresses");
      // An explicit rejection delays future snapshot reads for this authority.
      // Never retry writes or retain URLs, parameters or tokens in this budget.
      const budget = rule.snapshot
        ? JSON.stringify([
            prepared.url.origin,
            rule.secret ? [input.appId, rule.secret.settingKey] : null,
          ])
        : null;
      const checkBudget = () => {
        if (budget && (pauses.get(budget) ?? 0) > Date.now())
          throw Error("Snapshot rate limit");
      };
      checkBudget();
      const wire = mockApplicationEndpoint(prepared.url);
      const simulated = wire.protocol === "http:";
      const scoped = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
      scoped.throwIfAborted();
      if (pendingDns >= 32) throw new Error("Request DNS capacity reached");
      pendingDns++;
      const pending = Promise.resolve()
        .then(() =>
          simulated
            ? [{ address: wire.hostname, family: 4 }]
            : resolve(prepared.url.hostname),
        )
        .finally(() => {
          pendingDns--;
        });
      const addresses = await new Promise<LookupAddress[]>(
        (resolve, reject) => {
          const abort = () => {
            scoped.removeEventListener("abort", abort);
            reject(new Error("Request cancelled"));
          };
          scoped.addEventListener("abort", abort, { once: true });
          void pending
            .then(resolve, reject)
            .finally(() => scoped.removeEventListener("abort", abort));
          if (scoped.aborted) abort();
        },
      );
      scoped.throwIfAborted();
      if (
        !addresses.length ||
        (!simulated &&
          addresses.some((item) => !isPublicPluginAddress(item.address)))
      )
        throw new Error("Requests require public HTTPS addresses");
      const webhook =
        rule.secret?.location === "path" &&
        prepared.url.origin === "https://discord.com" &&
        (prepared.method === "POST"
          ? /^\/api\/v10\/webhooks\/\d+\/[^/]+$/u.test(prepared.url.pathname)
          : prepared.method === "PATCH" &&
            /^\/api\/v10\/webhooks\/\d+\/[^/]+\/messages\/\d+$/u.test(
              prepared.url.pathname,
            ));
      const attempt = () =>
        new Promise<{
          delay?: string;
          status: number;
          bytes: Buffer;
          metadata: Record<string, string | null>;
        }>((resolve, reject) => {
          const req = (simulated ? localRequest : request)(
            wire,
            {
              method: prepared.method,
              headers: prepared.headers,
              signal: scoped,
              family: addresses[0].family,
              lookup: (_host, _options, callback) =>
                callback(null, addresses[0].address, addresses[0].family),
            },
            (response) => {
              const status = response.statusCode ?? 0;
              if (budget && status === 429) {
                const now = Date.now();
                const header = response.headers?.["retry-after"] ?? "";
                const until = /^\d+(?:\.\d+)?$/.test(header)
                  ? now + Math.ceil(Number(header) * 1000)
                  : Date.parse(header);
                for (const [key, expires] of pauses)
                  if (expires <= now) pauses.delete(key);
                if (!pauses.has(budget) && pauses.size >= 256)
                  pauses.delete(pauses.keys().next().value!);
                pauses.set(
                  budget,
                  Math.max(
                    pauses.get(budget) ?? 0,
                    now + 1000,
                    Math.min(until || 0, now + 86400000),
                  ),
                );
              }
              const limited = webhook && status === 429;
              if (limited) dispatched = false;
              if (
                !limited &&
                !acceptsCommunityStatus(rule, status, !!secret || !!audio)
              ) {
                response.destroy();
                reject(new Error(`Request returned HTTP ${status}`));
                return;
              }
              const chunks: Buffer[] = [];
              const metadata: Record<string, string | null> =
                Object.create(null);
              for (const [alias, header] of Object.entries(
                rule.responseHeaders ?? {},
              )) {
                const value = response.headers?.[header];
                metadata[alias] = typeof value === "string" ? value : null;
              }
              let size = 0;
              response.on("data", (chunk: Buffer) => {
                size += chunk.length;
                if (size > (limited ? 4096 : audio ? 10 : 1) * 1024 * 1024)
                  response.destroy(
                    new Error(
                      audio ? "Sound exceeds 10 MiB" : "Response exceeds 1 MiB",
                    ),
                  );
                else chunks.push(chunk);
              });
              response.on("error", reject);
              response.on("end", () =>
                resolve({
                  status,
                  bytes: Buffer.concat(chunks),
                  delay: limited
                    ? response.headers?.["retry-after"]
                    : undefined,
                  metadata,
                }),
              );
            },
          );
          req.on("error", reject);
          // From here a write may reach the provider even if no reply arrives.
          dispatched = true;
          req.end(prepared.body);
        });
      checkBudget();
      let response = await attempt();
      if (webhook && response.status === 429) {
        const delay = webhookDelay(response.delay, response.bytes);
        if (delay === undefined) throw Error("Discord webhook rate limit");
        await pause(delay, undefined, { signal: scoped });
        scoped.throwIfAborted();
        response = await attempt();
        if (response.status === 429) throw Error("Discord webhook rate limit");
      }
      scoped.throwIfAborted();
      if (audio) {
        audio(response.bytes);
        return { status: response.status, fields: {} };
      }
      return projectCommunityResponse(rule, response, secret);
    } catch (error) {
      throw new OperationError(
        dispatched && rule.method !== "GET" && rule.method !== "HEAD"
          ? "unknown"
          : "failure",
        error instanceof Error &&
          (!secret ||
            (!error.message.includes(secret) &&
              !error.message.includes(encodeURIComponent(secret))))
          ? error.message
          : "Community request failed",
      );
    }
  };
}

// Reuse the exact capture rules for synthetic provider replies in isolated Live.
export function projectCommunityResponse(
  rule: CommunityRequest,
  response: {
    status: number;
    bytes: Buffer;
    metadata: Record<string, string | null>;
  },
  secret?: string,
) {
  const responseText = response.bytes.toString("utf8");
  // Check before projection: a provider echo must never enter guest state or run history.
  const needles = secret
    ? [
        secret,
        encodeURIComponent(secret),
        new URLSearchParams({ v: secret }).toString().slice(2),
      ]
    : [];
  const echoes = (text: string) =>
    needles.some((needle) => text.includes(needle));
  if (
    echoes(responseText) ||
    Object.values(response.metadata).some((v) => v && echoes(v))
  )
    throw new Error("Credential echo rejected");
  let decoded: unknown = null;
  if (responseText) {
    try {
      decoded = JSON.parse(responseText);
    } catch {
      // A parameter-free health check can return plain text. No body is
      // exposed for status-only probes. Selected JSON still requires JSON.
      if (
        Object.keys(rule.select).length ||
        (!rule.responseText && rule.setup?.kind !== "test")
      )
        throw new Error("Expected a JSON response");
    }
  }
  // JSON escapes are decoded before the second check. Inspect the entire response,
  // including unselected keys, so a server cannot smuggle a credential through projection.
  if (secret) {
    const pending: unknown[] = [decoded];
    while (pending.length) {
      const value = pending.pop();
      if (
        typeof value === "string" &&
        needles.some((needle) => value.includes(needle))
      )
        throw new Error("Credential echo rejected");
      if (value && typeof value === "object")
        for (const [key, item] of Object.entries(value)) {
          if (needles.some((needle) => key.includes(needle)))
            throw new Error("Credential echo rejected");
          pending.push(item);
        }
    }
  }
  const fields = {
    ...projectCommunityRequest(decoded, rule.select),
    ...response.metadata,
  };
  if (rule.responseText) fields[rule.responseText] = responseText;
  return Schema.decodeUnknownSync(CommunityRequestOutputSchema)({
    status: response.status,
    fields,
  });
}
