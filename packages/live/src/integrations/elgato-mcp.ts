import { createConnection, type Socket } from "node:net";
import { randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import { external } from "@stream3/workflows";
import {
  isAutomationRuntimeText,
  type ElgatoMcpOperation,
  type AutomationRuntimeFields,
} from "@stream3/contracts";

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
/** One local IPC session, following elgatosf/elgato-mcp-server. No mutation replay. */
export const makeElgatoMcp = Effect.fn(function* (
  options: { path?: string; platform?: NodeJS.Platform } = {},
) {
  const platform = options.platform ?? process.platform;
  const path =
    options.path ??
    (platform === "win32"
      ? "\\\\.\\pipe\\elgato-mcp-streamdeck"
      : "/tmp/elgato-mcp-streamdeck.sock");
  let socket: Socket | undefined;
  let connecting: Promise<Socket> | undefined;
  let closed = false;
  const pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  function fail(error: Error) {
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  }
  const connect = (): Promise<Socket> => {
    if (closed) return Promise.reject(Error("Stream Deck MCP owner closed"));
    if (!options.path && platform !== "darwin" && platform !== "win32")
      return Promise.reject(Error("Stream Deck MCP requires macOS or Windows"));
    if (socket && !socket.destroyed && !socket.connecting)
      return Promise.resolve(socket);
    if (connecting) return connecting;
    connecting = new Promise<Socket>((resolve, reject) => {
      const active = createConnection(path);
      socket = active;
      let buffer = "";
      const decoder = new TextDecoder();
      const timer = setTimeout(
        () => active.destroy(Error("Stream Deck MCP connection timed out")),
        3000,
      );
      active.once("connect", () => {
        clearTimeout(timer);
        resolve(active);
      });
      active.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
        fail(error);
      });
      active.on("close", () => {
        clearTimeout(timer);
        if (socket === active) {
          socket = undefined;
          fail(
            Error(
              "Stream Deck MCP disconnected; dispatched outcome may be unknown",
            ),
          );
        }
        reject(Error("Stream Deck MCP connection closed"));
      });
      active.on("data", (chunk) => {
        buffer +=
          typeof chunk === "string"
            ? chunk
            : decoder.decode(chunk, { stream: true });
        if (Buffer.byteLength(buffer) > 1024 * 1024) {
          active.destroy(Error("Stream Deck MCP frame exceeds 1 MiB"));
          return;
        }
        let index: number;
        while ((index = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, index);
          buffer = buffer.slice(index + 1);
          if (!line.trim()) continue;
          let message: Record<string, unknown>;
          try {
            message = record(JSON.parse(line));
          } catch {
            active.destroy(Error("Malformed Stream Deck MCP response"));
            return;
          }
          if (typeof message.id !== "string") continue;
          if (message.method === "elicitation/create") {
            active.write(
              JSON.stringify({
                id: message.id,
                method: "elicitation/response",
                result: { action: "decline" },
              }) + "\n",
            );
            continue;
          }
          const waiting = pending.get(message.id);
          if (!waiting) continue;
          pending.delete(message.id);
          if (message.error)
            waiting.reject(
              Error(
                typeof record(message.error).message === "string"
                  ? (record(message.error).message as string)
                  : "Stream Deck MCP request failed",
              ),
            );
          else if (!("result" in message))
            waiting.reject(Error("Stream Deck MCP response has no result"));
          else waiting.resolve(message.result);
        }
      });
    }).finally(() => {
      connecting = undefined;
    });
    return connecting;
  };
  async function request(body: Record<string, unknown>, signal: AbortSignal) {
    signal.throwIfAborted();
    if (pending.size >= 16)
      throw Error("Stream Deck MCP is busy (16 requests)");
    const active = await connect();
    signal.throwIfAborted();
    if (pending.size >= 16)
      throw Error("Stream Deck MCP is busy (16 requests)");
    const id = randomUUID();
    return new Promise<unknown>((resolve, reject) => {
      const finish = (error?: Error, result?: unknown) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        pending.delete(id);
        if (error) reject(error);
        else resolve(result);
      };
      const abort = () =>
        finish(
          Error("Stream Deck MCP cancelled; dispatched outcome may be unknown"),
        );
      const timer = setTimeout(
        () =>
          finish(
            Error(
              "Stream Deck MCP timed out; dispatched outcome may be unknown",
            ),
          ),
        10000,
      );
      pending.set(id, {
        resolve: (value) => finish(undefined, value),
        reject: (error) => finish(error),
      });
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) {
        abort();
        return;
      }
      if (active.writableLength > 65536) {
        finish(Error("Stream Deck MCP output buffer full"));
        return;
      }
      active.write(JSON.stringify({ ...body, id }) + "\n", (error) => {
        if (error) finish(error);
      });
    });
  }
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      socket?.destroy();
      fail(Error("Stream Deck MCP stopped"));
    }),
  );
  return {
    execute: (operation: ElgatoMcpOperation) =>
      external(async (signal): Promise<AutomationRuntimeFields> => {
        const result = record(await request({ method: "tools_list" }, signal));
        if (!Array.isArray(result.tools) || result.tools.length > 100)
          throw Error(
            "Stream Deck MCP requires a tool list of at most 100 actions",
          );
        const tools = result.tools.map(record);
        if (
          tools.some(
            (tool) =>
              typeof tool.name !== "string" ||
              tool.name.length === 0 ||
              tool.name.length > 200 ||
              typeof tool.inputSchema !== "object" ||
              tool.inputSchema === null ||
              Array.isArray(tool.inputSchema),
          )
        )
          throw Error("Invalid Stream Deck MCP tool catalog");
        if (operation.type === "stream-deck-mcp-list") {
          if (
            operation.tool &&
            !tools.some((tool) => tool.name === operation.tool)
          )
            throw Error("Stream Deck MCP action unavailable");
          const value = JSON.stringify(
            operation.tool
              ? tools
                  .filter((tool) => tool.name === operation.tool)
                  .map((tool) => ({
                    name: tool.name,
                    inputSchema: tool.inputSchema,
                  }))
              : tools.map((tool) => ({ name: tool.name })),
          );
          if (!isAutomationRuntimeText(value))
            throw Error(
              "Stream Deck MCP tool catalog exceeds the 10,000 character result limit",
            );
          return { tools: value };
        }
        if (!tools.some((tool) => tool.name === operation.tool))
          throw Error(
            "Stream Deck MCP action is unavailable; list actions again",
          );
        // Stream Deck owns its advertised schema and validates arguments. A discovery read never dispatches a tool.
        const outputValue = await request(
          {
            method: "call_tool",
            toolName: operation.tool,
            arguments: operation.arguments,
          },
          signal,
        );
        if (
          typeof outputValue !== "object" ||
          outputValue === null ||
          Array.isArray(outputValue)
        )
          throw Error(
            "Malformed Stream Deck MCP acknowledgement; dispatched outcome is unknown",
          );
        const output = record(outputValue);
        if (output.error)
          throw Error(
            (typeof output.error === "string"
              ? output.error
              : JSON.stringify(output.error)
            ).slice(0, 2000),
          );
        const value = JSON.stringify(output);
        if (!isAutomationRuntimeText(value))
          throw Error(
            "Stream Deck MCP action completed but its result exceeds 10,000 characters; do not retry automatically",
          );
        return { acknowledged: true, result: value };
      }),
  };
});
