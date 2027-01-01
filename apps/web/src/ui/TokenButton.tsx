import * as stylex from "@stylexjs/stylex";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "./Button";
import { colors, space, type } from "./tokens.stylex";

export function TokenButton({
  operator,
  xstyle,
  ...props
}: ComponentProps<typeof Button> & { operator?: boolean }) {
  return (
    <Button
      {...props}
      xstyle={[styles.token, operator && styles.operator, xstyle]}
    />
  );
}
export function TokenList({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <fieldset aria-label={label} {...stylex.props(styles.list)}>
      {children}
    </fieldset>
  );
}
const styles = stylex.create({
  list: { display: "flex", flexWrap: "wrap", gap: space.xs },
  token: {
    paddingBlock: 3,
    paddingInline: 5,
    borderRadius: 4,
    backgroundColor: {
      default: colors["--input"],
      ":hover:not(:disabled)": colors["--hover"],
    },
    fontFamily: "monospace",
    fontSize: type.caption,
    maxWidth: "100%",
    overflowWrap: "anywhere",
    textAlign: "left",
  },
  operator: { minWidth: 25, textAlign: "center" },
});
