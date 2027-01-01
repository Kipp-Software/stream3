import { copyText } from "../clipboard";
import { useNotice } from "../ui/Notifications";
import * as stylex from "@stylexjs/stylex";
import {
  ChevronLeft,
  ChevronRight,
  Link,
  Search,
  X,
  MonitorCog,
  PanelsTopLeft,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { InlineAutocomplete } from "../ui/InlineAutocomplete";
import { IconButton } from "../ui/Button";
import { Toggle } from "../ui/Toggle";
import { Modal } from "../ui/Dialog";
import { EmptyState } from "../ui/EmptyState";
import { Keycap } from "../ui/Keycap";
import { Text } from "../ui/Text";
import { colors, space, type } from "../ui/tokens.stylex";
import {
  connectionPages,
  connectionTools,
  elgatoPanels,
} from "../connections/destinations";
import {
  platformNames,
  studioLinkUrl,
  type Snapshot,
  type StudioLink,
} from "@stream3/contracts";
import { PlatformIcon } from "../ui/PlatformIcon";
import type { AutomationTarget } from "../automation/Workspace";
import { automationViews, sharingSections } from "../automation/destinations";
import { destinations, type Page } from "./navigation";
import type { ConnectionTarget } from "../connections/ConnectionsPage";
import { providers } from "./setup";

export function WorkspaceJump({
  overlays,
  busy,
  go,
  openOverlay,
  openConnection,
  openAutomation,
  openDevice,
  onClose,
}: {
  overlays: Snapshot["overlays"];
  busy: boolean;
  go: (page: Page) => void;
  openOverlay: (id: string) => void;
  openConnection: (target: ConnectionTarget) => void;
  openDevice: (id: (typeof elgatoPanels)[number]["id"]) => void;
  openAutomation: (target: AutomationTarget) => void;
  onClose: () => void;
}) {
  const items: JumpItem[] = [
    ...destinations.map(({ id, label, icon: Icon, keywords }) => ({
      id,
      label,
      keywords,
      icon: <Icon size={16} />,
      group: "Workspace",
      link: { page: id } as const,
      onSelect: () => go(id),
    })),
    ...connectionPages
      .filter((page) => page.group !== "Channels")
      .map(({ id, name, icon: Icon }) => ({
        id: `connection-${id}`,
        label: name,
        group: "Connections",
        keywords:
          id === "obs"
            ? "engine permissions scenes camera microphone screen"
            : id === "obs-studio"
              ? "external websocket automation connections"
              : id === "remote"
                ? "pair phone"
                : undefined,
        icon: <Icon size={16} />,
        link: { page: "connections", target: { id } } as const,
        onSelect: () => openConnection({ id }),
      })),
    ...providers.flatMap((id) =>
      (["channel", "bot"] as const).map((role) => ({
        id: `${id}-${role}`,
        label: `${platformNames[id]} ${role}`,
        group: "Connections",
        keywords: role === "bot" ? "chat" : "broadcast account",
        icon: <PlatformIcon platform={id} size={16} decorative />,
        link: { page: "connections", target: { id, role } } as const,
        onSelect: () => openConnection({ id, role }),
      })),
    ),
    ...connectionTools.map(({ id, name, owner, icon: Icon }) => ({
      id: `tool-${id}`,
      label: name,
      group: connectionPages.find((page) => page.id === owner)!.name,
      icon: <Icon size={16} />,
      keywords: "connections tools",
      link: { page: "connections", target: { id: owner, tool: id } } as const,
      onSelect: () => openConnection({ id: owner, tool: id }),
    })),
    ...automationViews
      .filter((item) => item.value !== "sharing")
      .map(({ value, label, icon: Icon }) => ({
        id: `automations-${value}`,
        label,
        group: "Automations",
        icon: <Icon size={16} />,
        link: { page: "automations", target: { view: value } } as const,
        onSelect: () => openAutomation({ view: value }),
      })),
    ...sharingSections.map(({ value, label, icon: Icon }) => ({
      id: `sharing-${value}`,
      label,
      group: "Data & sharing",
      icon: <Icon size={16} />,
      keywords: value === "values" ? "variables metrics" : "automations",
      link: {
        page: "automations",
        target: { view: "sharing", section: value },
      } as const,
      onSelect: () => openAutomation({ view: "sharing", section: value }),
    })),
    ...elgatoPanels.map(({ id, name }) => ({
      id: "device-" + id,
      label: name,
      group: "Devices & services",
      keywords: "elgato",
      icon: <MonitorCog size={16} />,
      link: { page: "devices", device: id } as const,
      onSelect: () => openDevice(id),
    })),
    ...overlays
      .filter((overlay) => !overlay.archived && !overlay.trashed)
      .map((overlay) => ({
        id: `overlay-${overlay.id}`,
        label: overlay.name,
        group: "Overlays",
        icon: <PanelsTopLeft size={16} />,
        disabled: busy,
        onSelect: () => openOverlay(overlay.id),
      })),
  ];
  return <QuickJump items={items} onClose={onClose} />;
}

export type JumpItem = {
  id: string;
  label: string;
  group: string;
  icon: ReactNode;
  onSelect: () => void;
  keywords?: string;
  disabled?: boolean;
  link?: StudioLink;
};

const pageSize = 50;

function search(items: readonly JumpItem[], query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return items;
  const words = term.split(/\s+/);
  const exact: JumpItem[] = [];
  const prefix: JumpItem[] = [];
  const other: JumpItem[] = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    if (label === term) exact.push(item);
    else if (label.startsWith(term)) prefix.push(item);
    else {
      const text =
        `${label} ${item.group} ${item.keywords ?? ""}`.toLowerCase();
      if (words.every((word) => text.includes(word))) other.push(item);
    }
  }
  return [...exact, ...prefix, ...other];
}

