import {
  connectedPlatforms,
  type AccountConnection,
  type AccountProvider,
  type StreamSettings,
} from "@stream3/contracts";
import type { Dispatch, SetStateAction } from "react";

export type Session = {
  baseline: StreamSettings;
  draft: StreamSettings;
  tags: string;
};
type Operation =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "saving" }
  | { status: "saved" }
  | { status: "error"; message: string };
export type StreamDetailsState = {
  session: Session | null;
  operation: Operation;
};
export const emptyStreamDetails: StreamDetailsState = {
  session: null,
  operation: { status: "idle" },
};
export type StreamDetailsEditor = {
  state: StreamDetailsState;
  update: Dispatch<SetStateAction<StreamDetailsState>>;
};

/** A clean session keeps editable tag text consistent with its baseline. */
export function createStreamDetailsSession(baseline: StreamSettings): Session {
  return { baseline, draft: baseline, tags: baseline.tags.join("\n") };
}

/** Discard edits without removing the fields while the caller refreshes. */
export function discardStreamDetails(
  state: StreamDetailsState,
): StreamDetailsState {
  if (!state.session) return state;
  switch (state.operation.status) {
    case "loading":
    case "saving":
      return state;
    case "idle":
    case "saved":
    case "error":
      return {
        session: createStreamDetailsSession(state.session.baseline),
        operation: { status: "idle" },
      };
  }
}

type FieldEdit =
  | { type: "titleChanged"; value: string }
  | { type: "categoryChanged"; id: string; name: string }
  | { type: "descriptionChanged"; value: string }
  | { type: "languageChanged"; value: string }
  | { type: "brandedChanged"; value: boolean }
  | { type: "contentLabelChanged"; id: string; checked: boolean }
  | {
      type: "privacyChanged";
      value: Extract<StreamSettings, { provider: "youtube" }>["privacy"];
    }
  | { type: "madeForKidsChanged"; value: boolean }
  | { type: "embeddableChanged"; value: boolean };

function editStreamSettings(
  draft: StreamSettings,
  event: FieldEdit,
): StreamSettings {
  switch (event.type) {
    case "titleChanged":
      return { ...draft, title: event.value };
    case "categoryChanged":
      return { ...draft, categoryId: event.id, categoryName: event.name };
    case "descriptionChanged":
      return draft.provider === "youtube"
        ? { ...draft, description: event.value }
        : draft;
    case "languageChanged":
      return draft.provider !== "kick"
        ? { ...draft, language: event.value }
        : draft;
    case "brandedChanged":
      return draft.provider === "twitch"
        ? { ...draft, branded: event.value }
        : draft;
    case "contentLabelChanged":
      return draft.provider === "twitch"
        ? {
            ...draft,
            contentLabels: event.checked
              ? [...new Set([...draft.contentLabels, event.id])]
              : draft.contentLabels.filter((id) => id !== event.id),
          }
        : draft;
    case "privacyChanged":
      return draft.provider === "youtube"
        ? { ...draft, privacy: event.value }
        : draft;
    case "madeForKidsChanged":
      return draft.provider === "youtube"
        ? { ...draft, madeForKids: event.value }
        : draft;
    case "embeddableChanged":
      return draft.provider === "youtube"
        ? { ...draft, embeddable: event.value }
        : draft;
  }
}

export type StreamDetailsEvent =
  | FieldEdit
  | { type: "tagsChanged"; text: string }
  | { type: "discard" }
  | { type: "externalLinkFailed"; message: string }
  | { type: "reloadStarted" }
  | { type: "reloadSucceeded"; settings: StreamSettings }
  | { type: "reloadFailed"; message: string }
  | { type: "reloadCancelled" }
  | { type: "saveStarted" }
  | { type: "saveSucceeded"; submitted: StreamSettings }
  | { type: "saveFailed"; message: string };

export function hasStreamDetailsEdits(session: Session | null): boolean {
  return (
    !!session &&
    JSON.stringify(session.baseline) !== JSON.stringify(session.draft)
  );
}

function mergeDraft<T extends StreamSettings>(
  baseline: T,
  draft: T,
  fresh: T,
): T {
  const next = { ...fresh };
  for (const key of Object.keys(baseline) as (keyof T)[]) {
    if (JSON.stringify(baseline[key]) !== JSON.stringify(draft[key])) {
      next[key] = draft[key];
    }
  }
  return next;
}

function refreshedSession(
  previous: Session | null,
  baseline: StreamSettings,
): Session {
  if (!previous) return createStreamDetailsSession(baseline);
  const { baseline: old, draft } = previous;
  let next: StreamSettings = baseline;
  switch (baseline.provider) {
    case "twitch":
      if (old.provider === "twitch" && draft.provider === "twitch")
        next = mergeDraft(old, draft, baseline);
      break;
    case "youtube":
      if (old.provider === "youtube" && draft.provider === "youtube")
        next = mergeDraft(old, draft, baseline);
      break;
    case "kick":
      if (old.provider === "kick" && draft.provider === "kick")
        next = mergeDraft(old, draft, baseline);
      break;
  }
  return {
    baseline,
    draft: next,
    tags:
      old.provider === baseline.provider &&
      previous.tags !== old.tags.join("\n")
        ? previous.tags
        : next.tags.join("\n"),
  };
}

