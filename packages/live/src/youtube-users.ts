import { OperationError } from "@stream3/workflows/errors";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  presencePageLimit,
  YoutubeKnownUserSchema,
  YoutubeKnownUsersStatusSchema,
  YoutubeKnownUsersForgetSchema,
  youtubeKnownUserLimit,
  observedHistoryUserLimit,
  youtubeKnownAccountLimit,
  youtubePresenceUserLimit,
  type YoutubeKnownUser,
  type YoutubeKnownUsersStatus,
  type YoutubeKnownUsersForget,
} from "@stream3/contracts";
import {
  makeObservedUsers,
  readObservedHistoryEpoch,
  readObservedPresenceBase,
} from "./observed-users.ts";
export const readYoutubeHistoryEpoch = (
  orm: EffectSQLiteNodeDatabase,
  accountId: string,
) => readObservedHistoryEpoch(orm, "youtube", accountId);
export const readYoutubePresenceBase = (
  orm: EffectSQLiteNodeDatabase,
  accountId: string,
  observedAt: number,
  maxWithinMinutes: number,
) =>
  readObservedPresenceBase(
    orm,
    "youtube",
    accountId,
    observedAt,
    maxWithinMinutes,
    youtubePresenceUserLimit * presencePageLimit,
  );
export type YoutubePresenceBase = Effect.Success<
  ReturnType<typeof readYoutubePresenceBase>
>;
/** Known public-chat participants only; absent identity/profile facts remain absent. */
export function makeYoutubeUsers(orm: EffectSQLiteNodeDatabase) {
  const history = makeObservedUsers(orm, "youtube", {
    users: youtubeKnownUserLimit,
    history: observedHistoryUserLimit,
    accounts: youtubeKnownAccountLimit,
  });
  return {
    observe: (accountId: string, user: YoutubeKnownUser, observedAt: number) =>
      history.observe(
        accountId,
        Schema.decodeUnknownSync(YoutubeKnownUserSchema)(user),
        observedAt,
      ),
    status: () =>
      history
        .status()
        .pipe(
          Effect.map((value) =>
            Schema.decodeUnknownSync(YoutubeKnownUsersStatusSchema)(value),
          ),
        ),
    forget: (input: YoutubeKnownUsersForget, current: () => boolean) =>
      history.forget(
        Schema.decodeUnknownSync(YoutubeKnownUsersForgetSchema)(input),
        current,
      ),
  };
}
export interface YoutubeUserHooks {
  status(): Promise<YoutubeKnownUsersStatus>;
  forget(
    input: YoutubeKnownUsersForget,
    current: () => boolean,
  ): Promise<{ forgotten: true }>;
}

export class YoutubeUserHistoryError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
