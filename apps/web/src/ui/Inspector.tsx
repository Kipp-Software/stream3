import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { ArrowUpRight } from "lucide-react";
import { Button } from "./Button";
import { Dialog, DialogFooter } from "./Dialog";
import { integrationStyles as layout } from "./integration.styles";

/** Optional technical documents use one bounded dialog with anchored dismissal. */
export function Inspector({
  title = "Technical details",
  label = title,
  children,
}: {
  title?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <Dialog
      title={title}
      xstyle={layout.dialog}
      trigger={
        <Button size="small" xstyle={styles.trigger}>
          {label}
          <ArrowUpRight size={13} aria-hidden="true" />
        </Button>
      }
    >
      <div {...stylex.props(layout.review)}>{children}</div>
      <DialogFooter xstyle={layout.footer}>
        <BaseDialog.Close render={<Button />}>Done</BaseDialog.Close>
      </DialogFooter>
    </Dialog>
  );
}
const styles = stylex.create({
  trigger: { alignSelf: "flex-start", justifySelf: "start" },
});
