import { Accordion } from "@base-ui/react/accordion";
import * as stylex from "@stylexjs/stylex";
import { ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { SectionActionsTarget } from "./SectionActions";
import { disclosureStyles } from "./disclosure.styles";

/** Inline tools: one open panel, with mounted content to retain drafts. */
export function ExpandableSections({
  items,
  selectedId,
  onSelect,
  emptyLabel = "No items.",
}: {
  items: readonly {
    id: string;
    title: string;
    hint?: string;
    content: ReactNode;
  }[];
  emptyLabel?: string;
} & (
  | { selectedId: string | null; onSelect: (id: string | null) => void }
  | { selectedId?: undefined; onSelect?: undefined }
)) {
  const [localId, setLocalId] = useState<string | null>(null);
  const id = selectedId === undefined ? localId : selectedId;
  return (
    <Accordion.Root
      value={id ? [id] : []}
      onValueChange={(ids) => (onSelect ?? setLocalId)(ids[0] ?? null)}
    >
      {!items.length && <span>{emptyLabel}</span>}
      {items.map((item) => (
        <ExpandableItem key={item.id} item={item} open={id === item.id} />
      ))}
    </Accordion.Root>
  );
}
function ExpandableItem({
  item,
  open,
}: {
  item: { id: string; title: string; hint?: string; content: ReactNode };
  open: boolean;
}) {
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  return (
    <SectionActionsTarget value={actionsTarget}>
      <Accordion.Item
        value={item.id}
        {...stylex.props(disclosureStyles.surface)}
      >
        <div {...stylex.props(styles.header)}>
          <Accordion.Header {...stylex.props(styles.heading)}>
            <Accordion.Trigger
              {...stylex.props(
                disclosureStyles.trigger,
                disclosureStyles.triggerShape,
                styles.trigger,
                stylex.defaultMarker(),
              )}
            >
              <span {...stylex.props(disclosureStyles.itemTitle)}>
                {item.title}
              </span>
              {item.hint && (
                <span {...stylex.props(disclosureStyles.hint)}>
                  {item.hint}
                </span>
              )}
              <ChevronRight
                size={16}
                aria-hidden="true"
                {...stylex.props(disclosureStyles.chevron, styles.chevron)}
              />
            </Accordion.Trigger>
          </Accordion.Header>
          <div
            ref={setActionsTarget}
            hidden={!open}
            {...stylex.props(styles.actions)}
          />
        </div>
        <Accordion.Panel
          keepMounted
          {...stylex.props(
            disclosureStyles.animatedPanel,
            disclosureStyles.accordionPanel,
          )}
        >
          <div {...stylex.props(disclosureStyles.divider)}>
            <div {...stylex.props(disclosureStyles.content)}>
              {item.content}
            </div>
          </div>
        </Accordion.Panel>
      </Accordion.Item>
    </SectionActionsTarget>
  );
}
const styles = stylex.create({
  heading: { marginBlock: 0, marginInline: 0, flex: 1, minWidth: 0 },
  header: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    paddingRight: 32,
  },
  trigger: { position: "static" },
  chevron: { position: "absolute", right: 8, top: "calc(50% - 8px)" },
  actions: {
    display: { default: "flex", ":is([hidden])": "none" },
    gap: 6,
    alignItems: "center",
  },
});
