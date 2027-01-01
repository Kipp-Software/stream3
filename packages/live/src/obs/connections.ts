import { randomUUID } from "node:crypto";
import {
  ObsConnectionDefinitionsSchema,
  ObsConnectionIdSchema,
  ObsConnectionAddressSchema,
  maxObsConnections,
  type ObsConnectionDefinition,
  type ObsProtocolEventName,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import { ObsController, type ObsAutomationEvent } from "./controller.ts";
import type { ObsPasswordVault } from "./vault.ts";

export type { ObsConnectionDefinition } from "@stream3/contracts";
type Options = {
  changed: () => void;
  maintenance: () => boolean;
  showSource: {
    initial?: string;
    save: (id: string | null) => Promise<void>;
  };
  load: () => Promise<readonly ObsConnectionDefinition[]>;
  save: (definitions: readonly ObsConnectionDefinition[]) => Promise<void>;
  vault: (id: string) => ObsPasswordVault;
  readRequestSecret?: (name: string) => Promise<string | null>;
};
type Entry = {
  definition: ObsConnectionDefinition;
  controller: ObsController;
  unsubscribe: () => void;
  explicit: boolean;
};

const savedPasswordError =
  "Could not read the saved OBS password. Unlock the system credential store and reconnect.";
const uniqueName = "Choose a unique name for this OBS connection.";
const uniqueAddress =
  "This OBS address already has a connection. Use that connection instead.";
function endpoint(address: string) {
  if (!Schema.is(ObsConnectionAddressSchema)(address))
    throw new Error(
      "Use a ws:// or wss:// OBS address without credentials, a query or a fragment.",
    );
  const url = new URL(address);
  if (["localhost", "localhost.", "[::1]"].includes(url.hostname))
    url.hostname = "127.0.0.1";
  return url.href;
}

function validateDefinitions(definitions: readonly ObsConnectionDefinition[]) {
  const names = new Set<string>();
  const addresses = new Set<string>();
  const ids = new Set<string>();
  for (const definition of definitions) {
    const name = definition.name.trim().toLowerCase();
    const address = endpoint(definition.address);
    const id = definition.id.toLowerCase();
    if (names.has(name)) throw new Error(uniqueName);
    if (addresses.has(address)) throw new Error(uniqueAddress);
    if (ids.has(id))
      throw new Error("Saved OBS connections have duplicate IDs.");
    names.add(name);
    addresses.add(address);
    ids.add(id);
  }
}

/** Only explicitly named OBS Studio connections live here. Missing or
 * removed identities can never resolve to the local production engine. */
export class ObsConnections {
  private entries = new Map<string, Entry>();
  private listeners = new Set<(event: ObsAutomationEvent) => void>();
  private demand: (id: string) => readonly ObsProtocolEventName[] = () => [];
  private tail: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private closing = false;
  private initialization?: Promise<void>;
  private restoration?: Promise<void>;
  private shutdown?: Promise<void>;

  private selected?: string;

  constructor(private options: Options) {
    this.selected = Schema.decodeUnknownSync(
      Schema.UndefinedOr(ObsConnectionIdSchema),
    )(options.showSource.initial);
  }

  settings() {
    return {
      connections: this.snapshot(),
      ...(this.selected && { showSource: this.selected }),
    };
  }

  selectShow(id: string | null, expected: string | null) {
    return this.change(async () => {
      if ((this.selected ?? null) !== expected)
        throw new RequestError(
          "The live status source changed. Refresh and choose again.",
          409,
        );
      if (id !== null) this.entry(id);
      if (id === expected) return;
      try {
        await this.options.showSource.save(id);
      } catch {
        throw new Error(
          "OBS connection settings could not be saved. Check the Live storage and retry.",
        );
      }
      this.selected = id ?? undefined;
      this.options.changed();
    });
  }

  /** Undefined delegates to stream3. An unavailable target reports unknown. */
  observeShow() {
    if (!this.selected) return;
    const entry = this.entries.get(this.selected);
    if (!entry || this.closing) return {};
    return entry.controller.broadcastObservation;
  }

  private available() {
    if (this.closing || this.options.maintenance())
      throw new RequestError("Live is shutting down.", 503);
  }
  private async change<T>(work: () => Promise<T>): Promise<T> {
    this.available();
    if (this.pending >= 16)
      throw new Error(
        "OBS connection settings are busy. Wait before trying again.",
      );
    this.pending++;
    const task = this.tail.then(async () => {
      await this.initialize();
      this.available();
      return work();
    });
    this.tail = task
      .catch(() => {})
      .finally(() => {
        this.pending--;
      });
    return task;
  }
  private definitions() {
    return [...this.entries.values()].map(({ definition }) => ({
      ...definition,
    }));
  }
  private async save(definitions: readonly ObsConnectionDefinition[]) {
    try {
      await this.options.save(definitions);
    } catch {
      throw new Error(
        "OBS connection settings could not be saved. Check the Live storage and retry.",
      );
    }
  }
  private install(definition: ObsConnectionDefinition) {
    const controller = ObsController.forExternal(
      definition,
      this.options.changed,
      this.options.readRequestSecret,
      () => !this.closing && !this.options.maintenance(),
    );
    controller.setProtocolEventDemand(this.demand(definition.id));
    const entry: Entry = {
      definition: { ...definition },
      controller,
      explicit: false,
      unsubscribe: controller.subscribeAutomation((event) => {
        for (const listener of this.listeners) listener(event);
      }),
    };
    this.entries.set(definition.id, entry);
    return entry;
  }
  /** Validate the entire registry before installing any controllers. A failed
   * load stays latched so later settings edits cannot overwrite unread data. */
  initialize(): Promise<void> {
    if (this.closing) return Promise.resolve();
    return (this.initialization ??= this.load());
  }
  private async load() {
    const loaded = await this.options.load();
    let definitions: readonly ObsConnectionDefinition[];
    try {
      // Decode to the public projection before retaining any persisted row.
      definitions = Schema.decodeUnknownSync(ObsConnectionDefinitionsSchema)(
        loaded,
      );
    } catch {
      throw new Error("Saved OBS connection definitions are invalid.");
    }
    validateDefinitions(definitions);
    if (this.closing) return;
    for (const definition of definitions) this.install(definition);
    if (definitions.length) this.options.changed();
  }
  private async password(definition: ObsConnectionDefinition) {
    try {
      return (
        (await this.options.vault(definition.id).read(definition.address)) ?? ""
      );
    } catch {
      throw new Error(savedPasswordError);
    }
  }
  restore(canRestore: () => boolean = () => true) {
    if (this.closing) return Promise.resolve();
    // Startup keychain prompts do not own the settings queue. Explicit
    // requests, removal or shutdown supersede an outstanding credential read.
    return (this.restoration ??= this.initialize().then(async () => {
      await Promise.all(
        [...this.entries.values()].map(async (entry) => {
          const current = () =>
            !this.closing &&
            !this.options.maintenance() &&
            canRestore() &&
            !entry.explicit &&
            this.entries.get(entry.definition.id) === entry;
          if (!current()) return;
          let password: string;
          try {
            password = await this.password(entry.definition);
          } catch {
            if (current()) entry.controller.failedStartup(savedPasswordError);
            return;
          }
          if (current())
            await entry.controller
              .connect(entry.definition.address, password)
              .catch(() => {});
        }),
      );
    }));
  }
  add(input: { name: string; address: string }, password = "") {
    return this.change(async () => {
      if (this.entries.size >= maxObsConnections)
        throw new Error(
          `At most ${maxObsConnections} OBS connections are supported.`,
        );
      const name = input.name.trim();
      if (!name || name.length > 100)
        throw new Error(
          "Enter an OBS connection name of at most 100 characters.",
        );
      endpoint(input.address);
      const definition = {
        id: randomUUID(),
        name,
        address: new URL(input.address).href,
      };
      const definitions = [...this.definitions(), definition];
      validateDefinitions(definitions);
      const vault = this.options.vault(definition.id);
      let stored = false;
      try {
        await vault.write(definition.address, password);
        stored = true;
        await this.save(definitions);
      } catch (error) {
        // Even a failed vault write may have reached the credential store
        // before its acknowledgement was lost. This UUID is newly reserved.
        try {
          await vault.remove?.();
        } catch {
          throw new Error(
            `OBS settings could not be saved, and credential cleanup failed for connection ${definition.id}. Unlock the system credential store and remove that saved OBS credential.`,
          );
        }
        if (!stored)
          throw new Error(
            "Could not save the OBS password. Unlock the system credential store and retry.",
          );
        throw error;
      }
      if (this.closing) return { ...definition };
      const entry = this.install(definition);
      entry.explicit = true;
      this.options.changed();
      // Keep an offline row and sanitized failure for retry without adding
      // duplicate entries when OBS Studio is stopped or the password is wrong.
      await entry.controller
        .connect(definition.address, password)
        .catch(() => {});
      return { ...definition };
    });
  }
  connect(id: string, password?: string) {
    return this.change(async () => {
      const entry = this.entry(id);
      entry.explicit = true;
      const value = password ?? (await this.password(entry.definition));
      this.available();
      await entry.controller.connect(entry.definition.address, value);
      if (password !== undefined) {
        try {
          await this.options
            .vault(id)
            .write(entry.definition.address, password);
        } catch {
          throw new Error(
            "OBS connected, but the password could not be saved. Unlock the system credential store and reconnect.",
          );
        }
      }
    });
  }
  remove(id: string) {
    return this.change(async () => {
      const entry = this.entry(id);
      await this.save(
        this.definitions().filter((definition) => definition.id !== id),
      );
      this.entries.delete(id);
      entry.unsubscribe();
      const results = await Promise.allSettled([
        entry.controller.close(),
        Promise.resolve().then(() => this.options.vault(id).remove?.()),
      ]);
      this.options.changed();
      if (results.some((result) => result.status === "rejected"))
        throw new Error(
          `OBS connection was removed, but cleanup failed for ${id}. Restart stream3 and check the system credential store for a retained OBS credential.`,
        );
    });
  }
  private entry(id: string) {
    if (this.closing) throw new Error("OBS connections are closed.");
    const entry = this.entries.get(id);
    if (!entry)
      throw new Error(
        "This OBS connection no longer exists. Choose an available connection.",
      );
    return entry;
  }
  resolve(id: string) {
    return this.entry(id).controller;
  }
  snapshot() {
    return [...this.entries.values()].map(({ definition, controller }) => ({
      ...definition,
      connected: controller.state.connected,
      error: controller.state.error,
    }));
  }
  subscribeAutomation(listener: (event: ObsAutomationEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  setProtocolEventDemand(
    select: (id: string) => readonly ObsProtocolEventName[],
  ) {
    this.demand = select;
    for (const { definition, controller } of this.entries.values())
      controller.setProtocolEventDemand(select(definition.id));
  }
  close(): Promise<void> {
    if (this.shutdown) return this.shutdown;
    this.closing = true;
    this.listeners.clear();
    // Disconnect first. Pending settings edits may be awaiting socket replies.
    const controllers = [...this.entries.values()].map((entry) => {
      entry.unsubscribe();
      return entry.controller;
    });
    return (this.shutdown = (async () => {
      const settled = await Promise.allSettled([
        ...controllers.map((controller) => controller.close()),
        this.tail,
        this.initialization?.catch(() => {}),
        this.restoration?.catch(() => {}),
      ]);
      this.entries.clear();
      const failed = settled.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
    })());
  }
}
