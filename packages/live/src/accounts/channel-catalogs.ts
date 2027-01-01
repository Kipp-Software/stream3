import {
  emotePageSize,
  resourceSnapshot,
  resourcePage,
  snapshotRevision,
  type AutomationCoreOperation,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { ChannelCatalog } from "./emote-observer.ts";

type Query = Extract<AutomationCoreOperation, { type: "emote-catalog" }>;
type Binding = {
  accountId: string;
  current: () => boolean;
  ready: boolean;
  members?: ChannelCatalog;
  cached?: ReturnType<typeof project>;
};
function project(
  members: ChannelCatalog,
  { platform, catalog, accountId }: Query,
) {
  const { resources, revision } = resourceSnapshot(
    Array.from(members.values(), (emote) => ({
      kind: "emote" as const,
      ...emote,
    })),
  );
  return {
    resources,
    revision: snapshotRevision([platform, catalog, accountId, revision]),
  };
}

/** Observer-owned immutable membership. Cache one projection per active binding on first read. */
export class ChannelCatalogs {
  private readonly bindings = new Map<string, Binding>();
  bind(
    provider: Query["platform"],
    catalog: Query["catalog"],
    accountId: string,
    current: () => boolean,
    signal: AbortSignal,
  ) {
    const key = provider + ":" + catalog;
    const binding: Binding = { accountId, current, ready: false };
    const release = () => {
      if (this.bindings.get(key) === binding) this.bindings.delete(key);
      signal.removeEventListener("abort", release);
    };
    if (!signal.aborted && current()) {
      this.bindings.set(key, binding);
      signal.addEventListener("abort", release, { once: true });
    }
    return {
      release,
      health: (status: "connecting" | "observing" | "gap") => {
        binding.ready = status === "observing";
      },
      snapshot: (members: ChannelCatalog) => {
        if (binding.members === members) return;
        binding.members = members;
        binding.cached = undefined;
      },
    };
  }
  read(op: Query, accountId: string) {
    const { platform: provider, catalog } = op;
    const binding = this.bindings.get(provider + ":" + catalog);
    if (
      !binding?.current() ||
      op.accountId !== accountId ||
      accountId !== binding.accountId ||
      !binding.ready ||
      !binding.members
    )
      throw new RequestError(
        "The channel emote catalog is not synchronized. Retry after the observer reconnects.",
        409,
      );
    binding.cached ??= project(binding.members, op);
    const page = resourcePage(binding.cached, op, emotePageSize);
    if (!page)
      throw new RequestError(
        "The channel catalog changed or the page is invalid. Restart from the first page.",
        409,
      );
    return {
      provider,
      catalog,
      accountId,
      total: binding.cached.resources.length,
      ...page,
    };
  }
}
