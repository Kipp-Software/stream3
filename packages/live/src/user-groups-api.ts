import * as Effect from "effect/Effect";
import { decodeOutput } from "@stream3/contracts";
import { external, type WorkflowError } from "@stream3/workflows";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { effectApiRouter, type RouteHandlers } from "./api-router.ts";
import { commandExecutor } from "./operations.ts";
import type { Accounts } from "./accounts/service.ts";
export function userGroupService(
  orm: EffectSQLiteNodeDatabase,
  accounts: () => Accounts,
) {
  const execute = commandExecutor(orm);
  return effectApiRouter<WorkflowError>({
    "/api/user-groups/list": () => external(() => accounts().userGroups()),
    "/api/user-groups/save": (command) =>
      execute(
        command,
        ({ save }) =>
          external(async (signal) => ({
            group: await accounts().saveUserGroup(save, signal),
          })),
        (value) => decodeOutput("/api/user-groups/save", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/user-groups/delete": (command) =>
      execute(
        command,
        ({ delete: removal }) =>
          external((signal) =>
            accounts().deleteUserGroup(
              removal.groupId,
              removal.expectedRevision,
              signal,
            ),
          ),
        (value) => decodeOutput("/api/user-groups/delete", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
  } satisfies RouteHandlers<"groups">);
}
