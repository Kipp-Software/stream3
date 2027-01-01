import { isProviderTimestamp } from "@stream3/providers/provider-time";
import { RequestError } from "@stream3/workflows/errors";
import type { AccountRequest } from "./provider-live.ts";
function rows(value: unknown): unknown[] {
  if (
    !value ||
    typeof value !== "object" ||
    !("data" in value) ||
    !Array.isArray(value.data) ||
    value.data.length > 1
  )
    throw new RequestError(
      "Twitch returned an invalid moderation observation.",
    );
  return value.data;
}
function rowIdentity(value: unknown, targetId: string): object {
  if (
    !value ||
    typeof value !== "object" ||
    Reflect.get(value, "user_id") !== targetId
  )
    throw new RequestError("Twitch returned a different moderation target.");
  return value;
}
export async function readTargetModerator(
  request: AccountRequest,
  accountId: string,
  targetId: string,
): Promise<boolean> {
  const data = rows(
    await request(
      `https://api.twitch.tv/helix/moderation/moderators?${new URLSearchParams({ broadcaster_id: accountId, user_id: targetId })}`,
    ),
  );
  if (!data.length) return false;
  rowIdentity(data[0], targetId);
  return true;
}
export async function readTargetBanned(
  request: AccountRequest,
  accountId: string,
  targetId: string,
): Promise<boolean> {
  const data = rows(
    await request(
      `https://api.twitch.tv/helix/moderation/banned?${new URLSearchParams({ broadcaster_id: accountId, user_id: targetId })}`,
    ),
  );
  if (!data.length) return false;
  rowIdentity(data[0], targetId);
  return true;
}
export function timeoutConfirmation(
  value: unknown,
  accountId: string,
  targetId: string,
  duration: number,
): { createdAt: number; endsAt: number } | null {
  try {
    const data = rows(value);
    if (data.length !== 1) return null;
    const row = rowIdentity(data[0], targetId);
    if (
      Reflect.get(row, "broadcaster_id") !== accountId ||
      Reflect.get(row, "moderator_id") !== accountId
    )
      return null;
    const created = Reflect.get(row, "created_at"),
      ends = Reflect.get(row, "end_time");
    if (
      typeof created !== "string" ||
      typeof ends !== "string" ||
      !isProviderTimestamp(created) ||
      !isProviderTimestamp(ends)
    )
      return null;
    const createdAt = Date.parse(created),
      endsAt = Date.parse(ends);
    if (
      !Number.isSafeInteger(createdAt) ||
      !Number.isSafeInteger(endsAt) ||
      createdAt < 0 ||
      endsAt - createdAt !== duration * 1000
    )
      return null;
    return { createdAt, endsAt };
  } catch {
    return null;
  }
}
