import type { Overlay } from "@stream3/contracts";
import {
  emptyDraft,
  readDraftRecovery,
  writeDraftRecovery,
  type DraftState,
} from "./draft-state";

type RecoveryStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type RecoveryStatus =
  | { type: "idle" }
  | { type: "ready"; key: string }
  | { type: "read-failed"; key: string }
  | { type: "backup-failed"; key: string }
  | { type: "other-window"; key: string }
  | { type: "write-failed"; key: string };

/** Owns all recovery writes, including unload. Unreadable bytes remain protected
 * until the user explicitly discards them and removal succeeds. */
export function createDraftRecovery(
  storage: RecoveryStorage,
  schedule: (task: () => void) => () => void = (task) => {
    const timer = setTimeout(task, 200);
    return () => clearTimeout(timer);
  },
) {
  // null is an observed empty record. undefined means storage could not be read.
  let baseline: string | null | undefined;
  // A conflict can temporarily replace the warning shown in the UI. Keep the
  // protection of unreadable or unbacked bytes independent of that warning.
  let protectedRecord = true;
  let status: RecoveryStatus = { type: "idle" };
  const ready = (key: string) => {
    if (status.type !== "ready" || status.key !== key)
      status = { type: "ready", key };
  };
  let pending: { state: DraftState; settled: () => void } | undefined;
  let cancelTimer: (() => void) | undefined;
  const cancelPending = () => {
    cancelTimer?.();
    cancelTimer = undefined;
    pending = undefined;
  };
  const check = (key: string) => {
    if (status.type === "idle" || status.key !== key || baseline === undefined)
      return false;
    try {
      if (storage.getItem(key) !== baseline) {
        status = { type: "other-window", key };
        return false;
      }
      return true;
    } catch {
      if (!protectedRecord) status = { type: "write-failed", key };
      return false;
    }
  };
  const save = (state: DraftState) => {
    if (status.type === "idle" || status.key !== state.key || protectedRecord)
      return false;
    cancelPending();
    try {
      const value = writeDraftRecovery(state);
      const other = storage.getItem(state.key);
      if (other !== baseline && other !== value) {
        status = { type: "other-window", key: state.key };
        return false;
      }
      if (other !== value) {
        if (value) storage.setItem(state.key, value);
        else storage.removeItem(state.key);
      }
      baseline = value;
      ready(state.key);
      return true;
    } catch {
      status = { type: "write-failed", key: state.key };
      return false;
    }
  };
  return {
    get status() {
      return status;
    },
    load(key: string, source: Overlay, revision: number) {
      if (pending) {
        if (status.type === "other-window" && status.key === key)
          cancelPending();
        else save(pending.state);
      }
      baseline = undefined;
      protectedRecord = true;
      try {
        baseline = storage.getItem(key);
        const state = readDraftRecovery(key, baseline, source, revision);
        if (state.quarantined && baseline) {
          // Keep the original bytes before coalescing or unloading can rewrite them.
          try {
            const backup = key + ":quarantine";
            const previous = storage.getItem(backup);
            if (previous && previous !== baseline)
              throw new Error("Recovery copy already exists");
            storage.setItem(backup, baseline);
          } catch {
            status = { type: "backup-failed", key };
            return state;
          }
        }
        protectedRecord = false;
        ready(key);
        return state;
      } catch {
        status = { type: "read-failed", key };
        return emptyDraft(key, source, revision);
      }
    },
    save,
    // Storage notifications are asynchronous. Check the record again at the
    // publication/import boundary, including after awaiting a file picker.
    canReplace(key: string) {
      return (
        check(key) &&
        status.type !== "read-failed" &&
        status.type !== "other-window"
      );
    },
    schedule(state: DraftState, settled: () => void) {
      if (status.type === "idle" || protectedRecord || status.key !== state.key)
        return;
      pending = { state, settled };
      // Keep the first deadline: continuous gestures cannot postpone recovery.
      if (!cancelTimer)
        cancelTimer = schedule(() => {
          const current = pending;
          if (!current) return;
          save(current.state);
          current.settled();
        });
    },
    discard(key: string) {
      if (!key || !check(key)) return false;
      try {
        storage.removeItem(key);
        baseline = null;
        protectedRecord = false;
        cancelPending();
        ready(key);
        return true;
      } catch {
        // A failed explicit discard must not authorize subsequent overwrites.
        if (status.type !== "read-failed" && status.type !== "backup-failed")
          status = { type: "write-failed", key };
        return false;
      }
    },
  };
}
export function recoveryMessage(status: RecoveryStatus) {
  switch (status.type) {
    case "idle":
    case "ready":
      return "";
    case "read-failed":
      return "The local recovery draft could not be read. It is still stored on this device.";
    case "backup-failed":
      return "Some undo steps were invalid. The original recovery draft is protected. Save your edits before closing this window.";
    case "other-window":
      return "Another window changed this recovery draft. Finish those edits there before publishing. Your edits are still in this window.";
    case "write-failed":
      return "Local recovery storage is unavailable. Keep this window open and save your draft before closing it.";
  }
}
