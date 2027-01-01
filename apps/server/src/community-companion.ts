import type {
  ApiInput,
  ApiOutput,
  CompiledCommunityApp,
} from "@stream3/contracts";
import type { makeManagedCompanions } from "./managed-companion.ts";
import { communityGrantName, managedCompanionHours } from "@stream3/contracts";
import * as Effect from "effect/Effect";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

export function supportsCompanion(
  companion: CompiledCommunityApp["manifest"]["companion"],
) {
  return (
    companion?.platforms.some(
      (target) => target === process.platform + "-" + process.arch,
    ) ?? false
  );
}

/** Map action and feed declarations to this installation's own deployed actions.
 * Installation never starts it or enables a listener. */
export function communityCompanions(
  live: <
    P extends
      | "/api/developer/status"
      | "/api/developer/grants"
      | "/api/developer/create-grant"
      | "/api/developer/revoke-grant",
  >(
    path: P,
    input: ApiInput<P>,
  ) => Workflow<ApiOutput<P>>,
  managed: Effect.Success<ReturnType<typeof makeManagedCompanions>>,
) {
  const existing = Effect.fn(function* (id: string) {
    return (yield* live("/api/developer/grants", {})).grants.filter(
      (grant) => grant.name === communityGrantName(id),
    );
  });
  const revoke = Effect.fn(function* (id: string, requireDrained = false) {
    for (const grant of yield* existing(id))
      yield* live("/api/developer/revoke-grant", {
        id: grant.id,
        requireDrained,
      });
    yield* managed.stop(id);
  }, workflow);
  const pair = Effect.fn(function* (
    id: string,
    companion: NonNullable<CompiledCommunityApp["manifest"]["companion"]>,
    ids: Readonly<Record<string, string>>,
    days: number,
  ) {
    if (!supportsCompanion(companion))
      throw new RequestError(
        "This companion does not support this computer.",
        409,
      );
    const listener = yield* live("/api/developer/status", {});
    if (!listener.url || listener.error)
      throw new RequestError(
        "Enable the local Developer API before pairing.",
        409,
      );
    if ((yield* existing(id)).length)
      throw new RequestError(
        "Revoke the previous token before pairing again.",
        409,
      );
    const actionIds = companion.permissions.map((rule) => ids[rule.actionId]);
    const feeds = (companion.feeds ?? []).map((feed) => ({
      ...feed,
      actionIds: feed.actionIds.map((id) => ids[id]),
    }));
    if (
      actionIds.some((action) => !action) ||
      feeds.some((feed) => feed.actionIds.some((action) => !action))
    )
      throw new RequestError("The companion references a missing action.", 409);
    return yield* live("/api/developer/create-grant", {
      name: communityGrantName(id),
      transport: companion.transport,
      actionIds,
      companion: { installationId: id, feeds },
      expiresAt: Date.now() + days * 86400000,
      events: {
        actionIds: companion.permissions
          .filter((rule) => rule.observe)
          .map((rule) => ids[rule.actionId]),
        variables: [],
      },
    });
  }, workflow);
  const helper = Effect.fn(
    function* (
      id: string,
      app: CompiledCommunityApp,
      ids: Readonly<Record<string, string>>,
      command?: ApiInput<"/api/community-apps/helper">["command"],
    ) {
      const companion = app.manifest.companion;
      if (!companion?.managed)
        throw new RequestError("Review an app with a managed helper.", 409);
      if (!command) {
        const status = managed.status(id, companion.managed);
        return supportsCompanion(companion)
          ? status
          : { ...status, state: "unsupported" as const };
      }
      if (command.type === "stop") {
        if (!managed.status(id, companion.managed).grantId)
          throw new RequestError("No managed process owns this grant.", 409);
        yield* revoke(id);
        return managed.status(id, companion.managed);
      }
      if (command.type === "start") {
        if (!supportsCompanion(companion))
          throw new RequestError(
            "This companion does not support this computer.",
            409,
          );
        const listener = yield* live("/api/developer/status", {});
        if (!listener.url || listener.error)
          throw new RequestError(
            "Enable the local Developer API before starting.",
            409,
          );
        return yield* managed.start(
          id,
          app,
          command,
          () => pair(id, companion, ids, managedCompanionHours / 24),
          listener.url,
        );
      }
      return yield* managed.change(id, command);
    },
    workflow,
    Effect.uninterruptible,
  );
  return {
    pair,
    revoke,
    helper,
    purge: managed.purge,
  };
}
