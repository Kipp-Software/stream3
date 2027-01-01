import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  validateLiveCommand,
  twitchCategoryBoxArt,
  twitchCategoryLookupError,
  twitchCategoryNameError,
  twitchCategoryBoxArtError,
  type AccountConnection,
  type AutomationPlatformResult,
  type AutomationPlatformOperation,
  type TwitchCategoryOperation,
  type TwitchCategoryPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchCategoryAdmission =
  | {
      kind: "automation";
      prepare?: (plan: TwitchCategoryPlan) => Promise<void>;
    }
  | { kind: "reserved-direct" };
export class TwitchCategoryError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
const game = Schema.Struct({
  id: Schema.String,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  box_art_url: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(2000),
  ),
  igdb_id: Schema.optional(
    Schema.String.check(Schema.isPattern(/^\d{0,100}$/)),
  ),
});
const response = Schema.Struct({
  data: Schema.Array(game).check(Schema.isMaxLength(1)),
});
type Request = (url: string, init?: RequestInit) => Promise<unknown>;
async function getGame(
  selector: TwitchCategoryPlan["selector"],
  request: Request,
  check: () => void,
) {
  const params = new URLSearchParams(
    selector.type === "id" ? { id: selector.id } : { name: selector.name },
  );
  check();
  const payload = await request(`https://api.twitch.tv/helix/games?${params}`);
  check();
  return payload;
}
function projectGame(value: unknown, selector: TwitchCategoryPlan["selector"]) {
  const row = Schema.decodeUnknownSync(response)(value).data[0];
  if (!row) return undefined;
  validateLiveCommand({
    provider: "twitch",
    action: "category",
    categoryId: row.id,
  });
  if (twitchCategoryNameError(row.name))
    throw new TwitchCategoryError(
      "failure",
      "Twitch returned an invalid category name.",
    );
  if (
    selector.type === "id" ? row.id !== selector.id : row.name !== selector.name
  )
    throw new TwitchCategoryError(
      "failure",
      "Twitch returned a different category.",
    );
  const box_art = twitchCategoryBoxArt(row.box_art_url);
  if (twitchCategoryBoxArtError(box_art))
    throw new TwitchCategoryError(
      "failure",
      "Twitch returned an invalid category box-art URL.",
    );
  return {
    gameId: row.id,
    gameName: row.name,
    gameBoxArt: box_art,
    gameBoxArtTemplate: row.box_art_url,
    gameIgdbId: row.igdb_id ?? "",
  };
}
export function projectTwitchCategory(
  value: unknown,
  selector: TwitchCategoryPlan["selector"],
) {
  const game = projectGame(value, selector);
  if (!game)
    throw new TwitchCategoryError(
      "failure",
      "Twitch did not find that category.",
    );
  return {
    category_id: game.gameId,
    category_name: game.gameName,
    box_art: game.gameBoxArt,
  };
}
export function categoryLookupFailure(error: unknown): never {
  if (error instanceof TwitchCategoryError) throw error;
  throw new TwitchCategoryError(
    "failure",
    "Could not read Twitch category details. Check the connection and provider response.",
  );
}
export async function executeTwitchCategoryLookup(
  account: AccountConnection,
  operation: Extract<
    AutomationPlatformOperation,
    { type: "twitch-category-get" }
  >,
  request: Request,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchCategoryError(
      "failure",
      "Connect Twitch before looking up a category.",
    );
  const error = twitchCategoryLookupError(operation.by, operation.query);
  if (error) throw new TwitchCategoryError("failure", error);
  const selector: TwitchCategoryPlan["selector"] =
    operation.by === "id"
      ? { type: "id", id: operation.query }
      : { type: "name", name: operation.query.trim() };
  const game = projectGame(await getGame(selector, request, check), selector);
  return game ? { found: true, ...game } : { found: false };
}
function result(plan: TwitchCategoryPlan): AutomationPlatformResult {
  return {
    confirmed: true,
    gameSuccess: true,
    gameId: plan.category_id,
    gameName: plan.category_name,
    gameBoxArt: plan.box_art,
  };
}
export function categoryFailure(
  state: TwitchModerationDispatch,
  plan: TwitchCategoryPlan | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 204 && plan) return result(plan);
    if ([400, 401].includes(state.status))
      throw new TwitchCategoryError(
        "failure",
        `Twitch rejected the category update (HTTP ${state.status}). Check the category and broadcast management permission.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchCategoryError(
      "unknown",
      "Twitch did not confirm the category update. Check the channel before trying again.",
    );
  if (error instanceof TwitchCategoryError) throw error;
  throw new TwitchCategoryError(
    "failure",
    "The Twitch category update could not be prepared. Check the selected category, connection and permission.",
  );
}
export async function executeTwitchCategory(
  account: AccountConnection,
  operation: TwitchCategoryOperation,
  request: Request,
  check: () => void,
  capture: (plan: TwitchCategoryPlan) => void,
  admission: TwitchCategoryAdmission,
): Promise<AutomationPlatformResult> {
  if (admission.kind === "automation" && !admission.prepare)
    throw new TwitchCategoryError(
      "failure",
      "Run Twitch category updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:broadcast")
  )
    throw new TwitchCategoryError(
      "failure",
      "Reconnect Twitch to grant channel:manage:broadcast.",
    );
  const account_id = account.accountId;
  let selector: TwitchCategoryPlan["selector"];
  if (operation.categoryId !== undefined) {
    validateLiveCommand({
      provider: "twitch",
      action: "category",
      categoryId: operation.categoryId,
    });
    selector = { type: "id", id: operation.categoryId };
  } else {
    const name = operation.categoryName;
    if (typeof name !== "string" || twitchCategoryNameError(name))
      throw new TwitchCategoryError(
        "failure",
        "Enter an exact category name of at most 200 characters.",
      );
    selector = { type: "name", name: name.trim() };
  }
  const value = await getGame(selector, request, check);
  const plan: TwitchCategoryPlan = {
    kind: "twitch-category",
    account_id,
    selector,
    ...projectTwitchCategory(value, selector),
  };
  capture({ ...plan, selector: { ...plan.selector } });
  if (admission.kind === "automation")
    await admission.prepare!({ ...plan, selector: { ...plan.selector } });
  check();
  await request(
    `https://api.twitch.tv/helix/channels?${new URLSearchParams({ broadcaster_id: account_id })}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ game_id: plan.category_id }),
    },
  );
  return result(plan);
}
