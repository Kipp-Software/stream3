import { providerEndpoint } from "@stream3/providers/testing-transport";
import WebSocket, { type RawData } from "ws";
import { setTimeout as sleep } from "node:timers/promises";
import * as Schema from "effect/Schema";
import {
  TwitchIrcMetadataTargetSchema,
  matchesTwitchIrcMetadata,
  twitchIrcMetadataGraceMs,
  twitchIrcMetadataRecordLimit,
  type TwitchIrcMetadataTarget,
  type TwitchIrcMetadataNotice,
  type TwitchIrcMetadataSnapshot,
  type TwitchIrcMetadataStatus,
} from "@stream3/contracts";
import type { AccountSession } from "@stream3/providers/accounts";
import {
  parseTwitchIrcNotice,
  twitchIrcLineByteLimit,
  type TwitchIrcNoticeMessage,
} from "@stream3/providers/twitch-irc-notices";
export const twitchIrcMetadataLimits = Object.freeze({
  payload: 1024 * 1024,
  line: twitchIrcLineByteLimit,
  controls: 128,
  records: twitchIrcMetadataRecordLimit,
  bytes: 2 * 1024 * 1024,
  ttlMs: 60000,
  graceMs: twitchIrcMetadataGraceMs,
});
type Status = Exclude<TwitchIrcMetadataStatus, { status: "disconnected" }>;
type IrcDiagnostic = NonNullable<
  Extract<TwitchIrcMetadataStatus, { status: "degraded" }>["diagnostic"]
>;
/** No raw socket errors, server text or credentials are retained. */
export function twitchIrcTransportDiagnostic(code: unknown): IrcDiagnostic {
  const tls = [
    "CERT_HAS_EXPIRED",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "ERR_TLS_CERT_ALTNAME_INVALID",
  ];
  const network = [
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "ENOTFOUND",
    "EAI_AGAIN",
    "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH",
  ];
  const safe =
    typeof code === "string" && [...tls, ...network].includes(code)
      ? code
      : "TRANSPORT_FAILURE";
  return { phase: tls.includes(safe) ? "tls" : "connect", code: safe };
}
type Reason =
  | "authentication"
  | "connection"
  | "protocol"
  | "capacity"
  | "login-unavailable";
