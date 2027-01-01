import {
  isAutomationJson,
  type AutomationValue,
  AutomationRuntimeFieldsSchema,
  isAutomationValue,
} from "../automation/automation-value";
import * as Schema from "effect/Schema";
import {
  CommunitySettingKeySchema,
  type CommunitySetting,
  type CommunitySettingValues,
} from "./settings";
const key = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_-]{0,59}$/u));
const wireKey = Schema.String.check(
  Schema.isPattern(/^[A-Za-z][a-zA-Z0-9_-]{0,59}$/u),
  Schema.makeFilter(
    (value) =>
      !["constructor", "prototype"].includes(value) ||
      "Reserved parameter name",
  ),
);
const outputKey = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/u),
  Schema.makeFilter(
    (value) =>
      !["status", "constructor", "prototype"].includes(value) ||
      "Reserved result key",
  ),
);
const setup = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("test") }),
  Schema.Struct({
    kind: Schema.Literal("choices"),
    items: outputKey,
    label: outputKey,
    fields: Schema.Record(CommunitySettingKeySchema, outputKey).check(
      Schema.makeFilter(
        (value) =>
          (Object.keys(value).length >= 1 && Object.keys(value).length <= 8) ||
          "Choose 1–8 destination fields",
      ),
    ),
  }),
]);
const responseHeader = Schema.Literals([
  "content-type",
  "content-length",
  "content-language",
  "last-modified",
  "etag",
  "cache-control",
  "date",
  "expires",
  "retry-after",
  "x-ratelimit-limit",
  "x-ratelimit-remaining",
  "x-ratelimit-reset",
]);
const outputPath = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
  Schema.makeFilter(
    (value) =>
      value.split(".").length <= 16 || "Use at most 16 JSON path segments",
  ),
);
const selectedFields = Schema.Record(outputKey, outputPath).check(
  Schema.makeFilter(
    (value) =>
      Object.keys(value).length <= 12 || "Select at most 12 item fields",
  ),
);
export const communityRequestItemLimit = 100;
export const CommunityRequestSelectionSchema = Schema.Union([
  outputPath,
  Schema.Struct({
    path: outputPath,
    limit: Schema.Int.check(
      Schema.isBetween({ minimum: 1, maximum: communityRequestItemLimit }),
    ),
    fields: selectedFields,
  }),
]);
export function supportedCredentialHeader(name: string) {
  return !/^(host|cookie|connection|content-length|content-type|transfer-encoding|proxy-authorization)$/i.test(
    name,
  );
}

