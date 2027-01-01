import { AlertCircle } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { Button } from "./Button";
import { Inspector } from "./Inspector";
import { colors, space, type } from "./tokens.stylex";

export function OperationError({
  message,
  detail,
  retry,
  disabled,
}: {
  message: string;
  detail?: string;
  retry?: () => void;
  disabled?: boolean;
}) {
  return (
    <div {...stylex.props(styles.root)}>
      <div role="alert" {...stylex.props(styles.message)}>
        <AlertCircle size={15} />
        <span>{message}</span>
        {retry && (
          <Button size="small" disabled={disabled} onClick={retry}>
            Retry
          </Button>
        )}
      </div>
      {detail && (
        <Inspector title="Technical details">
          <pre {...stylex.props(styles.detail)}>{detail}</pre>
        </Inspector>
      )}
    </div>
  );
}
const styles = stylex.create({
  root: { display: "flex", flexDirection: "column", gap: space.md },
  message: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    color: colors["--danger"],
    fontSize: type.body,
  },
  detail: {
    marginBlock: 0,
    marginInline: 0,
    fontSize: type.label,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    color: colors["--muted"],
  },
});
