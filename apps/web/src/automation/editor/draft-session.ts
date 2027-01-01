import type { ApiInput, ApiOutput } from "@stream3/contracts";
import {
  acknowledgeActionSave,
  emptyActionDrafts,
  recoverActionDrafts,
  serializeActionDrafts,
  type ActionDrafts,
} from "./drafts";

type SaveInput = ApiInput<"/api/automation-drafts/save">;
type Saved = ApiOutput<"/api/automation-drafts/save">;
export type DraftSessionState = {
  drafts: ActionDrafts;
  recovery:
    | { type: "pending" }
    | { type: "ready"; error: string | null }
    | { type: "unavailable"; error: string };
  save: { type: "idle" } | { type: "saving"; actionId: string };
};

/** Owns recovery writes and save acknowledgements for one host session */
export class ActionDraftSession {
  private closed = false;
  private state: DraftSessionState = {
    drafts: emptyActionDrafts,
    recovery: { type: "pending" },
    save: { type: "idle" },
  };
  constructor(
    private readonly options: {
      storage: Pick<Storage, "getItem" | "setItem">;
      key: string;
      save: (input: SaveInput) => Promise<Saved>;
      changed: (state: DraftSessionState) => void;
    },
  ) {}

  get snapshot() {
    return this.state;
  }

  recover() {
    if (this.closed || this.state.recovery.type !== "pending") return;
    try {
      this.publish({
        ...this.state,
        drafts: recoverActionDrafts(
          this.options.storage.getItem(this.options.key),
        ),
        recovery: { type: "ready", error: null },
      });
    } catch {
      this.publish({
        ...this.state,
        recovery: {
          type: "unavailable",
          error:
            "The recovered drafts could not be loaded. The recovery copy has been kept; new edits will remain in memory until saved.",
        },
      });
    }
  }

  update(change: ActionDrafts | ((current: ActionDrafts) => ActionDrafts)) {
    if (this.closed) return;
    const drafts =
      typeof change === "function" ? change(this.state.drafts) : change;
    if (drafts === this.state.drafts) return;
    let recovery = this.state.recovery;
    if (recovery.type === "ready") {
      try {
        this.options.storage.setItem(
          this.options.key,
          serializeActionDrafts(drafts),
        );
        recovery = { type: "ready", error: null };
      } catch {
        recovery = {
          type: "ready",
          error:
            "Draft recovery is unavailable. Keep this page open until you save.",
        };
      }
    }
    this.publish({ ...this.state, drafts, recovery });
  }

  async save(input: SaveInput, generation: number) {
    if (this.closed) throw new Error("The draft workspace has closed");
    if (this.state.save.type === "saving")
      throw new Error("Wait for the current action save to finish");
    this.publish({
      ...this.state,
      save: { type: "saving", actionId: input.definition.id },
    });
    try {
      const saved = await this.options.save(input);
      this.update((current) =>
        acknowledgeActionSave(current, saved, generation),
      );
      return saved;
    } finally {
      this.publish({ ...this.state, save: { type: "idle" } });
    }
  }

  close() {
    this.closed = true;
  }

  private publish(state: DraftSessionState) {
    if (this.closed) return;
    this.state = state;
    this.options.changed(state);
  }
}
