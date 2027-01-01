import {
  unreachable,
  validateDecodedOverlay,
  type Overlay,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

export type OverlayStatus = "active" | "archived" | "trashed";
export type Publication = Readonly<{
  overlay: Overlay;
  revision: number;
  version: number;
}>;
export type OverlayDocument = {
  revision: number;
  overlay: Overlay;
  status: OverlayStatus;
  pinned: boolean;
  template: boolean;
  token: string;
  publication: Publication | null;
};
export function createDocument(
  overlay: Overlay,
  token: string,
): OverlayDocument {
  return {
    revision: 1,
    overlay,
    token,
    status: "active",
    pinned: false,
    template: false,
    publication: null,
  };
}
export function documentOutput(document: OverlayDocument) {
  const publication = document.publication;
  return {
    published: publication?.overlay ?? null,
    revision: publication?.revision ?? 0,
    version: publication?.version ?? 0,
  };
}

/** Protocol input has already been decoded. Surface semantic violations as
 * request failures while keeping persisted-data failures distinct. */
export function submittedOverlay(overlay: Overlay) {
  try {
    return validateDecodedOverlay(overlay);
  } catch (error) {
    throw new RequestError(
      error instanceof Error ? error.message : "Invalid overlay",
    );
  }
}

export function editableDocument(document: Readonly<OverlayDocument>) {
  if (document.status !== "active")
    throw new RequestError("Restore this overlay before editing", 409);
  return document;
}
export type LifecycleAction = "archive" | "activate" | "trash" | "recover";
/** Lifecycle rules are independent of persistence and OBS. Trash safety is checked before commit. */
export function transitionDocument(
  document: Readonly<OverlayDocument>,
  action: LifecycleAction,
): OverlayDocument {
  switch (action) {
    case "activate":
    case "archive":
      if (document.status === "trashed")
        throw new RequestError("Restore this overlay from trash first", 409);
      return {
        ...document,
        status: action === "archive" ? "archived" : "active",
        pinned: action === "archive" ? false : document.pinned,
      };
    case "trash":
      return { ...document, status: "trashed", pinned: false };
    case "recover":
      if (document.status !== "trashed")
        throw new RequestError("This overlay is not in trash", 409);
      return {
        ...document,
        status: "active",
      };
    default:
      return unreachable(action);
  }
}