/** Request effects live at the boundary; transitions never remove a loaded session. */
export function transitionStreamDetails(
  state: StreamDetailsState,
  event: StreamDetailsEvent,
): StreamDetailsState {
  switch (event.type) {
    case "discard":
      return discardStreamDetails(state);
    case "externalLinkFailed":
      return state.operation.status === "loading" ||
        state.operation.status === "saving"
        ? state
        : { ...state, operation: { status: "error", message: event.message } };
    case "titleChanged":
    case "categoryChanged":
    case "descriptionChanged":
    case "languageChanged":
    case "brandedChanged":
    case "contentLabelChanged":
    case "privacyChanged":
    case "madeForKidsChanged":
    case "embeddableChanged":
    case "tagsChanged": {
      if (
        !state.session ||
        state.operation.status === "loading" ||
        state.operation.status === "saving"
      )
        return state;
      const current = state.session;
      const draft =
        event.type === "tagsChanged"
          ? {
              ...current.draft,
              tags: event.text
                .split("\n")
                .map((tag) => tag.trim())
                .filter(Boolean),
            }
          : editStreamSettings(current.draft, event);
      if (draft === current.draft) return state;
      return {
        session: {
          ...current,
          draft,
          tags: event.type === "tagsChanged" ? event.text : current.tags,
        },
        operation: { status: "idle" },
      };
    }
    case "reloadStarted":
      return state.operation.status === "saving"
        ? state
        : { ...state, operation: { status: "loading" } };
    case "reloadCancelled":
      return state.operation.status === "loading"
        ? { ...state, operation: { status: "idle" } }
        : state;
    case "reloadFailed":
      return state.operation.status === "loading"
        ? { ...state, operation: { status: "error", message: event.message } }
        : state;
    case "reloadSucceeded": {
      if (state.operation.status !== "loading") return state;
      const previous = state.session;
      if (
        previous?.draft.provider === "youtube" &&
        event.settings.provider === "youtube" &&
        previous.draft.videoId !== event.settings.videoId &&
        hasStreamDetailsEdits(previous)
      ) {
        return {
          ...state,
          operation: {
            status: "error",
            message:
              "The active broadcast changed. Discard the old draft before editing the new broadcast.",
          },
        };
      }
      return {
        session: refreshedSession(previous, event.settings),
        operation: { status: "idle" },
      };
    }
    case "saveStarted":
      return !state.session ||
        state.operation.status === "loading" ||
        state.operation.status === "saving"
        ? state
        : { ...state, operation: { status: "saving" } };
    case "saveSucceeded":
      return state.operation.status === "saving"
        ? {
            session: createStreamDetailsSession(event.submitted),
            operation: { status: "saved" },
          }
        : state;
    case "saveFailed":
      return state.operation.status === "saving"
        ? { ...state, operation: { status: "error", message: event.message } }
        : state;
  }
}

type Entry = {
  accountId: string;
  active: boolean;
  connectedAt: number | null;
  generation: number;
  state: StreamDetailsState;
};
export type StreamDetailsEntries = Partial<Record<AccountProvider, Entry>>;

/** Keep drafts through disconnect, but no operation may cross an account lifetime. */
export function reconcileStreamDetails(
  entries: StreamDetailsEntries,
  accounts: readonly AccountConnection[] = [],
): StreamDetailsEntries {
  let next = entries;
  const connected = connectedPlatforms(accounts);
  for (const provider of ["twitch", "youtube", "kick"] as const) {
    const account = connected.find((account) => account.provider === provider);
    const accountId = account?.accountId;
    const connectedAt = account?.connectedAt ?? null;
    const entry = entries[provider];
    const retainedId = accountId ?? entry?.accountId;
    if (!retainedId) continue;
    if (
      entry &&
      entry.active === Boolean(accountId) &&
      entry.connectedAt === connectedAt &&
      (!accountId || entry.accountId === accountId)
    )
      continue;
    const previous =
      entry && (!accountId || accountId === entry.accountId)
        ? entry.state
        : emptyStreamDetails;
    const state =
      previous.operation.status === "loading" ||
      previous.operation.status === "saving"
        ? { ...previous, operation: { status: "idle" as const } }
        : previous;
    next = {
      ...next,
      [provider]: {
        accountId: retainedId,
        active: Boolean(accountId),
        connectedAt,
        generation: (entry?.generation ?? 0) + 1,
        state,
      },
    };
  }
  return next;
}

export function updateStreamDetails(
  entries: StreamDetailsEntries,
  provider: AccountProvider,
  owner: Entry,
  update: SetStateAction<StreamDetailsState>,
): StreamDetailsEntries {
  const current = entries[provider];
  // React can replay a queued edit against state from before its account mounted.
  // Start from the mounted editor's state in that case, and reject older lifetimes.
  const entry =
    !current || current.generation < owner.generation ? owner : current;
  if (!entry.active || entry.generation !== owner.generation) return entries;
  const state = typeof update === "function" ? update(entry.state) : update;
  return state === current?.state && entry === current
    ? entries
    : { ...entries, [provider]: { ...entry, state } };
}
