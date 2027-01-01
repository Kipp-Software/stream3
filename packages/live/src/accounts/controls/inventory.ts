import { randomUUID } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  broadcastPageSize,
  providerInstantNanoseconds,
  rewardPageSize,
  TwitchRosterPageSchema,
  RewardInventoryPageSchema,
  YoutubeBroadcastPageSchema,
  twitchSharedChatEnrichmentScopes,
  youtubeSupportReadScopes,
  type AccountProvider,
  type AudienceCatalog,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type YoutubeBroadcastMonitoringStatus,
} from "@stream3/contracts";
import { readTwitchRosterPage } from "@stream3/providers/twitch-chatters";
import { OperationError } from "@stream3/workflows/errors";
import { resolveViewer } from "../viewer-target.ts";
import { readAudience } from "../audience.ts";
import { readKickRewards } from "../kick-rewards.ts";
import type { AccountOperation, AccountView } from "./authority.ts";

type Query = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "viewer-resolve"
      | "twitch-roster-list"
      | "reward-list"
      | "youtube-broadcasts-list";
  }
>;
type Rewards = Extract<AudienceCatalog, { section: "rewards" }>;
type Broadcasts = Pick<
  YoutubeBroadcastMonitoringStatus,
  "monitored" | "revision" | "autoMonitorLive" | "updatedAt" | "health"
>;
/** Pick from the complete monitored selection. A partial set of dates cannot establish order. */
export function latestMonitoredBroadcast({
  health,
  monitored,
}: Pick<Broadcasts, "health" | "monitored">) {
  if (health !== "ready") return null;
  let latest: { id: string; at: number } | undefined;
  for (const { id, monitoredAt } of monitored) {
    if (monitoredAt === undefined) return null;
    if (
      !latest ||
      monitoredAt > latest.at ||
      (monitoredAt === latest.at && id < latest.id)
    )
      latest = { id, at: monitoredAt };
  }
  return latest?.id ?? null;
}
export function latestPublishedBroadcast({
  health,
  monitored,
}: Pick<Broadcasts, "health" | "monitored">) {
  if (health !== "ready") return null;
  let latest: { id: string; at: bigint } | undefined;
  for (const { id, publishedAt } of monitored) {
    if (!publishedAt) return null;
    const at = providerInstantNanoseconds(publishedAt);
    if (!latest || at > latest.at || (at === latest.at && id < latest.id))
      latest = { id, at };
  }
  return latest?.id ?? null;
}
type Page =
  | { type: "twitch-roster-list"; after: string }
  | { type: "reward-list"; snapshot: Rewards; offset: number }
  | { type: "youtube-broadcasts-list"; snapshot: Broadcasts; offset: number };
type Cursor = { key: string; expires: number; page: Page };
const failure = (message: string) => new OperationError("failure", message);
const restart = () =>
  failure(
    "The inventory page expired or the selection changed. Start again without a cursor.",
  );

function scopes(op: Query) {
  switch (op.type) {
    case "viewer-resolve":
      return op.provider === "kick"
        ? (["channel:read"] as const)
        : op.provider === "youtube"
          ? youtubeSupportReadScopes
          : undefined;
    case "twitch-roster-list":
      return twitchSharedChatEnrichmentScopes[op.role === "moderator" ? 0 : 1];
    case "reward-list":
      return op.provider === "twitch"
        ? (["channel:read:redemptions", "channel:manage:redemptions"] as const)
        : (["channel:rewards:read", "channel:rewards:write"] as const);
    case "youtube-broadcasts-list":
      return youtubeSupportReadScopes;
  }
}

/** Only explicit continuation reads share a bounded snapshot. Fresh first pages
 * always consult the provider or monitoring owner. Every page checks live grants. */
export class AccountInventory {
  private readonly pages = new Map<string, Cursor>();
  constructor(
    private readonly account: (provider: AccountProvider) => AccountView,
    private readonly run: AccountOperation,
    private readonly monitoring: () => Promise<YoutubeBroadcastMonitoringStatus>,
    private readonly now: () => number = Date.now,
  ) {}

