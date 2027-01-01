import type { ReactNode, ComponentProps } from "react";
import * as stylex from "@stylexjs/stylex";
import { sharingSections } from "../destinations";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { Section } from "../../ui/Section";
import { sharingStyles } from "./sharing.styles";

const sections = sharingSections.map(({ value, label, icon: Icon }) => ({
  value,
  label: (
    <>
      <Icon size={14} />
      {label}
    </>
  ),
}));
export type SharingView = (typeof sections)[number]["value"];
export function SharingWorkspace({
  value,
  change,
  panels,
}: {
  value: SharingView;
  change: (value: SharingView) => void;
  panels: Record<SharingView, ReactNode>;
}) {
  return (
    <div {...stylex.props(sharingStyles.stack, styles.root)}>
      <SegmentedControl
        label="Data & sharing tools"
        value={value}
        onValueChange={change}
        options={sections}
      />
      {sections.map((section) => (
        <section
          key={section.value}
          aria-label={`${section.value} workspace`}
          hidden={section.value !== value}
          {...stylex.props(
            sharingStyles.stack,
            styles.panel,
            sharingStyles.workspace,
          )}
        >
          {panels[section.value]}
        </section>
      ))}
    </div>
  );
}
/** Shared tools can also appear as disclosures in integration settings. */
export function SharingSection({
  embedded,
  ...props
}: ComponentProps<typeof Section> & { embedded?: boolean }) {
  return embedded ? (
    <div {...stylex.props(sharingStyles.stack)}>{props.children}</div>
  ) : (
    <Section {...props} />
  );
}
const styles = stylex.create({
  root: { flex: 1, minHeight: 0 },
  panel: {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    ":is([hidden])": { display: "none" },
  },
});
