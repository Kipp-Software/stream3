import { Collapsible as BaseCollapsible } from "@base-ui/react/collapsible";
import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { disclosureStyles } from "./disclosure.styles";

export const Collapsible = BaseCollapsible.Root;
export const CollapsibleTrigger = BaseCollapsible.Trigger;
export function CollapsiblePanel({
  children,
  keepMounted = true,
  xstyle,
}: {
  children: ReactNode;
  keepMounted?: boolean;
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <BaseCollapsible.Panel
      keepMounted={keepMounted}
      render={(props, state) => <div {...props} inert={!state.open} />}
      {...stylex.props(disclosureStyles.animatedPanel, xstyle)}
    >
      {children}
    </BaseCollapsible.Panel>
  );
}
