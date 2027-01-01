import type {
  AutomationCoreOperation,
  AutomationRuntimeFields,
} from "@stream3/contracts";
import type { Accounts } from "../accounts/service.ts";
import { readBroadcastSnapshot } from "../developer/stream-observations.ts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import * as Effect from "effect/Effect";

type SnapshotOperation = Extract<
  AutomationCoreOperation,
  { type: "broadcast-snapshot" | "emote-catalog" }
>;
export type ReadProviderSnapshot = (
  operation: SnapshotOperation,
) => Workflow<AutomationRuntimeFields>;

export function providerSnapshots(
  db: Parameters<typeof readBroadcastSnapshot>[0],
  accounts: Pick<Accounts, "currentProvider" | "channelCatalogs">,
): ReadProviderSnapshot {
  return (operation) =>
    workflow(
      Effect.gen(function* () {
        const connection = accounts.currentProvider(operation.platform);
        if (!connection || connection.accountId !== operation.accountId)
          throw new RequestError(
            "Connect the selected provider account before reading its snapshot.",
            409,
          );
        if (operation.type === "emote-catalog")
          return accounts.channelCatalogs.read(operation, connection.accountId);
        const result = yield* readBroadcastSnapshot(
          db,
          operation.platform,
          connection.accountId,
        );
        if (!connection.current())
          throw new RequestError(
            "The selected account changed during the read.",
            409,
          );
        return result;
      }),
    );
}
