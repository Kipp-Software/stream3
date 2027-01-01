import {
  kickBroadcasterProfileFields,
  kickAudienceLoginFields,
  kickBroadcasterAliases,
  kickAudienceUserAliases,
} from "./kick-audience-identity.ts";
import * as Schema from "effect/Schema";
import {
  isAutomationValue,
  type MetricValue,
  type AutomationValue,
} from "@stream3/contracts";
import { inputTextFacts } from "./input-text-facts.ts";
import { isProviderTimestamp } from "./provider-time.ts";

const person = Schema.Struct({
  user_id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  username: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
});
const label = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const payloadSchema = Schema.Struct({
  broadcaster: Schema.Struct({
    ...person.fields,
    ...kickBroadcasterProfileFields,
  }),
  sender: Schema.Struct({ ...person.fields, ...kickAudienceLoginFields }),
  gift: Schema.Struct({
    amount: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    ),
    name: label,
    type: label,
    tier: label,
    message: Schema.String.check(Schema.isMaxLength(2000)),
    pinned_time_seconds: Schema.optional(
      Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      ),
    ),
  }),
  created_at: Schema.String.check(
    Schema.isMaxLength(64),
    Schema.makeFilter(isProviderTimestamp),
  ),
});
export class KickKicksPayloadError extends Error {
  constructor() {
    super("Kick Kicks notification has invalid or unsupported public fields");
    this.name = "KickKicksPayloadError";
  }
}
/** Gift tier is provider text; Kicks are a quantity, never a currency amount. */
export function projectKickKicks(payload: unknown) {
  let userFields: ReturnType<typeof kickAudienceUserAliases>;
  let value: typeof payloadSchema.Type;
  try {
    value = Schema.decodeUnknownSync(payloadSchema)(payload);
    userFields = kickAudienceUserAliases(value.sender);
  } catch {
    throw new KickKicksPayloadError();
  }
  const fields: Record<string, MetricValue> = {
    ...kickBroadcasterAliases(value.broadcaster),
    ...userFields,
    gift_type: value.gift.type,
    gift_tier: value.gift.tier,
    created_at: value.created_at,
    rawInput: value.gift.message,
    "input.count": value.gift.message.split(" ").length,
    "kicks.amount": value.gift.amount,
    "kicks.name": value.gift.name,
    "kicks.type": value.gift.type,
    "kicks.tier": value.gift.tier,
    "kicks.createdAt": value.created_at,
    ...(value.gift.pinned_time_seconds === undefined
      ? {}
      : {
          pinned_time_seconds: value.gift.pinned_time_seconds,
          "kicks.pinnedTimeSeconds": value.gift.pinned_time_seconds,
        }),
  };
  const text = inputTextFacts(value.gift.message);
  let structuredFields: Record<string, AutomationValue[]> = {};
  if (
    text.input_words_status === "available" &&
    isAutomationValue({ ...fields, ...text })
  ) {
    fields.input_words_status = "available";
    fields.rawInputEscaped = text.rawInputEscaped as string;
    fields.rawInputUrlEncoded = text.rawInputUrlEncoded as string;
    structuredFields = {
      input_words: text.inputWords as string[],
      input_url_encoded_words: text.inputUrlEncodedWords as string[],
      input_escaped_words: text.inputEscapedWords as string[],
    };
  } else fields.input_words_status = "overflow";
  return {
    broadcasterId: String(value.broadcaster.user_id),
    sender: {
      userId: String(value.sender.user_id),
      userName: value.sender.username,
    },
    quantity: value.gift.amount,
    level: value.gift.name,
    message: value.gift.message,
    fields,
    structuredFields,
  };
}
