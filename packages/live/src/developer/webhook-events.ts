import { createHash } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  developerEventDefinitions,
  webhookShareFields,
  type Activity,
  type CustomEventDefinition,
  type PlatformEvent,
} from "@stream3/contracts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import { pluginWebhooks } from "../plugins/schema.ts";
import { appendDeveloperEvent } from "./events.ts";
import type { SupporterAdmission } from "./supporter-events.ts";

type WebhookAdmission = {
  kind: "custom-webhook";
  sourceId: string;
  revision: number;
};
export type MetricPublisher = (WebhookAdmission | SupporterAdmission) & {
  isCurrent?: () => boolean;
};

// Called only from the authenticated webhook path, in the receipt transaction.
// Consume the same mapped activity as Studio. Never walk the raw payload.
export const appendDeveloperWebhookEvent = (
  db: EffectSQLiteNodeDatabase,
  input: PlatformEvent,
  publisher: WebhookAdmission,
  declaration: CustomEventDefinition | undefined,
  normalized: Partial<Activity> | undefined,
) =>
  Effect.gen(function* () {
    if (
      input.test ||
      !normalized ||
      !declaration?.share?.length ||
      declaration.type !== input.type ||
      declaration.intake === "chat"
    )
      return;
    const { sourceId, revision } = publisher;
    const current = yield* db
      .select({ id: pluginWebhooks.id })
      .from(pluginWebhooks)
      .where(
        and(
          eq(pluginWebhooks.id, sourceId),
          eq(pluginWebhooks.revision, revision),
          eq(pluginWebhooks.provider, "generic"),
          eq(pluginWebhooks.enabled, true),
          isNotNull(pluginWebhooks.secretRef),
        ),
      )
      .get();
    if (!current || sourceId !== input.sourceId)
      throw new AutomationInputAdmissionError(
        "superseded",
        "The webhook changed before event admission.",
      );
    const selected = declaration.share;
    const shared = Object.fromEntries(
      webhookShareFields.flatMap((key) =>
        selected.includes(key) &&
        declaration.mapping[key] &&
        normalized[key] !== undefined
          ? [[key, normalized[key]]]
          : [],
      ),
    );
    if (!Object.keys(shared).length) return;
    const event = "webhook:custom" as const;
    const resource = { type: "webhook", sourceId, name: input.type } as const;
    const fields = yield* Schema.decodeUnknownEffect(
      developerEventDefinitions[event].payload,
    )({
      source_id: sourceId,
      name: input.type,
      shared,
    }).pipe(
      Effect.mapError(
        () =>
          new AutomationInputAdmissionError(
            "invalid",
            "Invalid mapped webhook fields.",
          ),
      ),
    );
    yield* appendDeveloperEvent(db, {
      type: "automation.event",
      version: 1,
      id: createHash("sha256")
        .update(JSON.stringify([event, resource, input.id]))
        .digest("hex"),
      occurredAt: input.observedAt,
      data: { event, resource, fields },
    });
  });
