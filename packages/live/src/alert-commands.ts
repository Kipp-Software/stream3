import * as Effect from "effect/Effect";
import { workflow, type Workflow } from "@stream3/workflows";
import { randomUUID } from "node:crypto";
import {
  alertsForPlatform,
  alertTestActivity,
  matchesAlert,
  unreachable,
  type Activity,
  type ApiInput,
  type Snapshot,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { ActivityJournal } from "./activity-journal.ts";
import type { alertQueue } from "./alert-queue.ts";

/** Alert control operates on the live queue and confirmed publications only. */
export function alertCommands({
  playback,
  events,
  overlays,
  wake,
}: {
  playback: ReturnType<typeof alertQueue>;
  events: ActivityJournal;
  overlays: () => Workflow<
    readonly Pick<Snapshot["overlays"][number], "id" | "publishedAlerts">[]
  >;
  wake: () => void;
}) {
  const emit = Effect.fn(function* (
    activity: Omit<Activity, "id" | "createdAt" | "test">,
  ) {
    return yield* events.append({
      ...activity,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      test: true,
    });
  }, workflow);
  return {
    execute: Effect.fn(function* (
      body: ApiInput<"/api/live/alerts">,
      metrics: Snapshot["metrics"],
    ) {
      if (body.action === "pause") {
        yield* playback.pause(body.paused);
        wake();
      } else if (body.action === "clear") {
        yield* playback.clear();
        wake();
      } else if (body.action === "replay") {
        const event = events.recent.find(
          (a) => a.id === body.id && a.type !== "system",
        );
        if (!event)
          return yield* Effect.fail(
            new RequestError("This alert is no longer available."),
          );
        if (
          !(yield* overlays()).some(
            (overlay) =>
              (!event.targetOverlayId ||
                overlay.id === event.targetOverlayId) &&
              overlay.publishedAlerts.some(
                (filter) =>
                  (!event.targetLayerId ||
                    event.targetLayerId === filter.layerId) &&
                  matchesAlert(event, filter),
              ),
          )
        )
          return yield* Effect.fail(
            new RequestError("No published alert layer matches this event."),
          );
        yield* emit({
          ...event,
          origin: "replay",
          originalEventId: event.originalEventId ?? event.id,
        });
      } else if (body.action === "test") {
        if (body.type === "threshold") {
          const overlay = (yield* overlays()).find(
            (overlay) => overlay.id === body.overlayId,
          );
          const filter = overlay?.publishedAlerts.find(
            (filter) => filter.layerId === body.layerId && filter.threshold,
          );
          if (!filter?.threshold)
            return yield* Effect.fail(
              new RequestError("Choose a published threshold layer."),
            );
          yield* emit({
            ...alertTestActivity(
              {
                event: "threshold",
                threshold: filter.threshold,
              },
              body.fields ?? {},
              metrics,
            ),
            targetOverlayId: overlay!.id,
            targetLayerId: filter.layerId,
            detail: "Test threshold",
          });
          return {
            ok: true as const,
          };
        }
        const platform = body.platform;
        // Samples are local events, so testing never requires a provider session.
        if (!platform)
          return yield* Effect.fail(
            new RequestError("Choose a supported alert platform."),
          );
        if (
          !body.type ||
          body.type === "all" ||
          (!alertsForPlatform(platform).includes(body.type) &&
            !(body.type === "custom" && platform === "custom"))
        )
          return yield* Effect.fail(
            new RequestError("Choose a supported alert type."),
          );
        const sample = alertTestActivity(
          {
            event: body.type,
            platform,
            tier: body.tier,
            sourceId: body.sourceId,
            eventType: body.eventType,
          },
          body.fields ?? {},
          metrics,
        );
        yield* emit({
          ...sample,
          detail:
            sample.type === "custom"
              ? sample.detail
              : `Test ${body.type.replaceAll("_", " ")}`,
        });
      } else return unreachable(body);
      return {
        ok: true as const,
      };
    }, workflow),
  };
}
