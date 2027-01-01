import { Tooltip } from "./Tooltip";
import { focusStyles } from "./focus.styles";
import { useControlDisabled } from "./Fieldset";
import { Button as BaseButton } from "@base-ui/react/button";
import { mergeProps } from "@base-ui/react/merge-props";
import * as stylex from "@stylexjs/stylex";
import type { ComponentPropsWithRef } from "react";
import { colors, compactControl, controls, shape, type } from "./tokens.stylex";
import { useLoadingSpinner } from "./LoadingSpinner";

type ButtonProps = Omit<
  ComponentPropsWithRef<"button">,
  "className" | "style"
> & {
  variant?: "default" | "primary" | "secondary" | "quiet" | "danger";
  size?: "default" | "small" | "icon";
  xstyle?: stylex.StyleXStyles;
  loading?: boolean;
  shortcut?: string;
};
// Base UI render composition supplies internal presentation props at runtime.
// Public callers compose only through xstyle.
export function Button(props: ButtonProps): React.JSX.Element;
export function Button({
  variant = "default",
  size = "default",
  loading,
  shortcut,
  title,
  children,
  xstyle,
  className,
  style,
  ...props
}: ButtonProps & Pick<ComponentPropsWithRef<"button">, "className" | "style">) {
  const { visible: covered, spinner } = useLoadingSpinner(
    !!loading,
    size === "default" ? 16 : 14,
  );
  const disabled = useControlDisabled(props.disabled || loading);
  const sx = stylex.props(
    styles.base,
    styles[variant],
    variant === "primary" ? focusStyles.onAccent : focusStyles.visible,
    sizes[size],
    loading && styles.loading,
    xstyle,
  );
  const hint = size === "icon" ? (title ?? props["aria-label"]) : undefined;
  // Disabled native buttons suppress the mouse events used to open a tooltip.
  // Keep the trigger mounted across enablement changes to preserve focus.
  const nativeTitle = hint ? (disabled ? hint : undefined) : title;
  const button = (
    <BaseButton
      {...props}
      title={nativeTitle}
      aria-label={
        props["aria-label"] ??
        (size === "icon" && !props["aria-labelledby"] ? title : undefined)
      }
      disabled={disabled}
      aria-busy={loading || props["aria-busy"]}
      {...mergeProps<"button">(sx, { className, style })}
    >
      {loading === undefined && !spinner ? (
        children
      ) : (
        <span
          {...stylex.props(
            loadingStyles.content,
            covered &&
              (variant === "quiet" ||
                variant === "secondary" ||
                variant === "danger") &&
              loadingStyles.transparentContent,
          )}
        >
          {children}
        </span>
      )}
      {(loading !== undefined || !!spinner) && (
        <span
          aria-hidden="true"
          {...stylex.props(
            loadingStyles.cover,
            covered && loadingStyles.covered,
          )}
        >
          {spinner}
        </span>
      )}
    </BaseButton>
  );
  return hint ? (
    <Tooltip
      label={hint}
      shortcut={shortcut}
      disabled={
        !!props["aria-haspopup"] &&
        (props["aria-expanded"] === true || props["aria-expanded"] === "true")
      }
    >
      {button}
    </Tooltip>
  ) : (
    button
  );
}

// Standalone icons require a name. Composed triggers may receive it from their owner.
export function IconButton({
  label,
  ...props
}: Omit<ButtonProps, "size" | "aria-label"> & { label: string }) {
  return <Button {...props} size="icon" aria-label={label} />;
}
const styles = stylex.create({
  loading: { opacity: { default: 1, ":disabled": 1 }, cursor: "wait" },
  base: {
    position: "relative",
    display: "inline-flex",
    width: "fit-content",
    maxWidth: "100%",
    justifySelf: "start",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    color: colors["--text"],
    fontFamily: type.family,
    fontSize: "inherit",
    fontWeight: "inherit",
    cursor: { default: "pointer", ":disabled": "not-allowed" },
    opacity: { default: 1, ":disabled": 0.38 },
    transitionProperty: "background-color",
    transitionDuration: {
      default: "150ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  default: {
    backgroundColor: {
      default: colors["--raised"],
      ":hover:not(:disabled)": colors["--hover"],
    },
  },
  secondary: {
    borderColor: colors["--line"],
    color: { default: colors["--text"], ":disabled": colors["--muted"] },
    opacity: 1,
    backgroundColor: {
      default: "transparent",
      ":hover:not(:disabled)": colors["--hover"],
    },
  },
  primary: {
    backgroundColor: {
      default: colors["--accent"],
      ":hover:not(:disabled)": colors["--accent-hover"],
    },
    borderColor: colors["--accent"],
    color: colors["--accent-ink"],
    fontWeight: 600,
  },
  quiet: {
    backgroundColor: {
      default: "transparent",
      ":hover:not(:disabled)": colors["--hover"],
    },
    borderColor: "transparent",
    color: colors["--muted"],
  },
  danger: {
    borderColor: "transparent",
    backgroundColor: {
      default: "transparent",
      ":hover:not(:disabled)": colors["--hover"],
    },
    color: colors["--danger"],
  },
});
const loadingStyles = stylex.create({
  content: {
    display: "inline-flex",
    alignItems: "inherit",
    justifyContent: "inherit",
    gap: "inherit",
    minWidth: 0,
    transitionProperty: "opacity",
    transitionDuration: {
      default: "160ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  // Transparent buttons have no opaque background to cover their content.
  transparentContent: { opacity: 0 },
  cover: {
    position: "absolute",
    inset: 0,
    borderRadius: "inherit",
    backgroundColor: "inherit",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "none",
    overflow: "hidden",
    opacity: 0,
    transitionProperty: "opacity",
    transitionDuration: {
      default: "160ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  covered: { opacity: 1 },
});

const sizes = stylex.create({
  default: {
    minHeight: controls.height,
    paddingBlock: controls.paddingBlock,
    paddingInline: 11,
    lineHeight: "18px",
  },
  small: {
    minHeight: compactControl.height,
    paddingBlock: compactControl.paddingBlock,
    paddingInline: 8,
    fontSize: type.label,
    lineHeight: "16px",
  },
  icon: {
    paddingBlock: 6,
    paddingInline: 6,
    width: compactControl.height,
    height: compactControl.height,
    flexShrink: 0,
  },
});
