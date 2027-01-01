import * as Schema from "effect/Schema";
import {
  viewerPopulations,
  viewerUserId,
} from "../automation/automation-viewer-query";
import {
  missingGrantInput,
  validProviderAccountGrant,
} from "./developer-grant-inputs";
import { developerOperationUsesConnection } from "./developer-types";
import { developerOperationFields } from "./developer-operation-fields";
import { equalAutomationValues } from "../automation/automation-value";
import type { DeveloperAccess, JsonValue } from "./developer-types";

/** A user grant must bind the same identity selector as the decoded operation.
 * A union decoder can otherwise silently discard a supplied ID in favor of a login. */
export function validDeveloperUserTarget(
  operation: string,
  input?: Readonly<Record<string, JsonValue>>,
) {
  if (
    !input ||
    ![
      "platform.user-info-get",
      "platform.raid-start",
      "platform.shoutout",
      "platform.user-group-add",
      "platform.user-group-remove",
      "platform.user-group-contains",
    ].includes(operation)
  )
    return true;
  const login = Object.hasOwn(input, "userLogin"),
    id = Object.hasOwn(input, "userId");
  if (login && id) return false;
  if (operation === "platform.raid-start" || operation === "platform.shoutout")
    return input.provider === undefined || input.provider === "twitch";
  if (operation === "platform.user-info-get")
    return (
      input.provider === undefined ||
      input.provider === "twitch" ||
      input.provider === "kick"
    );
  if (input.provider === "youtube") return !login;
  return !(
    id &&
    input.provider !== undefined &&
    operation === "platform.user-group-contains"
  );
}

/** Omitted restrictions grant the complete operation. Supplied fields must exist
 * and match structurally; missing/defaulted inputs never widen a limited grant. */
export function permitsDeveloperOperation(
  rules: DeveloperAccess["operations"],
  request: {
    operation: string;
    connectionId?: string;
    input?: Readonly<Record<string, JsonValue>>;
  },
): boolean {
  if (!validDeveloperUserTarget(request.operation, request.input)) return false;
  return rules.some(
    (rule) =>
      rule.id === request.operation &&
      rule.connectionId === request.connectionId &&
      (request.operation !== "core.viewer-query" ||
        request.input?.includeAliases !== true ||
        rule.inputs?.includeAliases === true) &&
      (request.operation !== "core.delete-message" ||
        request.input?.botId === rule.inputs?.botId) &&
      // A basic send grant never authorizes creating threads or editing messages.
      (request.operation !== "discord.send" ||
        request.input?.forumAction === rule.inputs?.forumAction) &&
      (!rule.inputs ||
        Object.entries(rule.inputs).every(
          ([field, value]) =>
            request.input !== undefined &&
            Object.hasOwn(request.input, field) &&
            equalAutomationValues(value, request.input[field]),
        )),
  );
}

export function validDeveloperOperationPermission(
  rule: DeveloperAccess["operations"][number],
): boolean {
  if (
    developerOperationUsesConnection(rule.id)
      ? !rule.connectionId || rule.connectionId === "all"
      : rule.connectionId !== undefined
  )
    return false;
  if (!validDeveloperUserTarget(rule.id, rule.inputs)) return false;
  if (missingGrantInput(rule, "developer") || !validProviderAccountGrant(rule))
    return false;
  const fields: readonly string[] = developerOperationFields[rule.id];
  const { mode, platform, source, population } = rule.inputs ?? {};
  if (
    rule.id === "core.collection-batch" &&
    !["import", "export", "delete", "migrate", "rebuild"].some(
      (value) => value === mode,
    )
  )
    return false;
  if (
    rule.id === "core.audience-query" &&
    !["observed", "attendance", "rewards", "stream"].some(
      (value) => value === source,
    )
  )
    return false;
  if (
    rule.id === "core.emote-catalog" &&
    !(
      (platform === "twitch" &&
        (rule.inputs?.catalog === "7tv" || rule.inputs?.catalog === "bttv")) ||
      (platform === "kick" && rule.inputs?.catalog === "7tv")
    )
  )
    return false;
  if (
    (rule.id === "points.award-audience" ||
      rule.id === "points.award-cutoff") &&
    mode !== "review" &&
    mode !== "run"
  )
    return false;
  if (
    rule.id === "points.payout-state" &&
    rule.inputs?.rule !== "chat" &&
    rule.inputs?.rule !== "watch-time"
  )
    return false;
  const viewer =
    rule.id === "core.viewer-batch" ||
    rule.id === "core.viewer-query" ||
    rule.id === "core.viewer-delete";
  if (
    ((viewer && platform !== "joysticktv") ||
      (rule.id.startsWith("points.") && platform !== undefined) ||
      rule.id === "core.audience-stats" ||
      rule.id === "core.audience-history" ||
      rule.id === "core.currency-get" ||
      rule.id === "core.currency-spend" ||
      rule.id === "core.broadcast-snapshot" ||
      rule.id === "core.audience-query" ||
      rule.id === "core.delete-message") &&
    !["twitch", "youtube", "kick"].some((value) => value === platform)
  )
    return false;
  if (viewer && !viewerPopulations.some((p) => population === p)) return false;
  if (
    rule.id === "core.viewer-batch" &&
    !["clear", "set", "increment", "erase-viewer"].some((m) => mode === m)
  )
    return false;
  if (
    rule.id === "core.viewer-batch" &&
    mode === "erase-viewer" &&
    (rule.inputs?.key !== "*" ||
      (population !== "selected-saved" &&
        population !== "selected-temporary") ||
      !Array.isArray(rule.inputs.userIds) ||
      rule.inputs.userIds.length !== 1 ||
      !Schema.is(viewerUserId)(rule.inputs.userIds[0]) ||
      rule.inputs.userIds[0].includes("{{"))
  )
    return false;
  if (
    rule.id === "discord.send" &&
    rule.inputs?.forumAction !== undefined &&
    rule.inputs.forumAction !== "create" &&
    rule.inputs.forumAction !== "edit"
  )
    return false;
  return (
    !rule.inputs ||
    (Object.keys(rule.inputs).length > 0 &&
      Object.keys(rule.inputs).length <= 16 &&
      Object.keys(rule.inputs).every((field) => fields.includes(field)))
  );
}