export function QuickJump({
  items,
  onClose,
}: {
  items: readonly JumpItem[];
  onClose: () => void;
}) {
  const notice = useNotice();
  const [copyMode, setCopyMode] = useState(false);
  const [copyError, setCopyError] = useState(false);
  async function copy(link: StudioLink) {
    try {
      await copyText(studioLinkUrl(link));
      notice("stream3 link copied");
      onClose();
    } catch {
      setCopyError(true);
    }
  }
  const input = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [pageKey, setPageKey] = useState(0);
  const matches = search(
    copyMode ? items.filter((item) => item.link) : items,
    query,
  );
  const start = offset < matches.length ? offset : 0;
  const rows = matches.slice(start, start + pageSize);
  const hasNext = start + pageSize < matches.length;
  useLayoutEffect(() => {
    input.current?.focus();
  }, [pageKey]);

  function turnPage(direction: 1 | -1) {
    if (direction === 1 ? !hasNext : start === 0) return;
    setOffset(start + direction * pageSize);
    // Reset numeric highlight on explicit paging only. Typing on page two
    // returns to page one without replacing the input during composition.
    setPageKey((key) => key + 1);
  }
  function select(item: JumpItem) {
    if (copyMode && item.link) {
      void copy(item.link);
      return;
    }
    onClose();
    item.onSelect();
  }

  return (
    <Modal
      aria-label="Jump to"
      onClose={onClose}
      initialFocus={input}
      dismissOnOutsidePress
      xstyle={styles.dialog}
    >
      <InlineAutocomplete
        key={pageKey}
        input={input}
        label="Jump to"
        listLabel="Destinations"
        placeholder={copyMode ? "Choose a destination to copy…" : "Jump to…"}
        query={query}
        items={rows}
        onQueryChange={(value) => {
          setQuery(value);
          setOffset(0);
        }}
        onPage={turnPage}
        onSelect={select}
        onCopy={(item) => {
          if (item.link) void copy(item.link);
        }}
        trailing={(item) => (copyMode ? <Link size={14} /> : item.group)}
        actions={
          <IconButton
            variant="quiet"
            label="Close"
            shortcut="Esc"
            onClick={onClose}
          >
            <X size={15} />
          </IconButton>
        }
      />
      {!rows.length && (
        <EmptyState icon={<Search size={18} />} title="No matches">
          Try a different name.
        </EmptyState>
      )}
      <div {...stylex.props(styles.footer)}>
        <span {...stylex.props(styles.shortcuts)}>
          <Keycap>↑</Keycap>
          <Keycap>↓</Keycap> Select
          <Keycap>Enter</Keycap> {copyMode ? "Copy" : "Open"}
        </span>
        {items.some((item) => item.link) && (
          <Toggle
            size="small"
            variant={copyMode ? "primary" : "quiet"}
            pressed={copyMode}
            highlight={false}
            title="Choose a destination to copy. Ctrl/⌘ Shift C copies the selected link."
            onPressedChange={(next) => {
              setCopyMode(next);
              setCopyError(false);
              setOffset(0);
              input.current?.focus();
            }}
          >
            <Link size={14} /> Copy link
          </Toggle>
        )}
        {copyError && (
          <Text role="alert" size="small" tone="danger">
            Copy failed
          </Text>
        )}
        <Text as="output" tone="muted" size="small">
          {matches.length > pageSize
            ? `${start + 1}–${start + rows.length} of ${matches.length}`
            : `${matches.length} ${matches.length === 1 ? "result" : "results"}`}
        </Text>
        {matches.length > pageSize && (
          <>
            <IconButton
              variant="quiet"
              label="Previous results"
              shortcut="Page Up"
              disabled={start === 0}
              onClick={() => turnPage(-1)}
            >
              <ChevronLeft size={15} />
            </IconButton>
            <IconButton
              variant="quiet"
              label="Next results"
              shortcut="Page Down"
              disabled={!hasNext}
              onClick={() => turnPage(1)}
            >
              <ChevronRight size={15} />
            </IconButton>
          </>
        )}
      </div>
    </Modal>
  );
}

const styles = stylex.create({
  dialog: {
    top: "16dvh",
    transform: "translateX(-50%)",
    width: 510,
    maxHeight: "min(470px, calc(84dvh - 16px))",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    paddingBottom: 0,
    paddingInline: 0,
  },
  footer: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: space.xs,
    minHeight: 36,
    paddingInline: space.lg,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  shortcuts: {
    display: { default: "flex", "@media (max-width: 390px)": "none" },
    alignItems: "center",
    gap: space.xs,
    marginInlineEnd: "auto",
    color: colors["--muted"],
    fontSize: type.label,
  },
});
