import type { TwitchCommonUserFacts } from "@stream3/contracts";
export type MutableWhisperFacts = {
  -readonly [K in keyof TwitchCommonUserFacts]: TwitchCommonUserFacts[K];
};
export function unavailableWhisperFacts(): MutableWhisperFacts {
  return {
    user_groups_status: "unavailable",
    moderator_status: "unavailable",
    vip_status: "unavailable",
    subscription_status: "unavailable",
  };
}
