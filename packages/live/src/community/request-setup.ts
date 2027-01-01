import {
  communityRequestItemLimit,
  requestOrigin,
  resolvedCommunityRequest,
  validateCommunitySetting,
  type ApiInput,
  type ApiOutput,
  type CommunityConfiguration,
  type CommunityRequest,
  type CommunityRequestOutput,
  type CommunitySettingValues,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

type Probe = ApiInput<"/api/community-settings/probe">;
export function describeRequestSetup(requests: readonly CommunityRequest[]) {
  return requests
    .filter((rule) => rule.setup || rule.originSetting)
    .map(({ id, url, method, originSetting, secret, setup }) => ({
      id,
      url,
      method,
      ...(originSetting ? { originSetting } : {}),
      ...(secret ? { secretKey: secret.settingKey } : {}),
      ...(setup ? { probe: setup.kind } : {}),
    }));
}

// Migrations and defaults are supplied by the package. Neither can choose its own network destination.
export function retainApprovedOrigins(
  requests: readonly CommunityRequest[],
  values: CommunitySettingValues,
  previous?: CommunityConfiguration,
) {
  const next = { ...values };
  for (const { originSetting: key } of requests)
    if (
      key &&
      (!previous?.requestSetup?.some((r) => r.originSetting === key) ||
        previous.values[key] !== values[key])
    )
      delete next[key];
  return next;
}

export function credentialChanges(
  input: ApiInput<"/api/community-settings/save">,
  previous: CommunityConfiguration,
) {
  const changes = { ...input.secrets };
  for (const { originSetting: key, secretKey } of previous.requestSetup ?? []) {
    if (!key || previous.values[key] === input.values[key]) continue;
    const origin = requestOrigin(input.values[key]);
    if (input.approvedOrigins?.[key] !== origin)
      throw new Error("Confirm the new HTTPS origin before saving.");
    if (
      secretKey &&
      previous.secrets.includes(secretKey) &&
      !changes[secretKey]
    )
      changes[secretKey] = null;
  }
  return changes;
}

export function probeDestination(
  input: Probe,
  rule: CommunityRequest,
  saved: CommunityConfiguration,
) {
  const key = rule.originSetting;
  if (!key) return rule;
  const origin = requestOrigin(input.approvedOrigin);
  if (saved.values[key] !== origin && rule.secret && !input.secret)
    throw new Error("A new origin requires a new credential.");
  return resolvedCommunityRequest(rule, { [key]: origin });
}

// Only the chosen, projected fields can be copied into settings. No arbitrary JSON reaches the form.
export function probeResult(
  rule: CommunityRequest,
  configuration: CommunityConfiguration,
  response: CommunityRequestOutput,
): ApiOutput<"/api/community-settings/probe"> {
  const setup = rule.setup;
  if (!setup || response.status < 200 || response.status >= 300)
    throw new RequestError("Check the credential and provider.", 422);
  if (setup.kind === "test") return { status: response.status, choices: [] };
  const rows = response.fields[setup.items];
  if (!Array.isArray(rows) || rows.length > communityRequestItemLimit)
    throw new RequestError("Unexpected discovery result.", 422);
  const choices = rows.map((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row))
      throw new RequestError("Unexpected discovery item.", 422);
    const title = row[setup.label];
    const label =
      typeof title === "string" && title.trim()
        ? title.slice(0, 200)
        : "Device " + (index + 1);
    const values: Record<string, string> = {};
    for (const [fieldKey, itemKey] of Object.entries(setup.fields)) {
      const field = configuration.fields.find((item) => item.key === fieldKey);
      const item = row[itemKey];
      if (field?.type !== "text" || typeof item !== "string" || !item.trim())
        throw new RequestError("Expected text for a device setting.", 422);
      validateCommunitySetting(field, item);
      values[fieldKey] = item;
    }
    return { label, values };
  });
  return { status: response.status, choices };
}
