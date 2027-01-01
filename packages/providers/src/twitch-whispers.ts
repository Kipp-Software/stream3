import * as Schema from "effect/Schema";
import { TwitchWhisperWireSchema } from "@stream3/contracts";
/** Receiving authority belongs to the recipient, independently of the sender. */
export function projectTwitchWhisper(value: unknown, accountId: string) {
  let wire;
  try {
    wire = Schema.decodeUnknownSync(TwitchWhisperWireSchema)(value);
  } catch {
    throw Error("Invalid Twitch Whisper notification.");
  }
  if (wire.to_user_id !== accountId)
    throw Error("Whisper recipient identity mismatch.");
  return {
    eventType: "user.whisper.message" as const,
    userId: wire.from_user_id,
    fields: {
      broadcaster_user_id: wire.to_user_id,
      from_user_id: wire.from_user_id,
      from_user_login: wire.from_user_login,
      from_user_name: wire.from_user_name,
      to_user_id: wire.to_user_id,
      to_user_login: wire.to_user_login,
      to_user_name: wire.to_user_name,
      whisper_id: wire.whisper_id,
      whisperText: wire.whisper.text,
      user: wire.from_user_name,
      userName: wire.from_user_login,
      userId: wire.from_user_id,
      userType: "twitch",
    },
  };
}
