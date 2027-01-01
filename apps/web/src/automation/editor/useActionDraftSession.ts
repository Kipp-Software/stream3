import { useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { ApiInput } from "@stream3/contracts";
import { ActionDraftSession, type DraftSessionState } from "./draft-session";
import { emptyActionDrafts, type ActionDrafts } from "./drafts";

type Session = {
  hostId: string;
  client: Stream3Client;
  owner: ActionDraftSession;
};
export function useActionDraftSession(client: Stream3Client, hostId: string) {
  const current = useRef<Session | null>(null);
  const [projection, setProjection] = useState<{
    session: Session;
    state: DraftSessionState;
  } | null>(null);
  useEffect(() => {
    const owner = new ActionDraftSession({
      storage: {
        getItem: (key) => localStorage.getItem(key),
        setItem: (key, value) => localStorage.setItem(key, value),
      },
      key: `stream3:automation-draft:${hostId}`,
      save: (input) => client.request("/api/automation-drafts/save", input),
      changed: (state) => setProjection({ session, state }),
    });
    const session = { hostId, client, owner };
    current.current = session;
    owner.recover();
    return () => {
      owner.close();
      if (current.current === session) current.current = null;
    };
  }, [client, hostId]);
  const owner = () => {
    const session = current.current;
    if (session?.client !== client || session.hostId !== hostId)
      throw new Error("The draft workspace has changed");
    return session.owner;
  };
  const state =
    projection?.session.client === client &&
    projection.session.hostId === hostId
      ? projection.state
      : null;
  return {
    drafts: state?.drafts ?? emptyActionDrafts,
    saving: state?.save.type === "saving",
    recovered: state?.recovery.type === "ready",
    error:
      state && state.recovery.type !== "pending" ? state.recovery.error : null,
    update: (
      change: ActionDrafts | ((current: ActionDrafts) => ActionDrafts),
    ) => owner().update(change),
    save: (
      input: ApiInput<"/api/automation-drafts/save">,
      generation: number,
    ) => owner().save(input, generation),
  };
}