  read(input: Query, signal?: AbortSignal): Promise<AutomationPlatformResult> {
    const op = { ...input };
    const { accountId, provider } = op;
    const owner = this.account(provider);
    const generation = owner.generation;
    const clientId = owner.authorization.session?.clientId;
    const current = () =>
      owner.generation === generation &&
      owner.lifecycle === "open" &&
      owner.authorization.session?.accountId === accountId &&
      owner.authorization.session.clientId === clientId;
    return this.run<AutomationPlatformResult>({
      provider,
      effect: "read",
      signal,
      expectedReadStatus: 200,
      capturedCurrent: current,
      requiredScopes: scopes(op),
      failure: (_state, error) => {
        if (error instanceof OperationError) throw error;
        if (op.type === "viewer-resolve")
          throw failure(
            "Could not verify one matching viewer. Check the provider, account permissions and exact viewer identity.",
          );
        throw failure(
          "Could not read the selected inventory. Check the connected account, permissions and provider response.",
        );
      },
      execute: async (account, request, check) => {
        check();
        if (account.accountId !== accountId || !current())
          throw failure("Choose the connected account ID.");
        if (op.type === "viewer-resolve") {
          const target = await resolveViewer(op, request, check);
          if (!current())
            throw failure("Account changed during viewer lookup.");
          return fields(target);
        }
        const key = JSON.stringify([
          provider,
          accountId,
          clientId,
          generation,
          [...account.scopes].sort(),
          op.type,
          op.type === "twitch-roster-list" ? op.role : null,
        ]);
        const now = this.now();
        for (const [token, entry] of this.pages)
          if (entry.expires <= now) this.pages.delete(token);
        const previous = op.cursor ? this.pages.get(op.cursor) : undefined;
        if (op.cursor && previous?.key !== key) throw restart();
        const page = previous?.page;
        const more = (continuation: Page) => {
          check();
          if (previous && previous.expires <= this.now()) throw restart();
          if (this.pages.size >= 128)
            this.pages.delete(this.pages.keys().next().value!);
          const token = randomUUID();
          this.pages.set(token, {
            key,
            expires: previous?.expires ?? this.now() + 120_000,
            page: continuation,
          });
          return token;
        };
        switch (op.type) {
          case "twitch-roster-list": {
            if (page && page.type !== op.type) throw restart();
            const { users, after } = await readTwitchRosterPage(
              accountId,
              op.role,
              page?.after,
              request,
              check,
            );
            return fields(
              Schema.decodeUnknownSync(TwitchRosterPageSchema)({
                accountId,
                role: op.role,
                users,
                nextCursor: after ? more({ type: op.type, after }) : null,
              }),
            );
          }
          case "reward-list": {
            if (page && page.type !== op.type) throw restart();
            const snapshot =
              page?.snapshot ??
              (provider === "twitch"
                ? await readAudience(
                    account,
                    { provider, section: "rewards" },
                    request,
                  )
                : await readKickRewards(
                    account,
                    { provider: "kick", section: "rewards" },
                    request,
                  ));
            check();
            if (
              snapshot.section !== "rewards" ||
              snapshot.provider !== provider
            )
              throw failure(
                "The reward catalog did not match the selected account.",
              );
            if (
              !page &&
              Buffer.byteLength(JSON.stringify(snapshot.data)) > 128 * 1024
            )
              throw failure("The reward catalog exceeds its size limit.");
            const offset = page?.offset ?? 0;
            const end = offset + rewardPageSize;
            return fields(
              Schema.decodeUnknownSync(RewardInventoryPageSchema)({
                accountId,
                provider,
                canManage: snapshot.canManage,
                total: snapshot.data.length,
                rewards: snapshot.data.slice(offset, end),
                nextCursor:
                  end < snapshot.data.length
                    ? more({ type: op.type, snapshot, offset: end })
                    : null,
              }),
            );
          }
          case "youtube-broadcasts-list": {
            if (page && page.type !== op.type) throw restart();
            const status = await this.monitoring();
            check();
            if (!status.connected || status.accountId !== accountId)
              throw failure("YouTube broadcast monitoring is unavailable.");
            if (page && page.snapshot.revision !== status.revision)
              throw restart();
            const { revision, health, updatedAt, autoMonitorLive, monitored } =
              page?.snapshot ?? status;
            const offset = page?.offset ?? 0;
            const end = offset + broadcastPageSize;
            return fields(
              Schema.decodeUnknownSync(YoutubeBroadcastPageSchema)({
                accountId,
                revision,
                health,
                updatedAt,
                autoMonitorLive,
                total: monitored.length,
                latestMonitoredId: latestMonitoredBroadcast({
                  health,
                  monitored,
                }),
                latestPublishedId: latestPublishedBroadcast({
                  health,
                  monitored,
                }),
                broadcasts: monitored.slice(offset, end),
                nextCursor:
                  end < monitored.length
                    ? more({
                        type: op.type,
                        snapshot: {
                          revision,
                          health,
                          updatedAt,
                          autoMonitorLive,
                          monitored,
                        },
                        offset: end,
                      })
                    : null,
              }),
            );
          }
        }
      },
    });
  }
}
const fields = Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema);
