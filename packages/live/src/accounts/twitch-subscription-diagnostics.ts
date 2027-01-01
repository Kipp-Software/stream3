import * as Schema from "effect/Schema";
import type { TwitchSubscriptionInventory } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

const text = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
const pageSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: text,
      type: text,
      status: text,
      transport: Schema.Struct({
        method: text,
        session_id: Schema.optional(text),
      }),
    }),
  ).check(Schema.isMaxLength(100)),
  pagination: Schema.optional(
    Schema.Struct({
      cursor: Schema.optional(Schema.String.check(Schema.isMaxLength(2048))),
    }),
  ),
});
/** Operator-only observation. Never changes subscriptions, including other sessions. */
export async function readTwitchSubscriptionInventory(
  request: (url: string) => Promise<unknown>,
  sessionId: string,
  isCurrent: () => boolean,
): Promise<TwitchSubscriptionInventory> {
  const subscriptions: Array<
    Extract<
      TwitchSubscriptionInventory,
      { status: "ready" }
    >["subscriptions"][number]
  > = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  const check = () => {
    if (!isCurrent())
      throw new RequestError(
        "EventSub session changed while reading subscription diagnostics. Refresh diagnostics.",
        409,
      );
  };
  for (let page = 0; page < 2; page++) {
    check();
    const query = new URLSearchParams({
      first: "100",
      ...(cursor ? { after: cursor } : {}),
    });
    const response = await request(
      `https://api.twitch.tv/helix/eventsub/subscriptions?${query}`,
    );
    check();
    let decoded: typeof pageSchema.Type;
    try {
      decoded = Schema.decodeUnknownSync(pageSchema)(response);
    } catch {
      throw new RequestError(
        "Twitch returned invalid subscription diagnostics.",
        502,
      );
    }
    for (const row of decoded.data) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      subscriptions.push({
        id: row.id,
        type: row.type,
        status: row.status,
        transport: row.transport.method,
        ownership:
          row.transport.method !== "websocket"
            ? "other-transport"
            : !row.transport.session_id
              ? "unknown"
              : row.transport.session_id === sessionId
                ? "current-session"
                : "other-session",
      });
    }
    cursor = decoded.pagination?.cursor || undefined;
    if (!cursor) break;
  }
  check();
  return {
    status: "ready",
    observedAt: Date.now(),
    sessionId,
    complete: !cursor,
    subscriptions,
  };
}
