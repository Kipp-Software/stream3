import {
  applyChatPacket,
  type ChatMessage,
  type ChatWindowPacket,
} from "@stream3/contracts";

// Feed messages and decorated variants are immutable; edits replace the message object.
// Share fingerprints across subscribers without keeping expired messages alive.
const fingerprints = new WeakMap<object, string>();
function fingerprint(message: object) {
  let value = fingerprints.get(message);
  if (value === undefined) {
    value = JSON.stringify(message);
    fingerprints.set(message, value);
  }
  return value;
}

/** Per-subscriber state is bounded to the currently delivered window, not session history. */
export class ChatStreamDiff<
  Row extends { id: string; timestamp: number } = ChatMessage,
> {
  constructor(private readonly limit = 200) {}
  private messages: Row[] = [];
  private previous?: Map<string, string>;
  next(messages: Row[]): ChatWindowPacket<Row> | undefined {
    if (
      this.previous &&
      messages.length === this.messages.length &&
      messages.every((message, index) => message === this.messages[index])
    )
      return;
    const next = new Map(
      messages.map((message) => [message.id, fingerprint(message)]),
    );
    const previous = this.previous;
    const previousMessages = this.messages;
    this.previous = next;
    this.messages = messages;
    if (!previous) return { type: "snapshot", messages };
    const upsert = messages.filter(
      (message) => previous.get(message.id) !== next.get(message.id),
    );
    const remove = [...previous.keys()].filter((id) => !next.has(id));
    if (
      !upsert.length &&
      !remove.length &&
      previousMessages.every(
        (message, index) => message.id === messages[index]?.id,
      )
    )
      return;
    const packet: ChatWindowPacket<Row> = { type: "delta", upsert, remove };
    const predicted = applyChatPacket(previousMessages, packet, this.limit);
    // Equal timestamps and deletion backfills need explicit order, without repeating message bodies.
    if (predicted.some((message, index) => message.id !== messages[index]?.id))
      packet.order = messages.map((message) => message.id);
    if (upsert.length || remove.length || packet.order) return packet;
  }
}
