import { useEffect, useMemo, useState } from "react";
import { communityGrantName } from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";

const loss =
  " Revoking access permanently discards all pending commands, including any queued after review. A command already sent to the program may still finish.";

// Refresh when the owner opens a destructive review. Only display counts,
// never command payloads. Revocation must remain available during an outage.
export function useCompanionImpact(
  client: Stream3Client,
  installations: readonly (string | undefined)[],
  grantId?: string,
) {
  const names = JSON.stringify(
    installations.flatMap((id) => (id ? [communityGrantName(id)] : [])),
  );
  const review = useMemo(
    () => ({ client, names: new Set<string>(JSON.parse(names)), grantId }),
    [client, names, grantId],
  );
  const [snapshot, setSnapshot] = useState<{
    review: typeof review;
    message: string;
  }>();
  useEffect(() => {
    const { client, names: requested, grantId } = review;
    if (!requested.size) return;
    const controller = new AbortController();
    const finish = (message: string, queued = true) => {
      if (!controller.signal.aborted)
        setSnapshot({
          review,
          message: queued ? message + loss : message,
        });
    };
    void client
      .request("/api/developer/grants", {}, { signal: controller.signal })
      .then(({ grants }) => {
        const affected = grants.filter(
          (g) => requested.has(g.name) && (!grantId || g.id === grantId),
        );
        if (!affected.length)
          return finish(
            grantId
              ? "This token is no longer listed. Refresh companion status."
              : "",
            false,
          );
        const queued = affected.filter((g) =>
          g.companion?.feeds.some((feed) => feed.delivery),
        );
        const disconnect = grantId
          ? ""
          : "This ends companion access for " +
            affected.length +
            " " +
            (affected.length === 1 ? "token." : "tokens.");
        if (!queued.length) return finish(disconnect, !!grantId);
        const pending = queued.reduce(
          (sum, g) => sum + (g.companionStatus?.backlog ?? 0),
          0,
        );
        const count = queued.some((g) => !g.companionStatus)
          ? "The pending command count is unavailable."
          : "At review time, " +
            pending +
            " companion " +
            (pending === 1 ? "command was" : "commands were") +
            " pending.";
        finish([disconnect, count].filter(Boolean).join(" "));
      })
      .catch(() => finish("Could not check pending companion commands."));
    return () => controller.abort();
  }, [review]);
  if (!review.names.size) return "";
  return snapshot?.review === review
    ? snapshot.message
    : "Checking for pending companion commands…" + loss;
}
