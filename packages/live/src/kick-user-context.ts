import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  AutomationRuntimeFieldsSchema,
  isAutomationValue,
  type AutomationInput,
  type AutomationRuntimeFields,
  type Activity,
} from "@stream3/contracts";
import { readObservedActivityHistory } from "./observed-users.ts";
import {
  readUserGroupNames,
  UserGroupMembershipOverflowError,
} from "./user-groups.ts";
import { activityInput } from "./automation/input.ts";

/** Snapshot local facts in the caller's admission transaction; never seed history from audience events. */
export function readKickUserContext(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  userId: string,
  activity?: { previousActiveAt?: number },
) {
  return Effect.gen(function* () {
    const history = activity ?? {
      previousActiveAt: (yield* readObservedActivityHistory(
        db,
        "kick",
        accountId,
        userId,
      ))?.lastActiveAt,
    };
    const groups = yield* readUserGroupNames(db, "kick", userId).pipe(
      Effect.map((names): AutomationRuntimeFields => ({
        user_groups_status: "available",
        userGroups: names.join(","),
      })),
      Effect.catchIf(
        (error): error is UserGroupMembershipOverflowError =>
          error instanceof UserGroupMembershipOverflowError,
        () =>
          Effect.succeed({
            user_groups_status: "overflow",
          } satisfies AutomationRuntimeFields),
      ),
    );
    return [
      [
        {
          activity_history_status: "available",
          ...(history.previousActiveAt === undefined
            ? {}
            : {
                userPreviousActive: new Date(
                  history.previousActiveAt,
                ).toISOString(),
              }),
        },
        { activity_history_status: "unavailable" },
      ],
      [groups, { user_groups_status: "overflow" }],
    ] satisfies AutomationRuntimeFields[][];
  });
}
export function withKickUserContext(
  input: AutomationInput,
  bundles: readonly (readonly AutomationRuntimeFields[])[],
): AutomationInput {
  let selected = input;
  for (const bundle of bundles) {
    for (const patch of bundle) {
      const fields = { ...selected.fields, ...patch };
      if (
        isAutomationValue(fields) &&
        Schema.is(AutomationRuntimeFieldsSchema)(fields)
      ) {
        selected = { ...selected, fields };
        break;
      }
    }
  }
  return selected;
}
export function enrichKickActivity(
  db: EffectSQLiteNodeDatabase,
  activity: Activity,
) {
  return Effect.gen(function* () {
    const input = activityInput(activity);
    if (!input || !activity.channelId || activity.actor?.provider !== "kick")
      return activity;
    const context = yield* readKickUserContext(
      db,
      activity.channelId,
      activity.actor.userId,
    );
    const enriched = withKickUserContext(input, context);
    const extra: Record<string, string> = {};
    for (const key of [
      "activity_history_status",
      "userPreviousActive",
      "user_groups_status",
      "userGroups",
    ])
      if (typeof enriched.fields[key] === "string")
        extra[key] = enriched.fields[key];
    return { ...activity, fields: { ...activity.fields, ...extra } };
  });
}
