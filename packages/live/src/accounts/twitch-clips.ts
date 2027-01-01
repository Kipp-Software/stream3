import { OperationError, RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import { setTimeout as delay } from "node:timers/promises";
import {
  TwitchClipCreateAckSchema,
  AutomationRuntimeFieldsSchema,
  TwitchClipCreatePlanSchema,
  TwitchClipDownloadResultSchema,
  TwitchClipIdSchema,
  TwitchClipUrlSchema,
  resolveTwitchClipDuration,
  TwitchClipConfirmationSchema,
  TwitchClipDownloadResponseSchema,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchClipCreateOperation,
  type TwitchClipCreatePlan,
  type TwitchClipDownloadOperation,
} from "@stream3/contracts";
import { isProviderTimestamp } from "@stream3/providers/provider-time";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchClipCreateError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export class TwitchClipDownloadError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
export type TwitchClipCreateAdmission =
  | {
      kind: "automation";
      prepare?: (plan: TwitchClipCreatePlan) => Promise<void>;
    }
  | { kind: "reserved-direct" };
type Request = (url: string, init?: RequestInit) => Promise<unknown>;
export type ClipCreationObservation = {
  startedAt: number;
  acceptedAt?: number;
  result?: AutomationPlatformResult;
  clipId?: string;
};
export const clipCreationObservation = (): ClipCreationObservation => ({
  startedAt: Date.now(),
});
export function observeClipCreation(
  state: TwitchModerationDispatch,
  observation: ClipCreationObservation,
) {
  if (
    state.phase === "response" &&
    state.status === 202 &&
    !observation.result
  ) {
    observation.acceptedAt = Date.now();
    observation.result = {
      status: "accepted",
      clip_availability: "unconfirmed",
      confirmation_reason: "response-incomplete",
    };
  }
}
function clipUrlMatches(
  value: string,
  id: string,
  mode: "edit" | "public",
): boolean {
  const url = new URL(value);
  const path = url.pathname.slice(1).split("/").map(decodeURIComponent);
  return (
    !url.port &&
    (url.hostname === "clips.twitch.tv"
      ? (path.length === 1 ||
          (mode === "edit" && path.length === 2 && path[1] === "edit")) &&
        path[0] === id
      : ["www.twitch.tv", "twitch.tv"].includes(url.hostname) &&
        path.length === 3 &&
        path[1] === "clip" &&
        path[2] === id)
  );
}
export function clipCreationBody(
  value: unknown,
  observation: ClipCreationObservation,
) {
  if (!observation.result) return;
  try {
    const row = Schema.decodeUnknownSync(TwitchClipCreateAckSchema)(value)
      .data[0]!;
    if (!clipUrlMatches(row.edit_url, row.id, "edit")) return;
    const legacyUrl = `https://clips.twitch.tv/${encodeURIComponent(row.id)}`;
    if (!Schema.is(TwitchClipUrlSchema)(legacyUrl)) return;
    observation.clipId = row.id;
    observation.result = {
      status: "accepted",
      clip_availability: "unconfirmed",
      confirmation_reason: "not-yet-available",
      clip_id: row.id,
      clip_edit_url: row.edit_url,
      clip_url: legacyUrl,
      createClipId: row.id,
    };
  } catch {
    /* A decoded status remains acceptance even when its body is incomplete. */
  }
}
export function clipCreationFailure(
  state: TwitchModerationDispatch,
  observation: ClipCreationObservation,
  error: unknown,
): AutomationPlatformResult {
  if (observation.result) return structuredClone(observation.result);
  if (state.phase === "response" && [400, 401, 403, 404].includes(state.status))
    throw new TwitchClipCreateError(
      "failure",
      `Twitch rejected clip creation (HTTP ${state.status}). Check clip permission and a live, clippable channel.`,
    );
  if (state.phase !== "idle")
    throw new TwitchClipCreateError(
      "unknown",
      "Twitch did not confirm clip creation. Check Twitch before trying again.",
    );
  if (error instanceof TwitchClipCreateError) throw error;
  throw new TwitchClipCreateError(
    "failure",
    "Clip creation could not be prepared. Check the Twitch account, inputs and clips:edit permission.",
  );
}
export function clipDownloadFailure(error: unknown): never {
  if (error instanceof TwitchClipDownloadError) throw error;
  throw new TwitchClipDownloadError(
    "failure",
    "Could not read clip download URLs. Check the clip IDs, account and channel:manage:clips permission.",
  );
}
export async function executeTwitchClipCreate(
  account: AccountConnection,
  operation: TwitchClipCreateOperation,
  request: Request,
  check: () => void,
  observation: ClipCreationObservation,
  admission: TwitchClipCreateAdmission,
): Promise<AutomationPlatformResult> {
  if (
    (admission.kind === "automation" && !admission.prepare) ||
    !account.accountId ||
    !account.scopes.includes("clips:edit")
  )
    throw new TwitchClipCreateError(
      "failure",
      "Run clip creation as an automation with clips:edit permission.",
    );
  const plan = Schema.decodeUnknownSync(TwitchClipCreatePlanSchema)({
    kind: "twitch-clip-create",
    account_id: account.accountId,
    has_delay: operation.hasDelay,
    title: operation.title ?? "",
    duration: resolveTwitchClipDuration(operation.duration),
  });
  check();
  if (admission.kind === "automation")
    await admission.prepare!(structuredClone(plan));
  check();
  const query = new URLSearchParams({
    broadcaster_id: plan.account_id,
    has_delay: String(plan.has_delay),
    duration: String(plan.duration),
  });
  if (plan.title !== "") query.set("title", plan.title);
  await request(`https://api.twitch.tv/helix/clips?${query}`, {
    method: "POST",
  });
  if (!observation.result)
    throw new TwitchClipCreateError(
      "unknown",
      "Twitch returned an unexpected clip creation acknowledgement.",
    );
  if (!observation.clipId) return structuredClone(observation.result);
  const deadline = Math.min(
    observation.startedAt + 19500,
    observation.acceptedAt! + 15000,
  );
  try {
    for (let attempt = 0; attempt < 15 && Date.now() < deadline; attempt++) {
      check();
      const value = await request(
        `https://api.twitch.tv/helix/clips?${new URLSearchParams({ id: observation.clipId })}`,
      );
      const row = Schema.decodeUnknownSync(TwitchClipConfirmationSchema)(value)
        .data[0];
      if (row) {
        if (
          row.id !== observation.clipId ||
          row.broadcaster_id !== plan.account_id ||
          !isProviderTimestamp(row.created_at) ||
          !clipUrlMatches(row.url, row.id, "public")
        )
          throw new Error("Invalid clip confirmation.");
        observation.result = {
          ...observation.result,
          clip_availability: "available",
          createClipSuccess: true,
          createClipCreatedAt: row.created_at,
          createClipUrl: row.url,
        };
        delete observation.result.confirmation_reason;
        return structuredClone(observation.result);
      }
      if (attempt === 14 || Date.now() + 1000 >= deadline) break;
      await delay(1000);
    }
  } catch {
    observation.result = {
      ...observation.result,
      confirmation_reason: "lookup-unavailable",
    };
  }
  return structuredClone(observation.result);
}
export async function executeTwitchClipDownloads(
  account: AccountConnection,
  operation: TwitchClipDownloadOperation,
  request: Request,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId || !account.scopes.includes("channel:manage:clips"))
    throw new TwitchClipDownloadError(
      "failure",
      "Reconnect Twitch to grant channel:manage:clips.",
    );
  const ids = [
    ...Schema.decodeUnknownSync(
      Schema.Array(TwitchClipIdSchema).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(10),
      ),
    )(operation.clipIds),
  ];
  if (new Set(ids).size !== ids.length)
    throw new TwitchClipDownloadError("failure", "Choose unique clip IDs.");
  const query = new URLSearchParams({
    broadcaster_id: account.accountId,
    editor_id: account.accountId,
  });
  for (const id of ids) query.append("clip_id", id);
  check();
  const rows = Schema.decodeUnknownSync(TwitchClipDownloadResponseSchema)(
    await request(`https://api.twitch.tv/helix/clips/downloads?${query}`),
  ).data;
  const seen = new Set<string>();
  for (const row of rows) {
    if (!ids.includes(row.clip_id) || seen.has(row.clip_id))
      throw new TwitchClipDownloadError(
        "failure",
        "Twitch returned inconsistent clip download identities.",
      );
    seen.add(row.clip_id);
  }
  return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
    Schema.decodeUnknownSync(TwitchClipDownloadResultSchema)({
      clips: ids.flatMap((id) => {
        const row = rows.find((item) => item.clip_id === id);
        return row
          ? [
              {
                clipId: id,
                landscapeUrl: row.landscape_download_url,
                portraitUrl: row.portrait_download_url,
              },
            ]
          : [];
      }),
      missingClipIds: ids.filter((id) => !seen.has(id)),
    }),
  );
}
