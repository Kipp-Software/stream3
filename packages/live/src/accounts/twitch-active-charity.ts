import {
  TwitchActiveCharityResultSchema,
  TwitchCharityMoneySchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const campaign = Schema.Struct({
  id,
  broadcaster_id: id,
  broadcaster_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_name: text(200).check(Schema.isMinLength(1)),
  charity_name: text(200).check(Schema.isMinLength(1)),
  charity_description: text(2000),
  charity_logo: text(2000),
  charity_website: text(2000),
  current_amount: TwitchCharityMoneySchema,
  target_amount: Schema.NullOr(TwitchCharityMoneySchema),
});
export class TwitchActiveCharityError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function activeCharityFailure(error: unknown): never {
  if (error instanceof TwitchActiveCharityError) throw error;
  throw new TwitchActiveCharityError(
    "failure",
    "Could not read the active Twitch charity campaign. Check the connection, charity permission and provider response before trying again.",
  );
}
export function projectTwitchActiveCharity(
  payload: unknown,
  accountId: string,
): AutomationPlatformResult {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(campaign).check(Schema.isMaxLength(1)),
    }),
  )(payload);
  const row = data[0];
  if (!row) return { active: false };
  if (row.broadcaster_id !== accountId)
    throw new TwitchActiveCharityError(
      "failure",
      "Twitch returned a charity campaign for another channel.",
    );
  return Schema.decodeUnknownSync(TwitchActiveCharityResultSchema)({
    active: true,
    campaignId: row.id,
    "charity.name": row.charity_name,
    "charity.description": row.charity_description,
    "charity.logoUrl": row.charity_logo,
    "charity.websiteUrl": row.charity_website,
    currentAmount: row.current_amount.value,
    targetAmount: row.target_amount?.value ?? null,
    currentCurrency: row.current_amount.currency,
    currentDecimalPlaces: row.current_amount.decimal_places,
    targetCurrency: row.target_amount?.currency ?? null,
    targetDecimalPlaces: row.target_amount?.decimal_places ?? null,
  });
}
export async function executeTwitchActiveCharity(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchActiveCharityError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("channel:read:charity"))
    throw new TwitchActiveCharityError(
      "failure",
      "Reconnect Twitch in Connections to grant charity read access.",
    );
  check();
  const response = await request(
    `https://api.twitch.tv/helix/charity/campaigns?${new URLSearchParams({ broadcaster_id: account.accountId })}`,
  );
  check();
  return projectTwitchActiveCharity(response, account.accountId);
}
