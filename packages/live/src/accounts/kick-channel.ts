import * as Schema from "effect/Schema";
import { OperationError } from "@stream3/workflows/errors";
import {
  KickCategoryDetailsSchema,
  KickCategoryIdSchema,
  KickCategoryThumbnailSchema,
  kickCategoryNameError,
  kickTitleError,
  kickTitleExample,
  type KickChannelOperation,
  type AutomationPlatformResult,
  type AccountConnection,
} from "@stream3/contracts";
import type { KickChatDispatch } from "./kick-chat.ts";
export class KickChannelError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
type Request = (url: string, init?: RequestInit) => Promise<unknown>;
const row = Schema.Struct({
  id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  name: KickCategoryDetailsSchema.fields.name,
  thumbnail: Schema.optional(Schema.Unknown),
});
const page = Schema.Struct({
  data: Schema.Array(row).check(Schema.isMaxLength(100)),
  pagination: Schema.Struct({
    next_cursor: Schema.String.check(Schema.isMaxLength(28)),
  }),
});
export function kickChannelFailure(
  state: KickChatDispatch,
  result: AutomationPlatformResult | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response" && state.status === 204 && result)
    return result;
  if (state.phase === "response" && [400, 401, 403].includes(state.status))
    throw new KickChannelError(
      "failure",
      `Kick rejected the channel update (HTTP ${state.status}). Check the input and channel:write permission.`,
    );
  if (state.phase !== "idle")
    throw new KickChannelError(
      "unknown",
      "Kick did not confirm the channel update. Check your channel before trying again.",
    );
  if (error instanceof KickChannelError) throw error;
  throw new KickChannelError(
    "failure",
    "The Kick channel update could not be prepared. Check the connection, category and channel:write permission.",
  );
}
async function category(
  operation: Extract<KickChannelOperation, { type: "category" }>,
  request: Request,
  check: () => void,
) {
  const selector =
    operation.categoryName === undefined
      ? { type: "id" as const, value: operation.categoryId }
      : { type: "name" as const, value: operation.categoryName.trim() };
  if (
    selector.type === "id"
      ? !Schema.is(KickCategoryIdSchema)(selector.value)
      : kickCategoryNameError(operation.categoryName!)
  )
    throw new KickChannelError(
      "failure",
      "Choose a valid category ID or exact category name.",
    );
  let cursor = "";
  const seen = new Set<string>();
  let found: typeof KickCategoryDetailsSchema.Type | undefined;
  for (let index = 0; index < 10; index++) {
    check();
    const query = new URLSearchParams({
      [selector.type === "id" ? "id" : "name"]: selector.value,
      limit: "100",
      ...(cursor ? { cursor } : {}),
    });
    const response = Schema.decodeUnknownSync(page)(
      await request(`https://api.kick.com/public/v2/categories?${query}`),
    );
    check();
    for (const value of response.data) {
      const id = String(value.id);
      const matches =
        selector.type === "id"
          ? selector.value === id
          : selector.value === value.name;
      if (!matches) continue;
      if (found && found.id !== id)
        throw new KickChannelError(
          "failure",
          "The Kick category name is ambiguous. Choose a category ID.",
        );
      found = {
        id,
        name: value.name,
        thumbnail: Schema.is(KickCategoryThumbnailSchema)(value.thumbnail)
          ? value.thumbnail
          : null,
      };
    }
    cursor = response.pagination.next_cursor;
    if (!cursor) {
      if (!found)
        throw new KickChannelError(
          "failure",
          "Kick did not return the exact selected category. Choose a category ID or check its full name.",
        );
      return found;
    }
    if (seen.has(cursor)) break;
    seen.add(cursor);
  }
  throw new KickChannelError(
    "failure",
    "The Kick category search is incomplete. Choose a specific category ID before updating.",
  );
}
export async function executeKickChannel(
  account: Pick<AccountConnection, "provider" | "accountId" | "scopes">,
  operation: KickChannelOperation,
  request: Request,
  check: () => void,
  capture: (result: AutomationPlatformResult) => void,
): Promise<AutomationPlatformResult> {
  if (
    account.provider !== "kick" ||
    !account.accountId ||
    !account.scopes.includes("channel:write")
  )
    throw new KickChannelError(
      "failure",
      "Reconnect Kick in Connections to grant channel:write.",
    );
  let result: AutomationPlatformResult,
    body: { stream_title: string } | { category_id: number };
  if (operation.type === "title") {
    const error = kickTitleError(operation.text);
    if (error) throw new KickChannelError("failure", error);
    body = { stream_title: operation.text.trim() };
    result = kickTitleExample;
  } else {
    const selected = await category(operation, request, check);
    body = { category_id: Number(selected.id) };
    result = {
      confirmed: true,
      acknowledged: true,
      "category.id": selected.id,
      "category.name": selected.name,
      "category.success": true,
      "category.thumbnail": selected.thumbnail,
    };
  }
  capture(result);
  check();
  await request("https://api.kick.com/public/v1/channels", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return result;
}
