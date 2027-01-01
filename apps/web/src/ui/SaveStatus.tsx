import * as stylex from "@stylexjs/stylex";
import { Check, Pencil } from "lucide-react";
import { Spinner } from "./Spinner";
import { colors, space } from "./tokens.stylex";

export function SaveStatus({
  state,
}: {
  state: "saved" | "unsaved" | "saving";
}) {
  return (
    <output
      {...stylex.props(styles.status, state === "unsaved" && styles.unsaved)}
    >
      {state === "saving" ? (
        <Spinner size={13} />
      ) : state === "saved" ? (
        <Check size={13} aria-hidden="true" />
      ) : (
        <Pencil size={13} aria-hidden="true" />
      )}
      {state === "saving"
        ? "Saving"
        : state === "saved"
          ? "Saved"
          : "Unsaved changes"}
    </output>
  );
}
const styles = stylex.create({
  status: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.xs,
    color: colors["--muted"],
    fontSize: 11,
    whiteSpace: "nowrap",
  },
  unsaved: { color: colors["--warning"] },
});
