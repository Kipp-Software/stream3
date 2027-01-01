import { createHash } from "node:crypto";
import { and, count, eq, inArray, like, lt } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  YoutubeModerationIdentitySchema,
  providerInstantNanoseconds,
  youtubeNewSubscriberEvent,
  youtubeSubscriberAnchorKey,
  type AutomationInput,
} from "@stream3/contracts";
import type {
  YoutubeSubscriberFrame,
  YoutubeSubscriberItem,
} from "@stream3/providers/youtube-subscribers";
import { workflow } from "@stream3/workflows";
import { AutomationInputAdmissionError } from "./activity-journal.ts";
import type { EventResources } from "./event-resources.ts";
import type {
  YoutubeSubscriberAuthority,
  YoutubeSubscriberSummary,
} from "./accounts/youtube-subscribers.ts";
import {
  metricReceipts,
  youtubeSubscriberAccounts,
  youtubeSubscriberReceiptPrefix,
} from "./event-schema.ts";

export const youtubeSubscriberOwnerLimits = {
  accounts: 32,
  receipts: 100000,
  retentionMs: 30 * 86400000,
} as const;
export type YoutubeSubscriberState = {
  readonly accountId: string;
  readonly activationCutoff: number;
  readonly lastAcceptedAt: number;
  readonly lastScanCount: number;
  readonly lastNewCount: number;
  readonly lastAmbiguousCount: number;
  readonly lastFrame: {
    readonly id: string;
    readonly fingerprint: string;
    readonly observedAt: number;
  };
  /** Only the bounded last returned feed, not an ever-growing historical subscriber inventory. */
  readonly lastSeen: readonly string[];
};
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const nanoseconds = (milliseconds: number) => BigInt(milliseconds) * 1000000n;
const emptySummary: YoutubeSubscriberSummary = {
  activationCutoff: null,
  lastAcceptedAt: null,
  lastScanCount: null,
  lastNewCount: null,
  lastAmbiguousCount: null,
};
const summary = (state: YoutubeSubscriberState): YoutubeSubscriberSummary => ({
  activationCutoff: state.activationCutoff,
  lastAcceptedAt: state.lastAcceptedAt,
  lastScanCount: state.lastScanCount,
  lastNewCount: state.lastNewCount,
  lastAmbiguousCount: state.lastAmbiguousCount,
});
export function readYoutubeSubscriberSummary(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
) {
  return workflow(
    Effect.gen(function* () {
      const row = yield* db
        .select()
        .from(youtubeSubscriberAccounts)
        .where(eq(youtubeSubscriberAccounts.accountId, accountId))
        .get();
      return row ? summary(row.json) : emptySummary;
    }),
  );
}
function origin(item: YoutubeSubscriberItem) {
  const instant = providerInstantNanoseconds(item.anchor.publishedAt);
  return {
    instant,
    // A changed creation time is a distinct observed creation; actor changes at the same resource/time conflict.
    id: `${youtubeSubscriberReceiptPrefix}${hash([item.anchor.accountId, item.anchor.subscriptionId, instant.toString()])}`,
    fingerprint: `${youtubeSubscriberReceiptPrefix}${hash(youtubeSubscriberAnchorKey(item.anchor))}`,
    seen: hash(youtubeSubscriberAnchorKey(item.anchor)),
  };
}
function input(item: YoutubeSubscriberItem, id: string): AutomationInput {
  const fields = item.fields,
    anchor = item.anchor;
  if (
    fields.account_id !== anchor.accountId ||
    fields.subscription_id !== anchor.subscriptionId ||
    fields.userId !== anchor.subscriberId ||
    fields.publishedAt !== anchor.publishedAt
  )
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube subscriber fields do not match the captured subscription creation.",
    );
  return Schema.decodeUnknownSync(AutomationInputSchema)({
    id,
    type: "event",
    source: "youtube",
    event: youtubeNewSubscriberEvent,
    userId: anchor.subscriberId,
    fields,
  });
}
/** The existing journal transaction owns creation proof, baseline and source intents atomically. */
export function admitYoutubeSubscribers(
  store: EventResources,
  frame: YoutubeSubscriberFrame,
  authority: YoutubeSubscriberAuthority,
  now: () => number = Date.now,
) {
  return Effect.suspend(() => {
    let changed = false;
    const current = () => {
      if (!authority.isCurrent())
        throw new AutomationInputAdmissionError(
          "superseded",
          "YouTube subscriber observer changed before admission.",
        );
    };
    return store.events.transaction(
      (draft) =>
        workflow(
          Effect.gen(function* () {
            if (
              frame.accountId !== authority.accountId ||
              !Schema.is(YoutubeModerationIdentitySchema)(frame.accountId) ||
              !Schema.is(Schema.String.check(Schema.isUUID()))(frame.id) ||
              !Number.isSafeInteger(frame.observedAt) ||
              frame.observedAt < 0 ||
              frame.coverage !== "limited" ||
              frame.items.length > 1600 ||
              !Number.isSafeInteger(frame.pages) ||
              frame.pages < 1 ||
              frame.pages > 32
            )
              throw new AutomationInputAdmissionError(
                "invalid",
                "YouTube subscriber scan does not match the captured channel and collection bounds.",
              );
            const db = store.orm;
            const state = (yield* db
              .select()
              .from(youtubeSubscriberAccounts)
              .where(eq(youtubeSubscriberAccounts.accountId, frame.accountId))
              .get())?.json;
            const fingerprint = hash(frame);
            if (state?.lastFrame.id === frame.id) {
              if (state.lastFrame.fingerprint !== fingerprint)
                throw new AutomationInputAdmissionError(
                  "identity-conflict",
                  "A retained YouTube subscriber scan ID has changed content.",
                );
              return { duplicate: true };
            }
            const selected = frame.items.map((item) => {
              if (
                item.anchor.accountId !== frame.accountId ||
                item.fields.observed_at !== frame.observedAt
              )
                throw new AutomationInputAdmissionError(
                  "invalid",
                  "YouTube subscriber creation has a foreign channel or observation time.",
                );
              return { item, ...origin(item) };
            });
            if (
              new Set(selected.map((item) => item.id)).size !== selected.length
            )
              throw new AutomationInputAdmissionError(
                "identity-conflict",
                "YouTube subscriber scan contains duplicate creation identities.",
              );
            const known = new Set<string>();
            const proofs = new Map<string, string | null>();
            for (let offset = 0; offset < selected.length; offset += 200) {
              const found = yield* db
                .select({
                  id: metricReceipts.id,
                  fingerprint: metricReceipts.fingerprint,
                })
                .from(metricReceipts)
                .where(
                  and(
                    eq(metricReceipts.source, "youtube"),
                    inArray(
                      metricReceipts.id,
                      selected
                        .slice(offset, offset + 200)
                        .map((value) => value.id),
                    ),
                  ),
                );
              for (const proof of found)
                proofs.set(proof.id, proof.fingerprint);
            }
            for (const selectedItem of selected) {
              if (!proofs.has(selectedItem.id)) continue;
              if (proofs.get(selectedItem.id) !== selectedItem.fingerprint)
                throw new AutomationInputAdmissionError(
                  "identity-conflict",
                  "Retained YouTube subscription creation proof conflicts with this subscriber.",
                );
              known.add(selectedItem.id);
            }
            // Accepted creations acknowledge after retirement; suppressed historical rows need no new effects.
            if (!authority.isCurrent()) {
              if (
                state &&
                selected.every(
                  (value) =>
                    known.has(value.id) ||
                    value.instant < nanoseconds(state.activationCutoff),
                )
              )
                return { duplicate: true };
              current();
            }
            const clock = now();
            if (
              !Number.isSafeInteger(clock) ||
              clock < 0 ||
              !Number.isSafeInteger(authority.startedAt) ||
              authority.startedAt < 0 ||
              frame.observedAt < authority.startedAt ||
              frame.observedAt > clock + 30000 ||
              frame.observedAt <
                clock - youtubeSubscriberOwnerLimits.retentionMs
            )
              throw new AutomationInputAdmissionError(
                "expired",
                "YouTube subscriber scan is outside its retained admission window. Disable and re-enable the trigger to discard an unaccepted scan.",
              );
            if (state && frame.observedAt < state.lastFrame.observedAt)
              throw new AutomationInputAdmissionError(
                "expired",
                "YouTube subscriber observation clock moved backwards. The previous checkpoint is retained.",
              );
            if (
              !state &&
              (yield* db
                .select({ n: count() })
                .from(youtubeSubscriberAccounts)
                .get())!.n >= youtubeSubscriberOwnerLimits.accounts
            )
              throw new AutomationInputAdmissionError(
                "capacity",
                "YouTube subscriber tracking supports 32 channels per installation. Use a previously tracked channel; existing checkpoints are retained.",
              );
            const cutoff = state
              ? authority.rebase
                ? Math.max(state.activationCutoff, authority.startedAt)
                : state.activationCutoff
              : authority.startedAt;
            const previous = new Set(state?.lastSeen ?? []);
            let ambiguous = 0;
            const fresh = selected
              .filter((value) => {
                if (known.has(value.id)) return false;
                if (
                  value.instant < nanoseconds(cutoff) ||
                  value.instant <
                    nanoseconds(
                      clock - youtubeSubscriberOwnerLimits.retentionMs,
                    )
                ) {
                  if (state && !previous.has(value.seen)) ambiguous++;
                  return false;
                }
                if (value.instant > nanoseconds(frame.observedAt + 30000))
                  throw new AutomationInputAdmissionError(
                    "invalid",
                    "YouTube returned a subscription creation beyond the allowed clock skew.",
                  );
                return true;
              })
              .sort((a, b) =>
                a.instant < b.instant
                  ? -1
                  : a.instant > b.instant
                    ? 1
                    : a.id < b.id
                      ? -1
                      : a.id > b.id
                        ? 1
                        : 0,
              );
            if (fresh.length) {
              const owned = and(
                eq(metricReceipts.source, "youtube"),
                like(
                  metricReceipts.fingerprint,
                  `${youtubeSubscriberReceiptPrefix}%`,
                ),
              );
              yield* db
                .delete(metricReceipts)
                .where(
                  and(
                    owned,
                    lt(
                      metricReceipts.received,
                      clock - youtubeSubscriberOwnerLimits.retentionMs,
                    ),
                  ),
                )
                .run();
              const n = (yield* db
                .select({ n: count() })
                .from(metricReceipts)
                .where(owned)
                .get())!.n;
              if (n + fresh.length > youtubeSubscriberOwnerLimits.receipts)
                throw new AutomationInputAdmissionError(
                  "capacity",
                  "YouTube subscriber creation proof reached 100000 retained origins. Disable this trigger or wait for thirty-day proof expiry; eligible proof is never evicted.",
                );
              yield* db
                .insert(metricReceipts)
                .values(
                  fresh.map((value) => ({
                    source: "youtube",
                    id: value.id,
                    fingerprint: value.fingerprint,
                    received: Math.max(
                      clock,
                      frame.observedAt,
                      Number((value.instant + 999999n) / 1000000n),
                    ),
                  })),
                )
                .run();
              yield* draft.stageInputs(
                fresh.map((value) => input(value.item, value.id)),
              );
            }
            const updated: YoutubeSubscriberState = {
              accountId: frame.accountId,
              activationCutoff: cutoff,
              lastAcceptedAt: clock,
              lastScanCount: selected.length,
              lastNewCount: fresh.length,
              lastAmbiguousCount: ambiguous,
              lastFrame: {
                id: frame.id,
                fingerprint,
                observedAt: frame.observedAt,
              },
              lastSeen: selected.map((value) => value.seen),
            };
            yield* db
              .insert(youtubeSubscriberAccounts)
              .values({ accountId: frame.accountId, json: updated })
              .onConflictDoUpdate({
                target: youtubeSubscriberAccounts.accountId,
                set: { json: updated },
              })
              .run();
            changed = true;
            return { duplicate: false };
          }),
        ),
      () => {
        if (changed) current();
      },
    );
  });
}
