import {
  useLayoutEffect,
  useMemo,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import type { Overlay } from "@stream3/contracts";
import { previewFields, type FieldSession } from "./field-input";
import { draftReducer, emptyDraft, sameDesign } from "./draft-state";
import { createDraftRecovery, recoveryMessage } from "./draft-recovery";

export function useDraftSession(
  hostId: string | undefined,
  source: Overlay | undefined,
  revision: number,
) {
  const key = hostId && source ? `stream3-draft:${hostId}:${source.id}` : "";
  const [state, dispatch] = useReducer(draftReducer, emptyDraft("", null, 0));
  const [recovery] = useState(() =>
    createDraftRecovery({
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: (key) => localStorage.removeItem(key),
    }),
  );
  const [recoveryStatus, setRecoveryStatus] = useState(recovery.status);
  const sourceRef = useRef({ source, revision, key });
  useLayoutEffect(() => {
    sourceRef.current = { source, revision, key };
  });
  const loadedKey = useRef("");
  const latest = useRef(state);
  useLayoutEffect(() => {
    latest.current = state;
  });
  // A source update can be deferred by an unfinished field. Reconcile it
  // when that field is discarded or typed back to its original value.
  const clean = !state.draft && !state.fields.length;
  useEffect(() => {
    if (!source || !key) return;
    if (loadedKey.current !== key) {
      recovery.save(latest.current);
      loadedKey.current = key;
      dispatch({ type: "load", state: recovery.load(key, source, revision) });
      setRecoveryStatus(recovery.status);
    } else dispatch({ type: "source", overlay: source, revision });
  }, [key, source, revision, recovery, clean]);
  useEffect(() => {
    recovery.schedule(state, () => setRecoveryStatus(recovery.status));
  }, [state, recovery]);
  useEffect(() => {
    const persist = (event?: BeforeUnloadEvent) => {
      const state = latest.current;
      const saved = recovery.save(state);
      setRecoveryStatus(recovery.status);
      // The browser can ask whether to leave. The desktop shell does not
      // provide that prompt, so do not silently veto its close handler.
      if (
        event &&
        !window.stream3 &&
        !saved &&
        (state.draft || state.fields.length)
      ) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    const externalChange = (event: StorageEvent) => {
      if (
        event.storageArea === window.localStorage &&
        (event.key === null || event.key === latest.current.key)
      )
        persist();
    };
    window.addEventListener("storage", externalChange);
    window.addEventListener("beforeunload", persist);
    return () => {
      window.removeEventListener("storage", externalChange);
      window.removeEventListener("beforeunload", persist);
      recovery.save(latest.current);
    };
  }, [recovery]);
  const active = state.key === key;
  const preview = useMemo(() => {
    const current = state.draft ?? state.base;
    if (!current || !state.fields.length) return state.draft;
    return previewFields(current, state.fields);
  }, [state.base, state.draft, state.fields]);
  const finish = () => dispatch({ type: "finish-fields" });
  return {
    draft: active ? preview : null,
    saved:
      active && state.revision > revision && state.base ? state.base : source,
    finish,
    pending: active
      ? state.fields.find((field) => field.diagnostic)
      : undefined,
    otherWindow:
      recoveryStatus.type === "other-window" && recoveryStatus.key === key,
    canReplace: () => {
      if (!active || sourceRef.current.key !== key) return false;
      const allowed = recovery.canReplace(key);
      setRecoveryStatus(recovery.status);
      return allowed;
    },
    reloadRecovery: () => {
      if (
        !active ||
        !source ||
        sourceRef.current.key !== key ||
        recovery.status.type !== "other-window"
      )
        return;
      const next = recovery.load(key, source, revision);
      setRecoveryStatus(recovery.status);
      latest.current = next;
      dispatch({ type: "load", state: next });
    },
    forLayer: (layerId: string): FieldSession => ({
      input: active
        ? state.fields.find((field) => field.layerId === layerId)
        : undefined,
      change: (path, raw) => dispatch({ type: "field", layerId, path, raw }),
      finish,
      discard: () => dispatch({ type: "discard-field", layerId }),
    }),
    baseRevision: active ? state.revision : revision,
    canUndo: active && state.past.length > 0,
    canRedo: active && state.future.length > 0,
    recovered: active && state.recovered,
    conflict:
      active &&
      (!!state.draft || state.fields.length > 0) &&
      !!source &&
      revision >= state.revision &&
      !sameDesign(state.base, source),
    error:
      recoveryStatus.type !== "idle" &&
      recoveryStatus.type !== "ready" &&
      recoveryStatus.key === key
        ? recoveryMessage(recoveryStatus)
        : active && state.quarantined
          ? "Some undo steps were invalid. The original recovery draft was kept separately."
          : "",
    edit: (overlay: Overlay) => dispatch({ type: "edit", overlay }),
    undo: (redo = false) => dispatch({ type: redo ? "redo" : "undo" }),
    begin: () => dispatch({ type: "begin" }),
    end: () => dispatch({ type: "end" }),
    clear: () => {
      const current = sourceRef.current;
      const discarded = recovery.discard(current.key);
      setRecoveryStatus(recovery.status);
      if (!discarded) return;
      const cleared = emptyDraft(
        current.key,
        current.source ?? null,
        current.revision,
      );
      latest.current = cleared;
      dispatch({ type: "load", state: cleared });
    },
    acknowledge: (
      overlay: Overlay,
      revision: number,
      editedFrom?: Overlay,
      replaceHistory = false,
    ) => {
      dispatch({
        type: "acknowledge",
        key,
        overlay,
        revision,
        editedFrom,
        generation: state.generation,
        replaceHistory,
      });
      const current = sourceRef.current;
      if (current.key === key && current.source && current.revision > revision)
        dispatch({
          type: "source",
          overlay: current.source,
          revision: current.revision,
        });
    },
    rebase: () => {
      if (source) dispatch({ type: "rebase", overlay: source, revision });
    },
  };
}
