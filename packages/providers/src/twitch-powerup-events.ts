import * as Schema from "effect/Schema";
import {
  TwitchBitsUseCommonSchema,
  TwitchBuiltInPowerUpEventWireSchema,
  twitchBitsUseTypes,
  type Activity,
} from "@stream3/contracts";
export const isTwitchBitsUseType = (
  value: string,
): value is (typeof twitchBitsUseTypes)[number] =>
  twitchBitsUseTypes.some((type) => type === value);
export type TwitchBitsUseProjection =
  | { kind: "ignored"; channelId: string }
  | { kind: "selected"; activity: Partial<Activity> & { type: "power_up" } };
export function projectTwitchBitsUse(
  payload: unknown,
  observedAt: number,
): TwitchBitsUseProjection {
  const common = Schema.decodeUnknownSync(TwitchBitsUseCommonSchema)(payload);
  if (!Number.isSafeInteger(observedAt))
    throw Error("Invalid Bits Use delivery time.");
  if (common.type !== "power_up")
    return { kind: "ignored", channelId: common.broadcaster_user_id };
  const wire = Schema.decodeUnknownSync(TwitchBuiltInPowerUpEventWireSchema)(
    payload,
  );
  return {
    kind: "selected",
    activity: {
      type: "power_up",
      actor: { provider: "twitch", userId: wire.user_id },
      name: wire.user_name,
      anonymous: false,
      quantity: wire.bits,
      unit: "bits",
      level: wire.power_up.type,
      ...(wire.message ? { message: wire.message.text } : {}),
      fields: {
        powerUpType: wire.power_up.type,
        bits: wire.bits,
        ...(wire.message ? { userInput: wire.message.text } : {}),
        ...(wire.power_up.emote
          ? {
              emoteId: wire.power_up.emote.id,
              emoteName: wire.power_up.emote.name,
            }
          : {}),
        ...(wire.power_up.message_effect_id !== undefined
          ? { messageEffectId: wire.power_up.message_effect_id }
          : {}),
      },
    },
  };
}
