import type { AutomationPlacement } from "./automation-placement";
import * as Schema from "effect/Schema";
import { bindCatalog, defineCatalog } from "./automation-catalog-core";
import { AutomationRuntimeFieldsSchema } from "./automation-value";
export const elgatoMcpOperationSchemas = defineCatalog({
  "stream-deck-mcp-list": Schema.Struct({
    type: Schema.Literal("stream-deck-mcp-list"),
    tool: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  }),
  "stream-deck-mcp-execute": Schema.Struct({
    type: Schema.Literal("stream-deck-mcp-execute"),
    tool: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
    arguments: AutomationRuntimeFieldsSchema,
  }),
});
export type ElgatoMcpOperation =
  (typeof elgatoMcpOperationSchemas)[keyof typeof elgatoMcpOperationSchemas]["Type"];
export const elgatoMcpActionCatalog = bindCatalog(elgatoMcpOperationSchemas, {
  "stream-deck-mcp-list": {
    placement: {
      root: "elgato-stream-deck",
      group: "mcp",
    } satisfies AutomationPlacement,
    label: "List Stream Deck MCP actions",
    output: Schema.Struct({ tools: Schema.String }),
    policy: { effect: "read", retry: "safe" } as const,
    create: (): ElgatoMcpOperation => ({ type: "stream-deck-mcp-list" }),
  },
  "stream-deck-mcp-execute": {
    placement: {
      root: "elgato-stream-deck",
      group: "mcp",
    } satisfies AutomationPlacement,
    label: "Execute Stream Deck MCP action",
    output: Schema.Struct({
      acknowledged: Schema.Boolean,
      result: Schema.String,
    }),
    policy: { effect: "write", retry: "never" } as const,
    create: (): ElgatoMcpOperation => ({
      type: "stream-deck-mcp-execute",
      tool: "",
      arguments: {},
    }),
  },
});
export function isElgatoMcpOperation(value: {
  type: string;
}): value is ElgatoMcpOperation {
  return Object.hasOwn(elgatoMcpOperationSchemas, value.type);
}

export const elgatoMcpDraftOperationSchemas = {
  ...elgatoMcpOperationSchemas,
  "stream-deck-mcp-execute": Schema.Struct({
    type: Schema.Literal("stream-deck-mcp-execute"),
    tool: Schema.String.check(Schema.isMaxLength(200)),
    arguments: AutomationRuntimeFieldsSchema,
  }),
};
