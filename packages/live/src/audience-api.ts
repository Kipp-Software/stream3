import { sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import {
  decodeOutput,
  type ApiInput,
  type AccountConnection,
} from "@stream3/contracts";
import { workflow, type WorkflowError } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { effectApiRouter, type RouteHandlers } from "./api-router.ts";
import {
  audienceHistory,
  audienceTracking,
  getAudienceStats,
  getAudienceStatus,
  setAudienceTracking,
} from "./audience.ts";
import {
  adjustCurrency,
  currencyBalance,
  currencyReceipts,
  listCurrencies,
  refundCurrency,
  setCurrencyEnabled,
} from "./loyalty.ts";
import { commandExecutor } from "./operations.ts";

type Page = ApiInput<"/api/audience/dashboard">;
type Account = Pick<AccountConnection, "provider" | "accountId" | "status">;
const pageSize = 25;

// Names are display hints only. A channel's newest identities can be paged
// without sorting its entire history or calculating stats for unseen rows.
const members = (db: Db, { platform, accountId, cursor }: Page) =>
  Effect.gen(function* () {
    const rows = yield* db.all<{
      id: number;
      userId: string;
      name: string | null;
    }>(sql`
  select v.id,v.user_id as userId,coalesce(u.name,u.login) as name
  from audience_viewers v
  left join observed_known_users u on u.platform=v.platform and u.account_id=v.account_id and u.user_id=v.user_id
  where v.platform=${platform} and v.account_id=${accountId} and v.id<${cursor ?? Number.MAX_SAFE_INTEGER}
  order by v.id desc limit ${pageSize + 1}`);
    const page = rows.slice(0, pageSize);
    return {
      members: page.map(({ userId, name }) => ({ userId, name })),
      nextCursor: rows.length > pageSize ? page.at(-1)!.id : null,
    };
  });

export function audienceService(db: Db, accounts: () => readonly Account[]) {
  const execute = commandExecutor(db);
  const current = ({ platform, accountId }: Page) => {
    if (
      !accounts().some(
        (a) =>
          a.provider === platform &&
          a.accountId === accountId &&
          a.status === "connected",
      )
    )
      throw new RequestError(
        "Reconnect this channel and refresh audience history.",
        409,
      );
  };
  return effectApiRouter<WorkflowError>({
    "/api/audience/dashboard": (input) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            current(input);
            const status = yield* getAudienceStatus(db, input);
            const currencies = yield* listCurrencies(db, input);
            return { status, currencies, ...(yield* members(db, input)) };
          }),
        ),
      ),
    "/api/audience/viewer": (input) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            current(input);
            const stats = yield* getAudienceStats(db, input);
            const history = yield* audienceHistory(db, { ...input, limit: 10 });
            return { stats, history };
          }),
        ),
      ),
    "/api/audience/wallet": (input) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            current(input);
            const { balance } = yield* currencyBalance(db, input);
            const receipts = yield* currencyReceipts(db, input);
            return { balance, receipts };
          }),
        ),
      ),
    "/api/audience/manage": (command) =>
      execute(
        command,
        ({ action }) =>
          workflow(
            db.transaction(() =>
              Effect.gen(function* () {
                current(action);
                switch (action.kind) {
                  case "tracking":
                    if (
                      (yield* audienceTracking(db, action)) === action.enabled
                    )
                      throw new RequestError(
                        "Tracking changed. Refresh and review this channel.",
                        409,
                      );
                    yield* setAudienceTracking(db, action, action.enabled);
                    break;
                  case "currency":
                    yield* setCurrencyEnabled(db, action);
                    break;
                  case "adjust":
                    yield* adjustCurrency(db, action);
                    break;
                  case "refund":
                    yield* refundCurrency(db, action);
                    break;
                }
                current(action);
                return {};
              }),
            ),
          ),
        (value) => decodeOutput("/api/audience/manage", value),
      ).pipe(Effect.map((r) => r.result)),
  } satisfies RouteHandlers<"audience">);
}
