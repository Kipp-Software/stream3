/** Positive send acknowledgements only. A miss never proves a message was external. */
export function makeKickChatContext(now = () => performance.now()) {
  const sent = new Map<
    string,
    {
      accountId: string;
      generation: number;
      text: string;
      senderId?: string;
      at: number;
      conflicted: boolean;
    }
  >();
  const ttl = 60000;
  function prune() {
    for (const [id, row] of sent) {
      if (now() - row.at < ttl) break;
      sent.delete(id);
    }
  }
  return {
    acknowledge(value: {
      messageId: string;
      accountId: string;
      generation: number;
      text: string;
      senderId?: string;
    }) {
      prune();
      const prior = sent.get(value.messageId);
      if (prior) {
        if (
          prior.accountId !== value.accountId ||
          prior.generation !== value.generation ||
          prior.text !== value.text ||
          prior.senderId !== value.senderId
        )
          prior.conflicted = true;
        return;
      }
      // Sends already obey the provider's 2048-byte bound; total storage is bounded.
      if (sent.size >= 1024) return;
      sent.set(value.messageId, { ...value, at: now(), conflicted: false });
    },
    matches(value: {
      messageId: string;
      accountId: string;
      generation: number;
      text: string;
      senderId: string;
    }) {
      prune();
      const row = sent.get(value.messageId);
      return (
        !!row &&
        !row.conflicted &&
        row.accountId === value.accountId &&
        row.generation === value.generation &&
        row.text === value.text &&
        (row.senderId === undefined || row.senderId === value.senderId)
      );
    },
    close() {
      sent.clear();
    },
  };
}
