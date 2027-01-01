import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import type { AutomationInput } from "@stream3/contracts";
import { makeObservedUsers } from "../observed-users.ts";
import { joystickCounts } from "./schema.ts";
import { projectJoystickTip } from "./joystick-tips.ts";

const metrics = new Set([
  "viewer_count_updated",
  "follower_count_updated",
  "subscriber_count_updated",
]);

/** Receipt, baselines, roster, item credits and event projections use one
 * transaction. A replay cannot advance a baseline or erase the next delta. */
export function joystickProjection(orm: EffectSQLiteNodeDatabase) {
  const viewers = makeObservedUsers(orm, "joysticktv", {
    accounts: 100,
    users: 50000,
  });
  return Effect.fn(function* (input: AutomationInput, observedAt: number) {
    const metric = input.event;
    if (
      metric === "joysticktv.connected" ||
      metric === "joysticktv.disconnected" ||
      metric === "stream_started" ||
      metric === "stream_ending"
    ) {
      yield* orm.delete(joystickCounts);
      return [input];
    }
    const {
      account_id: channelId,
      event_id: eventId,
      occurred_at: timestamp,
      count,
      viewer_id: viewerId,
      username,
      nickname,
      is_subscriber: subscriber,
    } = input.fields;
    if (
      typeof channelId !== "string" ||
      !channelId ||
      typeof eventId !== "string" ||
      input.id !== JSON.stringify(["joysticktv", channelId, eventId])
    )
      return [input];
    if (metrics.has(metric)) {
      const time = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
      const where = eq(joystickCounts.metric, metric);
      const fields = { ...input.fields, has_previous: false };
      if (
        typeof count !== "number" ||
        !Number.isSafeInteger(count) ||
        count < 0 ||
        !Number.isFinite(time)
      ) {
        yield* orm.delete(joystickCounts).where(where);
        return [{ ...input, fields }];
      }
      const prior = yield* orm.select().from(joystickCounts).where(where).get();
      if (prior?.channelId === channelId) {
        // Late observations have no reliable predecessor. Keep the high-water mark.
        if (prior.observedAt > time) return [{ ...input, fields }];
        Object.assign(fields, {
          has_previous: true,
          previous_count: prior.value,
          delta: count - prior.value,
        });
      }
      const row = { metric, channelId, value: count, observedAt: time };
      yield* orm
        .insert(joystickCounts)
        .values(row)
        .onConflictDoUpdate({ target: joystickCounts.metric, set: row });
      return [{ ...input, fields }];
    }
    if (typeof viewerId === "string" && viewerId && input.userId === viewerId) {
      yield* viewers.observe(
        channelId,
        {
          platform: "joysticktv",
          id: viewerId,
          ...(typeof username === "string" ? { login: username } : {}),
          ...(typeof nickname === "string" ? { name: nickname } : {}),
          ...(typeof subscriber === "boolean"
            ? { isSubscribed: subscriber }
            : {}),
        },
        observedAt,
      );
    }
    return metric === "tipped"
      ? yield* projectJoystickTip(orm, input)
      : [input];
  });
}
