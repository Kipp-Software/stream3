import * as stylex from "@stylexjs/stylex";
import type { ComponentPropsWithoutRef } from "react";

/** A polite, atomic announcement that may contain block content and controls. */
export function StatusRegion({
  xstyle,
  ...props
}: Omit<ComponentPropsWithoutRef<"div">, "className" | "style" | "role"> & {
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <div
      {...props}
      {...stylex.props(xstyle)}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Native output only allows phrasing content; these status regions also contain paragraphs and control groups.
      role="status"
    />
  );
}
