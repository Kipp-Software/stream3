import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import {
  emptyAutomationShowModes,
  type AutomationShowModeChange,
  type AutomationShowModes,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { automationShowModes } from "./schema.ts";
export const readShowModes = (orm: EffectSQLiteNodeDatabase) =>
  orm
    .select()
    .from(automationShowModes)
    .where(eq(automationShowModes.id, "current"))
    .get()
    .pipe(Effect.map((row) => row?.json ?? emptyAutomationShowModes()));
export function changeShowModes(
  state: AutomationShowModes,
  input: AutomationShowModeChange,
): AutomationShowModes {
  if (input.expectedRevision !== state.revision)
    throw new RequestError(
      "Show modes changed. Refresh before continuing.",
      409,
    );
  const change = input.change;
  const next = { ...state, revision: state.revision + 1 };
  switch (change.type) {
    case "save": {
      const name = change.mode.name.trim();
      if (!name) throw new RequestError("Give the show mode a name", 422);
      if (
        !state.modes.some((mode) => mode.id === change.mode.id) &&
        state.modes.length >= 32
      )
        throw new RequestError("Keep at most 32 show modes", 422);
      const mode = {
        ...change.mode,
        name,
        actionIds: [...new Set(change.mode.actionIds)],
      };
      return {
        ...next,
        modes: [...state.modes.filter((item) => item.id !== mode.id), mode],
      };
    }
    case "remove":
      return {
        ...next,
        modes: state.modes.filter((mode) => mode.id !== change.id),
        active:
          state.active.type === "mode" && state.active.id === change.id
            ? { type: "none" }
            : state.active,
      };
    case "activate":
      if (!state.modes.some((mode) => mode.id === change.id))
        throw new RequestError("Show mode no longer exists", 404);
      return { ...next, active: { type: "mode", id: change.id } };
    case "clear":
      return { ...next, active: { type: "none" } };
  }
}
export const saveShowModeChange = (
  orm: EffectSQLiteNodeDatabase,
  input: AutomationShowModeChange,
) =>
  workflow(
    orm.transaction(() =>
      Effect.gen(function* () {
        const next = changeShowModes(yield* readShowModes(orm), input);
        yield* orm
          .insert(automationShowModes)
          .values({ id: "current", json: next })
          .onConflictDoUpdate({
            target: automationShowModes.id,
            set: { json: next },
          });
        return next;
      }),
    ),
  );
