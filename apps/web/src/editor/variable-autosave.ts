import { validateVariables, type VariableDefinition } from "@stream3/contracts";

export type VariableDraft = {
  definitions: VariableDefinition[];
  status: "idle" | "pending" | "saving" | "saved" | "invalid" | "error";
  error: string;
};
const signature = (definitions: VariableDefinition[]) =>
  JSON.stringify(definitions);

/** Keeps typing independent of polling and serializes writes while retaining newer edits. */
export class VariableAutosave {
  state: VariableDraft;
  private saved: string;
  private observed: string;
  private awaitingEcho = false;
  private timer?: ReturnType<typeof setTimeout>;
  private saving = false;
  private ready = false;
  private enabled = true;
  private listeners = new Set<() => void>();
  constructor(
    definitions: VariableDefinition[],
    private metricKeys: string[],
    private save: (definitions: VariableDefinition[]) => Promise<unknown>,
  ) {
    this.saved = this.observed = signature(definitions);
    this.state = { definitions, status: "idle", error: "" };
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.state;
  private update(patch: Partial<VariableDraft>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  configure(metricKeys: string[], save: typeof this.save, enabled: boolean) {
    const metricsChanged =
      JSON.stringify(metricKeys) !== JSON.stringify(this.metricKeys);
    this.metricKeys = metricKeys;
    this.save = save;
    if (this.enabled !== enabled) {
      this.enabled = enabled;
      clearTimeout(this.timer);
      if (enabled && signature(this.state.definitions) !== this.saved)
        this.edit(this.state.definitions);
    } else if (enabled && metricsChanged) this.edit(this.state.definitions);
  }
  receive(definitions: VariableDefinition[]) {
    const next = signature(definitions);
    if (next === this.saved) {
      this.awaitingEcho = false;
      this.observed = next;
      return;
    }
    if (next === this.observed) return;
    this.observed = next;
    if (
      this.saving ||
      this.awaitingEcho ||
      signature(this.state.definitions) !== this.saved
    )
      return;
    this.saved = next;
    this.update({ definitions, status: "idle", error: "" });
  }
  edit(definitions: VariableDefinition[], delay = 400) {
    clearTimeout(this.timer);
    this.ready = false;
    this.update({ definitions });
    try {
      validateVariables(definitions, this.metricKeys);
    } catch (error) {
      this.update({ status: "invalid", error: (error as Error).message });
      return;
    }
    if (signature(definitions) === this.saved && !this.saving) {
      this.update({ status: this.saving ? "saving" : "saved", error: "" });
      return;
    }
    this.update({ status: this.saving ? "saving" : "pending", error: "" });
    if (!this.enabled) return;
    this.timer = setTimeout(() => {
      this.ready = true;
      void this.flush();
    }, delay);
  }
  retry = () => this.edit(this.state.definitions, 0);
  private async flush() {
    if (this.saving || !this.ready || !this.enabled) return;
    const definitions = this.state.definitions;
    const current = signature(definitions);
    try {
      validateVariables(definitions, this.metricKeys);
    } catch (error) {
      this.update({ status: "invalid", error: (error as Error).message });
      return;
    }
    this.ready = false;
    this.saving = true;
    this.update({ status: "saving", error: "" });
    try {
      const result = await this.save(definitions);
      if (result === undefined)
        throw new Error("Variables were not saved. Try again.");
      this.saved = current;
      this.awaitingEcho = true;
      if (signature(this.state.definitions) === current)
        this.update({ status: "saved", error: "" });
    } catch (error) {
      this.update({ status: "error", error: (error as Error).message });
    } finally {
      this.saving = false;
      if (
        signature(this.state.definitions) !== this.saved &&
        this.state.status !== "error"
      ) {
        if (this.ready) void this.flush();
        else if (this.state.status === "saving")
          this.update({ status: "pending" });
      }
    }
  }
  stop() {
    clearTimeout(this.timer);
    // Navigation should not discard a valid edit waiting for its debounce.
    if (this.state.status === "pending" || this.state.status === "saving") {
      this.ready = true;
      void this.flush();
    }
  }
}
