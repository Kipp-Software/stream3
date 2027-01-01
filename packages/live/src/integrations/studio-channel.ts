import type {
  AutomationRuntimeFields,
  ConnectorOperation,
  StudioApp,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
export type Packet = Record<string, unknown>;
export type Channel = {
  send: (body: Packet) => void;
  /** Resolve once the frame has flushed. The provider gives no receipt. */
  submit: (body: Packet) => Promise<void>;
  exchange: (
    body: Packet,
    matches: (packet: Packet) => boolean,
    write?: boolean,
  ) => Promise<Packet>;
  emit: (
    event: string,
    fields: Record<string, string | number | boolean>,
  ) => void;
};
export type LocalOperation = Extract<
  ConnectorOperation,
  { type: `${StudioApp}-${string}` }
>;
export type StudioClient = {
  start: () => Promise<void>;
  receive: (packet: Packet) => void;
  execute: (op: LocalOperation) => Promise<AutomationRuntimeFields>;
};
export function page(
  items: { id: string; name: string; active: boolean }[],
  { page: number, exactName }: { page: number; exactName?: string },
) {
  // The server supplies the full inventory. Resolve against that same response
  // before cutting the requested page so duplicate names are never hidden.
  let selectedId: string | undefined;
  if (exactName !== undefined) {
    for (const item of items) {
      if (item.name !== exactName) continue;
      if (selectedId !== undefined)
        throw new OperationError(
          "failure",
          "More than one item has that exact name. Choose an ID.",
        );
      selectedId = item.id;
    }
    if (!selectedId)
      throw new OperationError(
        "failure",
        "No item has that exact name. Refresh the inventory.",
      );
  }
  return {
    ...(selectedId !== undefined ? { selectedId } : {}),
    total: items.length,
    items: items.slice((number - 1) * 20, number * 20),
  };
}
export function stale(): never {
  throw new OperationError(
    "failure",
    "The selected resource changed. Refresh the list and select it again.",
  );
}
export const accepted = { acknowledged: true };
