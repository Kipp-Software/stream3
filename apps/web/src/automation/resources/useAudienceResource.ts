import { useEffect, useState } from "react";
import { type Stream3Client } from "@stream3/client";
import type { AudienceCatalog, AudienceQuery } from "@stream3/contracts";

export type AudienceResourceState =
  | { status: "idle" | "loading"; previous?: AudienceCatalog }
  | { status: "ready"; data: AudienceCatalog }
  | { status: "failed"; error: string; previous?: AudienceCatalog };

export function audienceResourceData(state: AudienceResourceState) {
  return state.status === "ready" ? state.data : state.previous;
}

/** One component owns a read and its last response; stale data is display-only. */
export function useAudienceResource(
  client: Stream3Client,
  query: AudienceQuery | null,
  active: boolean,
  revision = 0,
): AudienceResourceState {
  const section = query?.section;
  const provider = query?.provider;
  const rewardId =
    query?.section === "redemptions" ? query.rewardId : undefined;
  const key = JSON.stringify([provider, section, rewardId]);
  const [loaded, setLoaded] = useState<{
    client: Stream3Client;
    key: string;
    revision: number;
    state: AudienceResourceState;
  } | null>(null);
  const enabled = active && !!section;
  const previous =
    loaded?.client === client && loaded.key === key
      ? audienceResourceData(loaded.state)
      : undefined;
  const [previousRequestInputs, setPreviousRequestInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousRequestInputs === null ||
    !Object.is(previousRequestInputs[0], client) ||
    !Object.is(previousRequestInputs[1], enabled) ||
    !Object.is(previousRequestInputs[2], provider) ||
    !Object.is(previousRequestInputs[3], section) ||
    !Object.is(previousRequestInputs[4], rewardId) ||
    !Object.is(previousRequestInputs[5], key) ||
    !Object.is(previousRequestInputs[6], revision)
  ) {
    setPreviousRequestInputs([
      client,
      enabled,
      provider,
      section,
      rewardId,
      key,
      revision,
    ]);
    if (!(!enabled || !section || !provider)) {
      setLoaded((current) => ({
        client,
        key,
        revision,
        state: {
          status: "loading",
          previous:
            current?.client === client && current.key === key
              ? audienceResourceData(current.state)
              : undefined,
        },
      }));
    }
  }
  useEffect(() => {
    if (!enabled || !section || !provider) return;
    const controller = new AbortController();

    void client
      .request(
        "/api/accounts/audience",
        (section === "redemptions"
          ? { provider, section, rewardId: rewardId! }
          : { provider, section }) as AudienceQuery,
        { signal: controller.signal },
      )
      .then((data) => {
        if (controller.signal.aborted) return;
        if (
          data.provider !== provider ||
          data.section !== section ||
          (data.section === "redemptions" && data.rewardId !== rewardId)
        )
          throw Error(
            "The provider returned different resources. Refresh and try again.",
          );
        setLoaded({ client, key, revision, state: { status: "ready", data } });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded((current) => ({
          client,
          key,
          revision,
          state: {
            status: "failed",
            previous:
              current?.client === client && current.key === key
                ? audienceResourceData(current.state)
                : undefined,
            error:
              error instanceof Error ? error.message : "Resources unavailable",
          },
        }));
      });
    return () => {
      controller.abort();
      setLoaded((current) =>
        current?.client === client &&
        current.key === key &&
        current.revision === revision
          ? {
              ...current,
              state: {
                status: "idle",
                previous: audienceResourceData(current.state),
              },
            }
          : current,
      );
    };
  }, [client, enabled, provider, section, rewardId, key, revision]);
  if (!enabled) return { status: "idle", previous };
  if (
    loaded?.client !== client ||
    loaded.key !== key ||
    loaded.revision !== revision
  )
    return { status: "loading", previous };
  return loaded.state;
}
