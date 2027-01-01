import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  communityFieldVisible,
  type CommunityConfiguration,
  type CommunitySetting,
  type PluginOwnerInput,
} from "@stream3/contracts";
import { AppFieldGroups } from "./AppFormFields";
import type { SettingsDraft } from "./CommunitySettings";
import { Select } from "../ui/Select";
import { Inspector } from "../ui/Inspector";
import { Text } from "../ui/Text";
import { TabPanel, TabSelector } from "../ui/PanelTabs";
import { integrationStyles as layout } from "../ui/integration.styles";
import { space, type } from "../ui/tokens.stylex";

type Item = CommunitySetting | PluginOwnerInput;
export function settingLayout(field: Item) {
  return "layout" in field ? field.layout : undefined;
}

/** Keep unpaged settings (including all permissions) in view on every page.
 * Only the editor changes when switching pages. The parent owns the
 * single draft and validates all visible fields together across pages. */
export function SettingsPages<T extends Item>({
  fields,
  page,
  select,
  errors,
  children,
}: {
  fields: readonly T[];
  page: string;
  select: (page: string) => void;
  errors: Readonly<Record<string, string | undefined>>;
  children: (field: T) => ReactNode;
}) {
  const fixed: T[] = [];
  const pages = new Map<string, T[]>();
  for (const field of fields) {
    const name = settingLayout(field)?.page;
    if (!name) fixed.push(field);
    else {
      const list = pages.get(name) ?? [];
      list.push(field);
      pages.set(name, list);
    }
  }
  const alwaysVisible = (
    <AppFieldGroups fields={fixed}>{children}</AppFieldGroups>
  );
  if (!pages.size) return alwaysVisible;
  const options = Array.from(pages, ([value, items]) => ({
    value,
    label: items.some((f) => errors[f.key]) ? value + " · Check fields" : value,
  }));
  const active = pages.has(page) ? page : options[0]!.value;
  const items = pages.get(active)!;
  const accent = items.map((f) => settingLayout(f)?.accent).find(Boolean);
  const content = (
    <section
      key={active}
      aria-label={active}
      {...stylex.props(
        layout.section,
        styles.page,
        accent ? styles.accent(accent) : null,
      )}
    >
      <AppFieldGroups fields={items} grid>
        {(field) => {
          const columns = settingLayout(field)?.columns ?? 1;
          return (
            <div
              key={field.key}
              {...stylex.props(
                styles.cell,
                columns === 3 && styles.third,
                columns === 2 && styles.half,
              )}
            >
              {children(field)}
            </div>
          );
        }}
      </AppFieldGroups>
    </section>
  );
  return (
    <>
      {alwaysVisible}
      {options.length === 1 ? (
        <>
          <h4 {...stylex.props(styles.title)}>{active}</h4>
          {content}
        </>
      ) : options.length > 4 ||
        options.reduce((n, item) => n + item.label.length, 0) > 36 ? (
        <>
          <Select
            aria-label="Settings page"
            filterLabel={options.length > 6 ? "Find page" : undefined}
            value={active}
            options={options}
            onValueChange={select}
          />
          {content}
        </>
      ) : (
        <TabSelector
          label="Settings pages"
          value={active}
          options={options}
          onValueChange={select}
          headerStyle={styles.tabs}
          tabStyle={styles.tab}
        >
          {options.map(({ value }) => (
            <TabPanel key={value} value={value}>
              {value === active && content}
            </TabPanel>
          ))}
        </TabSelector>
      )}
    </>
  );
}

/** Only list public editor values which Save will submit. Credentials, binding
 * identifiers and grants are reviewed in their dedicated controls. */
export function ReviewPageEdits({
  configuration,
  draft,
}: {
  configuration: CommunityConfiguration;
  draft: SettingsDraft;
}) {
  const changed = configuration.fields.filter(
    (f) =>
      settingLayout(f) &&
      communityFieldVisible(f, draft.values) &&
      configuration.values[f.key] !== draft.values[f.key],
  );
  if (!changed.length) return null;
  return (
    <Inspector
      title="Page changes"
      label={"Review changes (" + changed.length + ")"}
    >
      <Text size="small" tone="muted">
        Changes on all settings pages. Check connections and permissions
        separately before saving.
      </Text>
      {changed.map((field) => (
        <div key={field.key} {...stylex.props(styles.change)}>
          <Text>
            {[settingLayout(field)?.page, field.group, field.label]
              .filter(Boolean)
              .join(" / ")}
          </Text>
          <Text size="small" tone="muted">
            Saved · {String(configuration.values[field.key] ?? "Unset")}
          </Text>
          <Text size="small">
            Draft · {String(draft.values[field.key] ?? "Unset")}
          </Text>
        </div>
      ))}
    </Inspector>
  );
}
const styles = stylex.create({
  title: {
    fontSize: type.body,
    fontWeight: 600,
    marginBlock: 0,
    overflowWrap: "anywhere",
  },
  change: {
    minWidth: 0,
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
    display: "grid",
    gap: space.xs,
  },
  page: { containerType: "inline-size", minWidth: 0 },
  accent: (color: string) => ({
    borderInlineStartColor: color,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: "solid",
    paddingInlineStart: space.lg,
  }),
  tabs: {
    display: "flex",
    minWidth: 0,
    overflowX: "auto",
    scrollbarWidth: "thin",
  },
  tab: { flexShrink: 0, whiteSpace: "nowrap" },
  cell: { minWidth: 0, gridColumn: "1 / -1" },
  third: {
    gridColumn: {
      default: "span 2",
      "@container (max-width: 448px)": "1 / -1",
    },
  },
  half: {
    gridColumn: {
      default: "span 3",
      "@container (max-width: 448px)": "1 / -1",
    },
  },
});
