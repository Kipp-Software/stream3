/** Supported provider sets shared by schemas, audience queries, and operation strategies. */
const rewards = ["twitch", "kick"] as const;
export const pollProviders = { twitch: "twitch", youtube: "youtube" } as const;
const polls = Object.values(pollProviders);
const predictions = ["twitch"] as const;
export const audienceProviders = { rewards, polls, predictions } as const;
