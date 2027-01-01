import {
  chatTextError,
  liveCapabilities,
  platformNames,
  type AccountConnection,
  type AccountProvider,
} from "@stream3/contracts";

export function chatTargetError(
  account: AccountConnection | undefined,
): string | null {
  if (!account || account.status !== "connected")
    return "Reconnect this account to send messages.";
  if (!liveCapabilities(account).send)
    return `Reconnect ${platformNames[account.provider]} to allow sending.`;
  if (account.provider === "youtube" && account.events === "waiting")
    return "YouTube needs an active live chat.";
  return null;
}

/** One attempt per selected provider; acknowledgements stay separate on partial failure. */
export async function sendChatSelection(
  providers: readonly AccountProvider[],
  text: string,
  send: (provider: AccountProvider, text: string) => Promise<unknown>,
) {
  const targets = [...new Set(providers)];
  if (!targets.length) throw new Error("Select at least one chat.");
  for (const provider of targets) {
    const error = chatTextError(provider, text);
    if (error) throw new Error(`${platformNames[provider]}: ${error}`);
  }
  return Promise.all(
    targets.map(async (provider) => {
      try {
        await send(provider, text);
        return { provider, sent: true as const };
      } catch (error) {
        return {
          provider,
          sent: false as const,
          error:
            error instanceof Error
              ? error.message
              : "Delivery was not confirmed.",
        };
      }
    }),
  );
}
