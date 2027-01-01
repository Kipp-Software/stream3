import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { type Stream3Client } from "@stream3/client";
import {
  automationPlacementAvailable,
  configuredElgatoProducts,
  elgatoPlacementAvailable,
  type ElgatoIntegrations,
  type AccountConnection,
  type ApiOutput,
  type AutomationRoot,
  type MetricsSnapshot,
} from "@stream3/contracts";
type CatalogStatus =
  | { type: "loading" }
  | { type: "ready" }
  | { type: "error"; message: string };
function catalogFailure(source: string, reason: unknown): string {
  return `${source}: ${reason instanceof Error ? reason.message : "Request failed"}`;
}
const CatalogContext = createContext<{
  configured: ReadonlySet<AutomationRoot>;
  connections: ApiOutput<"/api/obs/connections">["connections"];
  connectionError: boolean;
  revision: number;
  elgato: ElgatoIntegrations | null;
  status: CatalogStatus;
  retry: () => void;
}>({
  elgato: null,
  connections: [],
  connectionError: false,
  revision: 0,
  configured: new Set(),
  status: { type: "ready" },
  retry: () => {},
});
export function useAutomationObsConnections() {
  const { connections, connectionError, status, retry, revision } =
    useContext(CatalogContext);
  return {
    connections,
    connectionError,
    loading: status.type === "loading",
    retry,
    revision,
  };
}
export function useAutomationCatalogStatus() {
  const { status, retry } = useContext(CatalogContext);
  return { status, retry };
}
export function useAutomationAvailability() {
  const { configured, elgato } = useContext(CatalogContext);
  return (choice: {
    placement: Parameters<typeof automationPlacementAvailable>[0];
  }) =>
    automationPlacementAvailable(choice.placement, configured) &&
    elgatoPlacementAvailable(choice.placement, elgato);
}
/** One configuration read for every picker in the workspace; connection health does not hide drafts. */
export function AutomationCatalogProvider({
  client,
  active,
  accounts,
  metrics,
  children,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  metrics?: MetricsSnapshot;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<CatalogStatus>({
    type: active ? "loading" : "ready",
  });
  const [elgato, setElgato] = useState<ElgatoIntegrations | null>(null);
  const [revision, setRevision] = useState(0);
  const [connections, setConnections] = useState<
    ApiOutput<"/api/obs/connections">["connections"]
  >([]);
  const [connectionError, setConnectionError] = useState(false);
  const [configured, setConfigured] = useState<readonly AutomationRoot[]>([]);
  const sources = metrics?.sources
    .map((source) => `${source.id}:${source.kind}:${source.accountId}`)
    .join("|");
  const [previousRequestInputs, setPreviousRequestInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousRequestInputs === null ||
    !Object.is(previousRequestInputs[0], client) ||
    !Object.is(previousRequestInputs[1], active) ||
    !Object.is(previousRequestInputs[2], sources) ||
    !Object.is(previousRequestInputs[3], revision)
  ) {
    setPreviousRequestInputs([client, active, sources, revision]);
    if (previousRequestInputs?.[0] !== client) setConnections([]);
    if (active) {
      setStatus({ type: "loading" });
    }
  }
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();

    void Promise.allSettled([
      client.request(
        "/api/integrations/list",
        {},
        { signal: controller.signal },
      ),
      client.request(
        "/api/integrations/elgato",
        {},
        { signal: controller.signal },
      ),
      client.request("/api/obs/connections", {}, { signal: controller.signal }),
    ]).then(([integrations, products, obs]) => {
      if (controller.signal.aborted) return;
      if (products.status === "fulfilled") setElgato(products.value);
      if (obs.status === "fulfilled") setConnections(obs.value.connections);
      setConnectionError(obs.status === "rejected");
      const errors = [
        ...(obs.status === "rejected"
          ? ["OBS Studio connections unavailable."]
          : []),
        ...(products.status === "rejected"
          ? [catalogFailure("Elgato settings", products.reason)]
          : []),
        ...(integrations.status === "rejected"
          ? [catalogFailure("Integrations", integrations.reason)]
          : []),
      ];
      setStatus(
        errors.length
          ? { type: "error", message: errors.join(" ") }
          : { type: "ready" },
      );
      if (integrations.status === "fulfilled")
        setConfigured(
          integrations.value.connections.map(
            (connection) => connection.provider,
          ),
        );
    });
    return () => controller.abort();
  }, [client, active, sources, revision]);
  const roots = new Set<AutomationRoot>(configured);
  roots.add("obs");
  if (elgato)
    for (const root of configuredElgatoProducts(elgato)) roots.add(root);
  for (const account of accounts)
    if (account.accountId) roots.add(account.provider);
  for (const source of metrics?.sources ?? [])
    if (source.kind !== "custom" && source.accountId) roots.add(source.kind);
  return (
    <CatalogContext.Provider
      value={{
        configured: roots,
        elgato,
        connections,
        connectionError,
        revision,
        status,
        retry: () => setRevision((value) => value + 1),
      }}
    >
      {children}
    </CatalogContext.Provider>
  );
}
