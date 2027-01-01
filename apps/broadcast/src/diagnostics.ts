import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { AccountProvider, BroadcastFeed } from "@stream3/contracts";

// Never retain native error text: it can contain full URLs, keys and passwords.
export function relayFailureReason(error: string) {
  error = error.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]+/gi, "[endpoint]");
  if (/too many reordered frames/i.test(error)) return "frame_reordering_limit";
  if (/certificate|tls|ssl|x509/i.test(error)) return "tls_failure";
  if (/auth|denied|reject|401|403/i.test(error)) return "destination_rejected";
  if (/no such host|ENOTFOUND|EAI_AGAIN|dns|lookup/i.test(error))
    return "dns_failure";
  if (/timed? ?out|timeout|ETIMEDOUT/i.test(error)) return "timeout";
  if (/refused|ECONNREFUSED/i.test(error)) return "connection_refused";
  if (/reset|ECONNRESET|broken pipe|EPIPE/i.test(error))
    return "connection_reset";
  if (/unreachable|ENETUNREACH|EHOSTUNREACH/i.test(error))
    return "network_unreachable";
  if (/EOF|closed/i.test(error)) return "connection_closed";
  if (/codec|H264|H265|AAC|unsupported|invalid.*packet/i.test(error))
    return "media_protocol_error";
  return "unclassified_relay_error";
}
type Reason =
  | ReturnType<typeof relayFailureReason>
  | "status_unavailable"
  | "relay_process_exited";
type State = "connecting" | "sending" | "reconnecting" | "failed" | "stopped";
type Route = {
  route: string;
  provider: AccountProvider | "custom";
  feed: BroadcastFeed;
  state: State;
  since: number;
  outage: number | null;
  outageWall: number | null;
  reason: Reason | null;
  lastFailure: Reason | null;
  logged: number;
};
/** Owned by LocalRelay; serialized by its caller, no background queue or timers. */
export class RelayDiagnostics {
  private routes = new Map<string, Route>();
  private session = randomUUID();
  private warned = false;
  constructor(
    private directory: string,
    private now = () => performance.now(),
    private limit = 1024 * 1024,
    private wallNow = () => Date.now(),
  ) {}
  async start(
    id: string,
    provider: AccountProvider | "custom",
    feed: BroadcastFeed,
  ) {
    const now = this.now();
    const route: Route = {
      route: createHash("sha256").update(id).digest("hex").slice(0, 16),
      provider,
      feed,
      state: "connecting",
      since: now,
      outage: null,
      outageWall: null,
      reason: null,
      lastFailure: null,
      logged: now,
    };
    this.routes.set(id, route);
    await this.write(route, "connecting", 0);
  }
  async observe(id: string, state: State, reason: Reason | null = null) {
    const route = this.routes.get(id);
    if (!route) return;
    const now = this.now();
    const changed = route.state !== state || route.reason !== reason;
    if (
      state !== "sending" &&
      state !== "stopped" &&
      route.state === "sending"
    ) {
      route.outage = now;
      route.outageWall = this.wallNow();
    }
    if (!changed && (route.outage === null || now - route.logged < 30_000))
      return;
    const duration = Math.max(0, now - (route.outage ?? route.since));
    const event =
      state === "sending"
        ? route.outage === null
          ? "connected"
          : "recovered"
        : state;
    route.state = state;
    route.reason = reason;
    if (reason) route.lastFailure = reason;
    route.logged = now;
    await this.write(route, event, duration);
    if (state === "sending") {
      route.outage = null;
      route.outageWall = null;
    }
    if (state === "stopped") this.routes.delete(id);
  }
  async stop(id: string) {
    await this.observe(id, "stopped");
  }
  async close() {
    for (const id of this.routes.keys()) await this.stop(id);
  }
  private async write(route: Route, event: string, durationMs: number) {
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const file = join(this.directory, "relay-events.jsonl");
      const line =
        JSON.stringify({
          timestamp: new Date(this.wallNow()).toISOString(),
          session: this.session,
          route: route.route,
          provider: route.provider,
          feed: route.feed,
          event,
          reason: route.reason,
          lastFailure: route.lastFailure,
          durationMs,
          outageStartedAt:
            route.outageWall === null
              ? null
              : new Date(route.outageWall).toISOString(),
        }) + "\n";
      const size = await stat(file).then(
        (s) => s.size,
        (error) => {
          if (error.code === "ENOENT") return 0;
          throw error;
        },
      );
      if (size + Buffer.byteLength(line) > this.limit)
        await rename(file, join(this.directory, "relay-events.previous.jsonl"));
      await appendFile(file, line, { mode: 0o600 });
      this.warned = false;
    } catch {
      // Diagnostics must never stop delivery or leak a native error into host logs.
      if (!this.warned)
        console.warn(
          "Relay diagnostics could not be saved; broadcast delivery continues.",
        );
      this.warned = true;
    }
  }
}
