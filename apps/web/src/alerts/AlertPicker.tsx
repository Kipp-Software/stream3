import { SearchPicker } from "../ui/SearchPicker";
import {
  alertCatalog,
  alertEventLabel,
  type AlertDefinition,
  type AlertSettings,
  type MetricsSnapshot,
  type AccountConnection,
} from "@stream3/contracts";
/** Shared searchable, keyboard-operated event picker. The portal escapes panel scroll clipping. */
export function AlertPicker({
  settings,
  metrics,
  disabled,
  onChange,
  catalog: supplied,
  accounts,
  label = "Trigger",
  selectedKey,
}: {
  settings: Partial<AlertSettings>;
  metrics?: MetricsSnapshot;
  disabled?: boolean;
  onChange: (definition: AlertDefinition) => void;
  catalog?: AlertDefinition[];
  label?: string;
  selectedKey?: string;
  accounts?: AccountConnection[];
}) {
  const catalog = supplied ?? alertCatalog(metrics);
  const selected = selectedKey
    ? catalog.find((item) => item.key === selectedKey)
    : catalog.find(
        (item) =>
          item.event === settings.event &&
          item.platform === settings.platform &&
          item.eventType === settings.eventType &&
          (!item.sourceId || item.sourceId === settings.sourceId),
      );
  function availability(item: AlertDefinition) {
    if (!accounts || !item.platform || item.platform === "custom") return "";
    const account = accounts.find(
      (account) => account.provider === item.platform,
    );
    if (!account || account.status !== "connected")
      return "Connect this platform to receive live events.";
    if (
      item.requiredScopeGroups?.some(
        (group) => !group.some((scope) => account.scopes.includes(scope)),
      )
    )
      return "Reconnect in Connections to grant event access.";
    return account.events === "listening"
      ? "Receiving live events."
      : "Event connection is waiting or needs attention.";
  }
  const options = catalog.map((item) => ({
    ...item,
    detail:
      item.event === "threshold"
        ? "Variables"
        : (item.sourceId ?? item.platform ?? "Any platform"),
    help: availability(item),
    searchText: `${item.aliases} ${item.sourceId ?? ""} ${item.platform ?? ""}`,
  }));
  return (
    <SearchPicker
      label={label}
      searchLabel="Find an alert trigger"
      disabled={disabled}
      value={options.find((item) => item.key === selected?.key)}
      fallback={alertEventLabel(settings.event ?? "all", settings.platform)}
      detail={
        settings.event === "threshold"
          ? "Variables"
          : (settings.sourceId ?? settings.platform ?? "Any platform")
      }
      options={options}
      onSelect={onChange}
    />
  );
}
