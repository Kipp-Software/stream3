import type { Stream3Client } from "@stream3/client";

export async function loadAutomationWorkspace(
  client: Stream3Client,
  signal?: AbortSignal,
) {
  const [execution, saved, deployment] = await Promise.all([
    client.request("/api/automations/list", {}, { signal }),
    client.request("/api/automation-drafts/list", {}, { signal }),
    client.request("/api/automation-drafts/deployment", {}, { signal }),
  ]);
  return { execution, saved: saved.drafts, deployment };
}
export type AutomationWorkspaceState = Awaited<
  ReturnType<typeof loadAutomationWorkspace>
>;

/** Polls and action refreshes publish through the same mounted-session owner. */
export function createAutomationWorkspaceReader(
  client: Stream3Client,
  publish: (state: AutomationWorkspaceState) => void,
) {
  const lifetime = new AbortController();
  let current: AbortController | null = null;
  return {
    async refresh(signal?: AbortSignal) {
      if (lifetime.signal.aborted) return;
      current?.abort();
      const request = new AbortController();
      current = request;
      const combined = AbortSignal.any([
        lifetime.signal,
        request.signal,
        ...(signal ? [signal] : []),
      ]);
      try {
        const state = await loadAutomationWorkspace(client, combined);
        if (!combined.aborted) publish(state);
      } catch (error) {
        if (!combined.aborted) throw error;
      } finally {
        request.abort();
        if (current === request) current = null;
      }
    },
    close() {
      lifetime.abort();
      current?.abort();
    },
  };
}