export function isTelegramEndpoint(rule: {
  url: string;
  method: string;
  originSetting?: string;
  query?: readonly string[];
  secret?: { name: string; location: string };
}) {
  return (
    !rule.originSetting &&
    !rule.query?.length &&
    rule.secret?.location === "path" &&
    rule.secret.name === "token" &&
    ((rule.method === "GET" &&
      rule.url === "https://api.telegram.org/bot{token}/getMe") ||
      (rule.method === "POST" &&
        rule.url === "https://api.telegram.org/bot{token}/sendMessage"))
  );
}
export const CommunityRequestSchema = Schema.Struct({
  id: key,
  url: Schema.String.check(
    Schema.isMaxLength(2000),
    Schema.makeFilter((value) => {
      try {
        const fixed = value.replace(/\{[a-z][a-z0-9_-]{0,59}\}/g, "parameter");
        const url = new URL(fixed);
        return (
          (/^https:\/\/[^\s/?#{}\\]+(?:\/[^\s?#\\]*)?$/i.test(value) &&
            !/[{}]/.test(fixed) &&
            url.protocol === "https:" &&
            !url.username &&
            !url.password &&
            !url.port &&
            !url.hash &&
            !url.search) ||
          "Use a fixed public HTTPS origin and path; parameters may occur only in the path"
        );
      } catch {
        return "Invalid request URL";
      }
    }),
  ),
  method: Schema.Literals(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]),
  originSetting: Schema.optional(CommunitySettingKeySchema),
  query: Schema.optional(Schema.Array(wireKey).check(Schema.isMaxLength(20))),
  responseHeaders: Schema.optional(Schema.Record(outputKey, responseHeader)),
  responseText: Schema.optional(outputKey),
  returnHttpErrors: Schema.optional(Schema.Boolean),
  snapshot: Schema.optional(Schema.Boolean),
  bodyEncoding: Schema.optional(Schema.Literals(["json", "text"])),
  setup: Schema.optional(setup),
  select: Schema.Record(outputKey, CommunityRequestSelectionSchema).check(
    Schema.makeFilter(
      (value) => Object.keys(value).length <= 20 || "Select at most 20 fields",
    ),
  ),
  secret: Schema.optional(
    Schema.Struct({
      settingKey: CommunitySettingKeySchema,
      location: Schema.Literals(["header", "query", "path"]),
      name: Schema.String.check(
        Schema.isPattern(/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/u),
      ),
      scheme: Schema.Literals(["raw", "bearer", "telegram-bot"]),
    }),
  ),
}).check(
  Schema.makeFilter(
    ({
      query,
      originSetting,
      secret,
      url,
      method,
      responseHeaders,
      responseText,
      returnHttpErrors,
      snapshot,
      bodyEncoding,
      select,
      setup,
    }) => {
      if (snapshot && (method !== "GET" || setup || returnHttpErrors))
        return "Shared snapshots require a GET without setup or error-body access";
      if (bodyEncoding && (method === "GET" || method === "HEAD"))
        return "Only write methods can declare a request body encoding";
      if (
        returnHttpErrors &&
        (secret ||
          setup ||
          Object.keys(select).length ||
          (!responseText && method !== "HEAD"))
      )
        return "Error responses require a public text or HEAD request without setup or credentials";
      const outputs = [
        ...Object.keys(select),
        ...Object.keys(responseHeaders ?? {}),
        ...(responseText ? [responseText] : []),
      ];
      if (new Set(outputs).size !== outputs.length || outputs.length > 20)
        return "Use up to 20 distinct output names across JSON, text and headers";
      if (method === "HEAD" && (responseText || Object.keys(select).length))
        return "HEAD can only select response headers";
      const parameters = [...url.matchAll(/\{([a-z][a-z0-9_-]*)\}/g)].map(
        (match) => match[1],
      );
      if (secret?.scheme === "telegram-bot") {
        if (!isTelegramEndpoint({ url, method, originSetting, query, secret }))
          return "Use the fixed Telegram getMe or sendMessage endpoint without an origin override or query";
      } else if (
        secret?.location === "path" &&
        (secret.scheme !== "raw" ||
          parameters.filter((name) => name === secret.name).length !== 1 ||
          !url.split("/").includes("{" + secret.name + "}") ||
          query?.includes(secret.name))
      )
        return "A path credential must be a single, dedicated path segment using the raw scheme";
      if (setup) {
        if (
          !["GET", "HEAD"].includes(method) ||
          query?.length ||
          parameters.some(
            (p) => !(secret?.location === "path" && secret.name === p),
          )
        )
          return "Setup requires a GET or HEAD request without user parameters";
        if (setup.kind === "choices") {
          const items = select[setup.items];
          if (
            !items ||
            typeof items === "string" ||
            ![setup.label, ...Object.values(setup.fields)].every((field) =>
              Object.hasOwn(items.fields, field),
            )
          )
            return "Setup choices must use selected fields from one declared array";
        }
      }
      if (query && new Set(query).size !== query.length)
        return "Request query names must be unique";
      if (
        secret?.location === "header" &&
        !supportedCredentialHeader(secret.name)
      )
        return "Unsupported credential header";
      if (secret?.location === "query" && query?.includes(secret.name))
        return "Do not declare a credential as a user-supplied query parameter";
      return true;
    },
  ),
);
export const CommunityRequestsSchema = Schema.Array(
  CommunityRequestSchema,
).check(
  Schema.isMaxLength(32),
  Schema.makeFilter(
    (value) =>
      new Set(value.map((x) => x.id)).size === value.length ||
      "Request IDs must be unique",
  ),
);
export type CommunityRequest = typeof CommunityRequestSchema.Type;
/** Only a reviewed, public request can return an HTTP error as an ordinary result. */
export function acceptsCommunityStatus(
  rule: CommunityRequest,
  status: number,
  credentialedOrAudio = false,
) {
  return (
    Number.isInteger(status) &&
    ((status >= 200 && status < 300) ||
      (rule.returnHttpErrors === true &&
        !credentialedOrAudio &&
        !rule.secret &&
        !rule.setup &&
        status >= 400 &&
        status < 600))
  );
}
export function requestBindingError(
  requests: readonly CommunityRequest[],
  fields: readonly CommunitySetting[],
) {
  const origins = new Set(requests.map((r) => r.originSetting).filter(Boolean));
  for (const rule of requests) {
    if (
      rule.secret &&
      !fields.some(
        (f) => f.type === "secret" && f.key === rule.secret?.settingKey,
      )
    )
      return "Requests must reference an app-local secret setting";
    if (
      rule.secret?.scheme === "telegram-bot" &&
      requests.some(
        (r) =>
          r.secret?.settingKey === rule.secret?.settingKey &&
          r.secret?.scheme !== "telegram-bot",
      )
    )
      return "A Telegram bot token cannot be shared with another provider";
    if (rule.originSetting) {
      if (
        !fields.some(
          (f) =>
            f.type === "text" &&
            f.key === rule.originSetting &&
            !f.layout &&
            f.required &&
            f.default === undefined &&
            !("visibleWhen" in f && f.visibleWhen),
        )
      )
        return "A request origin must be a required, always visible text field without a default";
      if (
        rule.secret &&
        requests.some(
          (r) =>
            r.secret?.settingKey === rule.secret?.settingKey &&
            r.originSetting !== rule.originSetting,
        )
      )
        return "A configurable origin needs its own credential";
    }
    if (rule.setup?.kind === "choices")
      for (const key of Object.keys(rule.setup.fields)) {
        if (
          origins.has(key) ||
          !fields.some((f) => f.type === "text" && f.key === key)
        )
          return "Setup choices can fill app-local text fields only, excluding origins";
      }
  }
}
/** Compare the exact canonical destination shown to the owner. No credentials, paths, ports or IP literals. */
export function requestOrigin(value: unknown): string {
  if (
    typeof value === "string" &&
    value.length <= 260 &&
    /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u.test(
      value,
    ) &&
    !/\.(?:local|localhost|internal)$/u.test(value) &&
    new URL(value).origin === value
  )
    return value;
  throw new Error(
    "Use the exact public HTTPS origin, such as https://example.com, without a path or trailing slash.",
  );
}
export function resolvedCommunityRequest(
  rule: CommunityRequest,
  values: CommunitySettingValues,
): CommunityRequest {
  if (!rule.originSetting) return rule;
  const origin = requestOrigin(values[rule.originSetting]);
  return { ...rule, url: rule.url.replace(/^https:\/\/[^/]+/i, origin) };
}
/** Provider request bodies have a deeper transport bound than persisted automation values. */
export const CommunityRequestBodySchema = Schema.declare(
  (value: unknown): value is AutomationValue => isAutomationJson(value, 8),
);
const requestParameters = Schema.Record(
  Schema.String,
  Schema.String.check(Schema.isMaxLength(2000)),
).check(
  Schema.makeFilter(
    (value) => Object.keys(value).length <= 32 || "Use at most 32 parameters",
  ),
);
const validKey = Schema.is(wireKey);
export const CommunityRequestDraftInputSchema = Schema.Struct({
  appId: Schema.String.check(Schema.isMaxLength(80)),
  requestId: Schema.String.check(Schema.isMaxLength(60)),
  parameters: requestParameters.check(
    Schema.makeFilter(
      (value) =>
        Object.keys(value).every((name) => name.length <= 60) ||
        "Parameter names are limited to 60 characters",
    ),
  ),
  body: Schema.optional(CommunityRequestBodySchema),
});
export const CommunityRequestInputSchema = Schema.Struct({
  ...CommunityRequestDraftInputSchema.fields,
  requestId: key,
  parameters: requestParameters.check(
    Schema.makeFilter((value) => {
      const invalid = Object.keys(value).find((name) => !validKey(name));
      return (
        invalid === undefined || {
          path: [invalid],
          issue:
            "Start the parameter name with a letter. Use up to 60 letters, digits, hyphens or underscores.",
        }
      );
    }),
  ),
});
export type CommunityRequestInput = typeof CommunityRequestInputSchema.Type;
/** Bind only public inputs. Live supplies the credential after this same check runs in fixtures. */
export function prepareCommunityRequestInput(
  rule: CommunityRequest,
  input: CommunityRequestInput,
) {
  const consumed = new Set<string>();
  let inserted = false;
  const address = rule.url.replace(
    /\{([a-z][a-z0-9_-]*)\}/g,
    (placeholder, key: string) => {
      if (rule.secret?.location === "path" && key === rule.secret.name) {
        if (
          inserted ||
          (rule.secret.scheme !== "telegram-bot" &&
            !rule.url.split("/").includes("{" + key + "}"))
        )
          throw new Error("Invalid credential path");
        inserted = true;
        return placeholder;
      }
      const value = input.parameters[key];
      if (
        !Object.hasOwn(input.parameters, key) ||
        !value ||
        !/^[a-zA-Z0-9_-]{1,200}$/.test(value)
      )
        throw new Error("Invalid path parameter");
      consumed.add(key);
      return value;
    },
  );
  if (rule.secret?.location === "path" && !inserted)
    throw new Error("Invalid credential path");
  const query: [string, string][] = [];
  for (const key of rule.query ?? [])
    if (Object.hasOwn(input.parameters, key)) {
      query.push([key, input.parameters[key]]);
      consumed.add(key);
    }
  if (Object.keys(input.parameters).some((key) => !consumed.has(key)))
    throw new Error("Undeclared request parameter");
  if (
    (rule.method === "GET" || rule.method === "HEAD") &&
    input.body !== undefined
  )
    throw new Error(rule.method + " requests cannot contain a body");
  const plain = rule.bodyEncoding === "text";
  if (plain && input.body !== undefined && typeof input.body !== "string")
    throw new Error("Plain text requests require a string body");
  const body =
    input.body === undefined
      ? undefined
      : plain && typeof input.body === "string"
        ? input.body
        : JSON.stringify(input.body);
  if (body && new TextEncoder().encode(body).length > 65536)
    throw new Error("Request body exceeds 64 KiB");
  return { address, query, body };
}
export const CommunityRequestOutputSchema = Schema.Struct({
  status: Schema.Number,
  fields: AutomationRuntimeFieldsSchema.check(
    Schema.makeFilter(
      (value) =>
        isAutomationValue(value) ||
        "Selected request fields exceed nested capture limits (64 KiB, depth 4)",
    ),
  ),
});
export type CommunityRequestOutput = typeof CommunityRequestOutputSchema.Type;
