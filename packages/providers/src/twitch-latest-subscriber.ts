import * as Schema from "effect/Schema";
import {
  TwitchLatestSubscriberObservationSchema,
  type TwitchLatestSubscriberObservation,
} from "@stream3/contracts";

const wire = Schema.Struct({
  broadcaster_user_id: TwitchLatestSubscriberObservationSchema.fields.accountId,
  broadcaster_user_login: Schema.optional(
    TwitchLatestSubscriberObservationSchema.fields.userLogin,
  ),
  broadcaster_user_name: Schema.optional(
    TwitchLatestSubscriberObservationSchema.fields.userName,
  ),
  user_id: TwitchLatestSubscriberObservationSchema.fields.userId,
  user_login: TwitchLatestSubscriberObservationSchema.fields.userLogin,
  user_name: TwitchLatestSubscriberObservationSchema.fields.userName,
  tier: TwitchLatestSubscriberObservationSchema.fields.tier,
  is_gift: Schema.Boolean,
});
export type TwitchLatestSubscriberProjection = Readonly<{
  payload: Readonly<typeof wire.Type>;
  observation: TwitchLatestSubscriberObservation;
}>;
export class TwitchLatestSubscriberPayloadError extends Error {
  constructor() {
    super("Twitch returned invalid subscriber observation facts.");
    this.name = "TwitchLatestSubscriberPayloadError";
  }
}
/** Select once from an authenticated channel.subscribe body and its original envelope. */
export function projectTwitchLatestSubscriber(
  value: unknown,
  context: Pick<
    TwitchLatestSubscriberObservation,
    "accountId" | "messageId" | "messageTimestamp"
  >,
): TwitchLatestSubscriberProjection {
  try {
    const payload = Schema.decodeUnknownSync(wire)(value);
    if (payload.broadcaster_user_id !== context.accountId) throw Error();
    const observation = Schema.decodeUnknownSync(
      TwitchLatestSubscriberObservationSchema,
    )({
      ...context,
      userId: payload.user_id,
      userLogin: payload.user_login,
      userName: payload.user_name,
      tier: payload.tier,
      isGift: payload.is_gift,
    });
    return Object.freeze({
      payload: Object.freeze(payload),
      observation: Object.freeze(observation),
    });
  } catch {
    throw new TwitchLatestSubscriberPayloadError();
  }
}

export const isTwitchSubscriptionActivity = (type: string) =>
  type === "channel.subscription.message" ||
  type === "channel.subscription.gift";
