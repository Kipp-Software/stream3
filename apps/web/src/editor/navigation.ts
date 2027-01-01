import type { Revision } from "@stream3/contracts";

export type EditorView =
  | { type: "draft" }
  | { type: "saved"; overlayId: string }
  | { type: "loading-version"; overlayId: string; version: number }
  | { type: "version"; overlayId: string; version: Revision };

export const draftView: EditorView = { type: "draft" };
export function editorViewFor(
  view: EditorView,
  overlayId: string | undefined,
  hasConflict: boolean,
): EditorView {
  if (view.type === "saved" && !hasConflict) return draftView;
  return view.type === "draft" || view.overlayId === overlayId
    ? view
    : draftView;
}

/** One owner for navigation reads. Starting any new intent invalidates older work,
 * including work waiting for a draft save. Commands themselves are never replayed. */
export function createEditorNavigation() {
  let current: AbortController | undefined;
  const begin = () => {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    return {
      signal: controller.signal,
      isCurrent: () => current === controller && !controller.signal.aborted,
    };
  };
  return {
    async open<T>(options: {
      save?: () => Promise<boolean>;
      /** A pending projection has already passed the draft-save boundary. */
      document?: { loadedId: string; requestedId: string; targetId: string };
      select: () => void;
      read: (signal: AbortSignal) => Promise<T>;
    }): Promise<
      | { type: "ready"; value: T; signal: AbortSignal }
      | { type: "cancelled" }
      | { type: "failed"; message: string; signal: AbortSignal }
    > {
      const request = begin();
      try {
        const document = options.document;
        const leavingLoadedDocument =
          !document ||
          (document.requestedId === document.loadedId &&
            document.targetId !== document.loadedId);
        if (leavingLoadedDocument && options.save && !(await options.save()))
          return { type: "cancelled" };
        if (!request.isCurrent()) return { type: "cancelled" };
        options.select();
        const value = await options.read(request.signal);
        return request.isCurrent()
          ? { type: "ready", value, signal: request.signal }
          : { type: "cancelled" };
      } catch (error) {
        return request.isCurrent()
          ? {
              type: "failed",
              signal: request.signal,
              message:
                error instanceof Error
                  ? error.message
                  : "Could not open this version",
            }
          : { type: "cancelled" };
      }
    },
    cancel() {
      current?.abort();
      current = undefined;
    },
  };
}
