import { Collapsible } from "@base-ui/react/collapsible";
import * as stylex from "@stylexjs/stylex";
import { ChevronRight } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { disclosureStyles as styles } from "./disclosure.styles";

export function Section({
  title,
  animated = true,
  icon,
  hint,
  open = true,
  children,
  expanded,
  onExpandedChange,
  triggerRef,
  variant = "section",
}: {
  title: ReactNode;
  animated?: boolean;
  variant?: "section" | "item";
  icon?: ReactNode;
  hint?: string;
  open?: boolean;
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
  triggerRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <Collapsible.Root
      open={expanded}
      onOpenChange={onExpandedChange}
      defaultOpen={open}
      {...stylex.props(
        styles.root,
        styles.surface,
        variant === "item" && styles.itemRoot,
      )}
    >
      <Collapsible.Trigger
        ref={triggerRef}
        {...stylex.props(
          styles.trigger,
          styles.triggerShape,
          variant === "item" && styles.itemTrigger,
          stylex.defaultMarker(),
        )}
      >
        {icon && <span {...stylex.props(styles.icon)}>{icon}</span>}
        <span {...stylex.props(styles.itemTitle)}>{title}</span>
        {hint && <span {...stylex.props(styles.hint)}>{hint}</span>}
        <ChevronRight
          size={16}
          aria-hidden="true"
          {...stylex.props(styles.chevron)}
        />
      </Collapsible.Trigger>
      <Collapsible.Panel
        keepMounted
        {...stylex.props(animated && styles.animatedPanel)}
      >
        <div {...stylex.props(styles.divider)}>
          <div
            {...stylex.props(
              styles.content,
              variant === "item" && styles.itemContent,
            )}
          >
            {children}
          </div>
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
