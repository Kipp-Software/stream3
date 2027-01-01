import type { AutomationInput } from "@stream3/contracts";
import { audienceRosterLimit } from "@stream3/contracts";

// This set is in memory only. Allow a full roster per supported chat provider.
const sessionViewerLimit = 3 * audienceRosterLimit;

/** Session-local chat facts. Only the journal's serialized transaction may
 * prepare them; failed SQL work never publishes its pending observations. */
export function chatAdmission(
  readLive: () => boolean | undefined,
  readBroadcast: () => string | undefined = () => undefined,
) {
  let sessionLive: boolean | undefined;
  let sessionId: string | undefined;
  let messages = 0;
  let error: string | null = null;
  const viewers = new Set<string>();
  const timers = new Map<string, number>();
  const gates = new Map<string, string>();
  return {
    get error() {
      return error;
    },
    prepare() {
      const live = readLive();
      const observedId = live ? readBroadcast() : undefined;
      const reset =
        live !== undefined &&
        (live !== sessionLive ||
          (observedId !== undefined &&
            sessionId !== undefined &&
            sessionId !== observedId));
      const added = new Set<string>();
      const consumed = new Map<string, number>();
      const changedGates = new Map<string, string>();
      let retained: ReadonlySet<string> | undefined;
      let count = reset ? 0 : messages;
      let nextError = reset ? null : error;
      const state = {
        live,
        get messages() {
          return count;
        },
        baseline(id: string) {
          return consumed.get(id) ?? (reset ? undefined : timers.get(id));
        },
        gate(id: string, reason: string) {
          const previous = changedGates.get(id) ?? gates.get(id);
          changedGates.set(id, reason);
          return previous !== reason;
        },
        retainTimers(ids: ReadonlySet<string>) {
          retained = ids;
        },
        consume(id: string, value: number) {
          consumed.set(id, value);
        },
        annotate(
          input: AutomationInput,
          tracking: boolean,
          accountId?: string,
        ): AutomationInput {
          if (input.type !== "chat") return input;
          const viewer = input.userId
            ? JSON.stringify([input.source, accountId, input.userId])
            : "";
          const known = added.has(viewer) || (!reset && viewers.has(viewer));
          const room =
            (reset ? 0 : viewers.size) + added.size < sessionViewerLimit;
          const first = live === true && !!viewer && tracking && !known && room;
          if (live && viewer && tracking && !known && !room)
            nextError = `First-message tracking reached ${sessionViewerLimit} viewers. New viewers can trigger first-message actions in the next live session.`;
          if (first) added.add(viewer);
          count++;
          return {
            ...input,
            broadcastId: observedId,
            fields: {
              ...Object.fromEntries(
                Object.entries(input.fields).filter(([key]) => key !== "live"),
              ),
              firstMessage: first,
              firstWordsUntilReset: false,
              ...(live === undefined ? {} : { live }),
            },
          };
        },
      };
      return {
        state,
        commit: () => {
          if (reset) {
            viewers.clear();
            timers.clear();
          }
          if (live !== undefined) sessionLive = live;
          if (observedId !== undefined || live === false)
            sessionId = observedId;
          messages = count;
          error = nextError;
          for (const viewer of added) viewers.add(viewer);
          if (retained) {
            for (const id of timers.keys())
              if (!retained.has(id)) timers.delete(id);
            for (const id of gates.keys())
              if (!retained.has(id)) gates.delete(id);
          }
          for (const [id, reason] of changedGates) gates.set(id, reason);
          for (const [id, value] of consumed) {
            timers.set(id, value);
          }
        },
      };
    },
  };
}
export type ChatAdmission = ReturnType<
  ReturnType<typeof chatAdmission>["prepare"]
>["state"];