export type TwitchIrcMetadataOptions = {
  accountId: string;
  session: () => Promise<AccountSession>;
  login: () => string | undefined;
  demand: {
    current: () => boolean;
    subscribe: (listener: () => void) => () => void;
  };
  isCurrent: () => boolean;
  selected?: (kind: TwitchIrcMetadataNotice["kind"]) => boolean;
  changed?: (status: Status) => void;
  /** Test-only localhost override; credentials can never be redirected to another remote host. */
  endpoint?: string;
  /** Tests use the same monotonic domain for supplied arrival deadlines. */
  monotonic?: () => number;
};
const unavailable = Object.freeze({ status: "unavailable" as const });
function endpoint(value: string | undefined): string {
  if (value === undefined) return "wss://irc-ws.chat.twitch.tv:443";
  const parsed = new URL(value);
  if (
    !["ws:", "wss:"].includes(parsed.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    parsed.search
  )
    throw Error("IRC test endpoint must be localhost.");
  return parsed.href;
}
const key = (value: { receivingChannelId: string; messageId: string }) =>
  JSON.stringify([value.receivingChannelId, value.messageId]);
/** One account resource: selected public metadata only, no event/display intake or runtime. */
export function makeTwitchIrcMetadata(
  options: TwitchIrcMetadataOptions,
  signal: AbortSignal,
) {
  const monotonic = options.monotonic ?? (() => performance.now());
  let stopped = false;
  let phase: Status = { status: "inactive", accountId: options.accountId };
  let active: AbortController | undefined;
  let resolveWake: (() => void) | undefined;
  let wakeVersion = 0;
  let demanded = options.demand.current();
  const selection = () =>
    (["watch-streak", "sub-gift", "resub", "chat"] as const)
      .filter((kind) => options.selected?.(kind) ?? true)
      .join(",");
  let selectedKinds = selection();
  const records = new Map<
    string,
    {
      notice: TwitchIrcMetadataNotice;
      first: number;
      bytes: number;
      conflicted: boolean;
    }
  >();
  let bytes = 0;
  let waiter:
    | {
        target: TwitchIrcMetadataTarget;
        deadline: number;
        resolve: (value: TwitchIrcMetadataSnapshot) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined;
  const current = () => {
    try {
      return !stopped && !signal.aborted && options.isCurrent();
    } catch {
      return false;
    }
  };
  function settle(value: TwitchIrcMetadataSnapshot = unavailable) {
    const pending = waiter;
    if (!pending) return;
    waiter = undefined;
    clearTimeout(pending.timer);
    pending.resolve(value);
  }
  function clear() {
    records.clear();
    bytes = 0;
    settle();
  }
  function prune() {
    const now = monotonic();
    for (const [id, row] of records) {
      if (now - row.first < twitchIrcMetadataLimits.ttlMs) break;
      records.delete(id);
      bytes -= row.bytes;
    }
  }
  function status(): Status {
    prune();
    return Object.freeze(
      phase.status === "ready" || phase.status === "degraded"
        ? { ...phase, entries: records.size }
        : { ...phase },
    );
  }
  function publish(next: Status) {
    const changed =
      next.status !== phase.status ||
      ("reason" in next ? next.reason : undefined) !==
        ("reason" in phase ? phase.reason : undefined) ||
      JSON.stringify("diagnostic" in next ? next.diagnostic : undefined) !==
        JSON.stringify("diagnostic" in phase ? phase.diagnostic : undefined);
    if (next.status !== "ready") settle();
    phase = next;
    if (changed) options.changed?.(status());
  }
  const degraded = (reason: Reason, diagnostic?: IrcDiagnostic) =>
    publish({
      status: "degraded",
      accountId: options.accountId,
      entries: records.size,
      reason,
      ...(diagnostic
        ? { diagnostic }
        : phase.status === "degraded" &&
            phase.reason === reason &&
            phase.diagnostic
          ? { diagnostic: phase.diagnostic }
          : {}),
    });
  function close() {
    if (stopped) return;
    stopped = true;
    wakeVersion++;
    active?.abort();
    clear();
    resolveWake?.();
    resolveWake = undefined;
    publish({ status: "inactive", accountId: options.accountId });
  }
  function change() {
    const next = options.demand.current();
    const kinds = selection();
    if (next === demanded && kinds === selectedKinds && current()) return;
    demanded = next;
    selectedKinds = kinds;
    wakeVersion++;
    active?.abort();
    clear();
    resolveWake?.();
    resolveWake = undefined;
  }
  const unsubscribe = options.demand.subscribe(change);
  signal.addEventListener("abort", close, { once: true });
  if (signal.aborted) close();
  function waitChange(version: number) {
    return new Promise<void>((resolve) => {
      if (stopped || version !== wakeVersion) {
        resolve();
        return;
      }
      resolveWake = resolve;
    });
  }
  function lookup(
    target: TwitchIrcMetadataTarget,
  ): TwitchIrcMetadataSnapshot | undefined {
    const row = records.get(key(target));
    if (!row) return undefined;
    return row.conflicted || !matchesTwitchIrcMetadata(target, row.notice)
      ? unavailable
      : Object.freeze({ status: "matched" as const, notice: row.notice });
  }
  function remember(notice: TwitchIrcMetadataNotice, receivedAt: number) {
    if (notice.receivingChannelId !== options.accountId) return;
    prune();
    const id = key(notice),
      prior = records.get(id);
    if (prior) {
      if (JSON.stringify(prior.notice) !== JSON.stringify(notice))
        prior.conflicted = true;
    } else {
      const size = Buffer.byteLength(JSON.stringify(notice));
      if (
        records.size >= twitchIrcMetadataLimits.records ||
        bytes + size > twitchIrcMetadataLimits.bytes
      )
        return false;
      records.set(id, {
        notice,
        first: receivedAt,
        bytes: size,
        conflicted: false,
      });
      bytes += size;
    }
    if (waiter && key(waiter.target) === id) {
      const result = lookup(waiter.target);
      if (result) settle(receivedAt <= waiter.deadline ? result : unavailable);
    }
    return true;
  }
  async function capture(
    value: TwitchIrcMetadataTarget,
    deadline: number,
  ): Promise<TwitchIrcMetadataSnapshot> {
    let target: TwitchIrcMetadataTarget;
    try {
      target = Schema.decodeUnknownSync(TwitchIrcMetadataTargetSchema)(
        structuredClone(value),
      );
    } catch {
      return unavailable;
    }
    if (
      !Number.isFinite(deadline) ||
      target.accountId !== options.accountId ||
      !current() ||
      !demanded ||
      (options.selected && !options.selected(target.kind)) ||
      phase.status !== "ready"
    )
      return unavailable;
    prune();
    const cached = lookup(target);
    if (cached) return cached;
    const remaining = Math.min(
      twitchIrcMetadataLimits.graceMs,
      deadline - monotonic(),
    );
    if (
      remaining <= 0 ||
      waiter ||
      records.size >= twitchIrcMetadataLimits.records ||
      bytes >= twitchIrcMetadataLimits.bytes
    )
      return unavailable;
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(), remaining);
      waiter = { target, deadline, resolve, timer };
    });
  }
  function connect(
    session: AccountSession,
    login: string,
    controller: AbortController,
  ): Promise<Reason> {
    return new Promise((resolve) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(providerEndpoint(endpoint(options.endpoint)), {
          maxPayload: twitchIrcMetadataLimits.payload,
          perMessageDeflate: false,
          handshakeTimeout: 10000,
        });
      } catch {
        resolve("protocol");
        return;
      }
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let partial = "",
        ended = false,
        authenticated = false,
        room = false,
        joined = false,
        ready = false;
      const capabilities = new Set<string>();
      const queue: { message: TwitchIrcNoticeMessage; receivedAt: number }[] =
        [];
      let scheduled = false;
      const timeout = setTimeout(
        () =>
          finish("connection", {
            phase: "registration",
            code: "REGISTRATION_TIMEOUT",
          }),
        10000,
      );
      const abort = () => finish("connection");
      const finish = (reason: Reason, diagnostic?: IrcDiagnostic) => {
        if (ended) return;
        ended = true;
        clearTimeout(timeout);
        controller.signal.removeEventListener("abort", abort);
        queue.length = 0;
        partial = "";
        clear();
        degraded(reason, diagnostic);
        socket.terminate();
        resolve(reason);
      };
      function send(value: string) {
        if (!ended && socket.readyState === WebSocket.OPEN)
          socket.send(value + "\r\n");
      }
      function receive(value: TwitchIrcNoticeMessage, receivedAt: number) {
        if (ended || !current() || !demanded) {
          finish("connection");
          return;
        }
        switch (value.type) {
          case "cap":
            if (!value.ack) {
              finish("authentication");
              return;
            }
            for (const cap of value.capabilities) capabilities.add(cap);
            break;
          case "authenticated":
            if (value.login.toLowerCase() !== login) {
              finish("authentication");
              return;
            }
            authenticated = true;
            if (!joined) {
              joined = true;
              send(`JOIN #${login}`);
            }
            break;
          case "identity":
            if (value.userId !== options.accountId) {
              finish("authentication");
              return;
            }
            break;
          case "room":
            if (
              value.login.toLowerCase() !== login ||
              value.channelId !== options.accountId
            ) {
              finish("protocol");
              return;
            }
            room = true;
            break;
          case "notice":
            if (options.selected && !options.selected(value.notice.kind))
              return;
            if (ready && remember(value.notice, receivedAt) === false)
              finish("capacity");
            return;
          case "reconnect":
            finish("connection");
            return;
          case "server-notice":
            if (!ready) finish("authentication");
            return;
          case "ping":
          case "ignored":
            return;
        }
        if (
          !ready &&
          authenticated &&
          room &&
          capabilities.has("twitch.tv/tags") &&
          capabilities.has("twitch.tv/commands")
        ) {
          ready = true;
          clearTimeout(timeout);
          publish({
            status: "ready",
            accountId: options.accountId,
            entries: records.size,
          });
        }
      }
      function drain() {
        scheduled = false;
        while (queue.length && !ended) {
          const entry = queue.shift()!;
          receive(entry.message, entry.receivedAt);
        }
      }
      socket.on("open", () => {
        if (controller.signal.aborted || !current() || !demanded) {
          finish("connection");
          return;
        }
        send("CAP REQ :twitch.tv/tags twitch.tv/commands");
        send(`PASS oauth:${session.accessToken}`);
        send(`NICK ${login}`);
      });
      socket.on("message", (raw: RawData, isBinary: boolean) => {
        if (ended) return;
        const receivedAt = monotonic();
        try {
          const data = Array.isArray(raw)
            ? Buffer.concat(raw)
            : raw instanceof ArrayBuffer
              ? Buffer.from(raw)
              : raw;
          if (isBinary || data.byteLength > twitchIrcMetadataLimits.payload) {
            finish("capacity");
            return;
          }
          partial += decoder.decode(data, { stream: true });
          let end: number;
          while ((end = partial.indexOf("\r\n")) >= 0) {
            const line = partial.slice(0, end);
            partial = partial.slice(end + 2);
            if (Buffer.byteLength(line) > twitchIrcMetadataLimits.line) {
              finish("capacity");
              return;
            }
            const parsed = parseTwitchIrcNotice(line);
            if (parsed.type === "ping") {
              send(`PONG :${parsed.value}`);
              continue;
            }
            if (parsed.type === "ignored") continue;
            if (
              parsed.type === "notice" &&
              options.selected &&
              !options.selected(parsed.notice.kind)
            )
              continue;
            if (queue.length >= twitchIrcMetadataLimits.controls) {
              finish("capacity");
              return;
            }
            queue.push({ message: parsed, receivedAt });
          }
          if (/\n|\r(?!$)/.test(partial)) {
            finish("protocol");
            return;
          }
          if (Buffer.byteLength(partial) > twitchIrcMetadataLimits.line) {
            finish("capacity");
            return;
          }
          if (queue.length && !scheduled) {
            scheduled = true;
            queueMicrotask(drain);
          }
        } catch {
          finish("protocol");
        }
      });
      socket.on("error", (error: Error & { code?: string }) =>
        finish(
          error.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
            ? "capacity"
            : "connection",
          twitchIrcTransportDiagnostic(error.code),
        ),
      );
      socket.on("close", (code) =>
        finish(code === 1009 ? "capacity" : "connection", {
          phase: "close",
          code: String(code),
        }),
      );
      controller.signal.addEventListener("abort", abort, { once: true });
      if (controller.signal.aborted) abort();
    });
  }
  const closed = (async () => {
    let failures = 0;
    while (!stopped) {
      const version = wakeVersion;
      if (!current()) {
        close();
        break;
      }
      if (!demanded) {
        publish({ status: "inactive", accountId: options.accountId });
        await waitChange(version);
        continue;
      }
      const controller = new AbortController();
      active = controller;
      try {
        const session = await options.session();
        if (controller.signal.aborted || !current() || !demanded) continue;
        if (
          session.provider !== "twitch" ||
          session.accountId !== options.accountId ||
          typeof session.accessToken !== "string" ||
          session.accessToken.length === 0 ||
          session.accessToken.length > 8192 ||
          /[\s\p{Cc}\p{Cf}]/u.test(session.accessToken)
        ) {
          degraded("authentication");
          await waitChange(version);
          continue;
        }
        if (!session.scopes.includes("chat:read")) {
          publish({
            status: "missing-permission",
            accountId: options.accountId,
          });
          await waitChange(version);
          continue;
        }
        const login = options.login();
        if (login === undefined || !/^[a-z0-9_]{1,25}$/.test(login)) {
          degraded("login-unavailable");
          await waitChange(version);
          continue;
        }
        publish({ status: "connecting", accountId: options.accountId });
        const reason = await connect(session, login, controller);
        if (controller.signal.aborted || !current() || !demanded) continue;
        const observed = status();
        degraded(
          reason,
          observed.status === "degraded" && observed.diagnostic
            ? {
                ...observed.diagnostic,
                retryAt: Date.now() + Math.min(30000, 1000 * 2 ** failures),
              }
            : undefined,
        );
        if (reason === "authentication" || reason === "login-unavailable") {
          await waitChange(version);
          continue;
        }
        await sleep(Math.min(30000, 1000 * 2 ** failures), undefined, {
          signal: controller.signal,
        });
        failures = Math.min(failures + 1, 6);
      } catch {
        if (!controller.signal.aborted && !stopped) {
          degraded("connection");
          try {
            await sleep(Math.min(30000, 1000 * 2 ** failures), undefined, {
              signal: controller.signal,
            });
            failures = Math.min(failures + 1, 6);
          } catch {}
        }
      } finally {
        if (active === controller) active = undefined;
      }
    }
  })().finally(() => {
    unsubscribe();
    signal.removeEventListener("abort", close);
    clear();
  });
  return { capture, status, close, closed };
}
export type TwitchIrcMetadataResource = ReturnType<
  typeof makeTwitchIrcMetadata
>;
