import { focusStyles } from "./focus.styles";
import { singleLine } from "./density";
import { useControlDisabled } from "./Fieldset";
import { Input as BaseInput } from "@base-ui/react/input";
import { Field as BaseField } from "@base-ui/react/field";
import { mergeProps } from "@base-ui/react/merge-props";
import { PasswordFieldPreview as PasswordField } from "@base-ui/react/password-field";
import * as stylex from "@stylexjs/stylex";
import { Eye, EyeOff } from "lucide-react";
import {
  useEffect,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { Button } from "./Button";
import {
  colors,
  compactControl,
  controls,
  shape,
  space,
  type,
} from "./tokens.stylex";

type InputProps = Omit<
  ComponentPropsWithRef<"input">,
  "className" | "style" | "size"
> & { size?: "default" | "small"; xstyle?: stylex.StyleXStyles };
// Base UI Combobox render composition may supply internal styles.
export function Input(props: InputProps): React.JSX.Element;
export function Input({
  xstyle,
  size = "default",
  className,
  style,
  ...props
}: InputProps & Pick<ComponentPropsWithRef<"input">, "className" | "style">) {
  const disabled = useControlDisabled(props.disabled);
  const sx = stylex.props(
    fieldStyles.input,
    focusStyles.visible,
    singleLine.default,
    size === "small" && singleLine.small,
    xstyle,
  );
  return (
    <BaseInput
      {...props}
      disabled={disabled}
      {...mergeProps<"input">(sx, { className, style })}
    />
  );
}

export function PasswordInput({
  secretLabel,
  xstyle,
  disabled: ownDisabled,
  autoComplete = "off",
  ...props
}: Omit<InputProps, "type" | "size"> & { secretLabel: string }) {
  const disabled = useControlDisabled(ownDisabled);
  const [revealed, setRevealed] = useState(false);
  if (disabled && revealed) setRevealed(false);
  // A retained panel must never reopen with a previous reveal still active.
  useEffect(() => {
    if (!revealed) return;
    const hide = () => setRevealed(false);
    window.addEventListener("blur", hide);
    return () => window.removeEventListener("blur", hide);
  }, [revealed]);
  return (
    <PasswordField.Root
      disabled={disabled}
      revealed={revealed}
      onRevealedChange={setRevealed}
    >
      <PasswordField.Group
        {...stylex.props(fieldStyles.passwordGroup, xstyle)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setRevealed(false);
        }}
      >
        <PasswordField.Input
          {...props}
          autoComplete={autoComplete}
          {...stylex.props(
            fieldStyles.input,
            focusStyles.visible,
            singleLine.default,
            fieldStyles.password,
          )}
        />
        <PasswordField.Toggle
          aria-label={`Show ${secretLabel}`}
          title={`${revealed ? "Hide" : "Show"} ${secretLabel}`}
          render={
            <Button variant="quiet" size="icon" xstyle={fieldStyles.reveal} />
          }
        >
          {revealed ? (
            <EyeOff size={14} aria-hidden="true" />
          ) : (
            <Eye size={14} aria-hidden="true" />
          )}
        </PasswordField.Toggle>
      </PasswordField.Group>
    </PasswordField.Root>
  );
}

export function Textarea({
  xstyle,
  ...props
}: Omit<ComponentPropsWithRef<"textarea">, "className" | "style"> & {
  xstyle?: stylex.StyleXStyles;
}) {
  const disabled = useControlDisabled(props.disabled);
  const sx = stylex.props(
    fieldStyles.input,
    fieldStyles.textarea,
    focusStyles.visible,
    xstyle,
  );
  return (
    <BaseField.Control
      value={props.value}
      defaultValue={props.defaultValue}
      name={props.name}
      disabled={disabled}
      render={<textarea {...props} {...sx} />}
    />
  );
}
export function Field({
  label,
  children,
  description,
  error,
  layout = "stacked",
  size = "default",
  xstyle,
  hidden,
  validationMode,
  validate,
}: {
  label: ReactNode;
  layout?: "stacked" | "row";
  size?: "default" | "reading";
  children: ReactNode;
  description?: string;
  error?: string;
  xstyle?: stylex.StyleXStyles;
  hidden?: boolean;
  validate?: ComponentPropsWithRef<typeof BaseField.Root>["validate"];
  validationMode?: ComponentPropsWithRef<
    typeof BaseField.Root
  >["validationMode"];
}) {
  return (
    <BaseField.Root
      {...stylex.props(
        fieldStyles.field,
        layout === "row" && fieldStyles.row,
        size === "reading" && fieldStyles.reading,
        xstyle,
      )}
      validate={validate}
      validationMode={validationMode}
      invalid={error ? true : validate ? undefined : false}
      hidden={hidden}
    >
      <BaseField.Label
        {...stylex.props(
          fieldStyles.label,
          size === "reading" && fieldStyles.readingLabel,
        )}
      >
        {label}
      </BaseField.Label>
      {children}
      {description && (
        <BaseField.Description {...stylex.props(fieldStyles.description)}>
          {description}
        </BaseField.Description>
      )}
      {(error || validate) && (
        <BaseField.Error
          match={error ? true : undefined}
          {...stylex.props(fieldStyles.error)}
        >
          {error}
        </BaseField.Error>
      )}
    </BaseField.Root>
  );
}
export const fieldStyles = stylex.create({
  passwordGroup: {
    display: "flex",
    alignItems: "center",
    position: "relative",
    width: "100%",
    minWidth: 0,
  },
  password: {
    paddingInline: `${controls.paddingInline} calc(${compactControl.height} + ${space.xs})`,
  },
  reveal: {
    position: "absolute",
    insetInlineEnd: 2,
    width: 24,
    height: 24,
    paddingBlock: 0,
    paddingInline: 0,
  },
  reading: { fontSize: type.title },
  readingLabel: { fontSize: type.body, color: colors["--text"] },
  textarea: { resize: "vertical", minHeight: 64 },
  row: {
    display: "grid",
    gridTemplateColumns: "66px minmax(0, 1fr)",
    alignItems: "center",
    minHeight: 28,
  },
  field: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minWidth: 0,
  },
  label: { fontSize: type.label, color: colors["--muted"] },
  input: {
    color: colors["--text"],
    backgroundColor: {
      default: controls.background,
      ":hover:not(:disabled)": colors["--input"],
    },
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: controls.border,
      ':hover:not(:disabled, [aria-invalid="true"])': colors["--line"],
      ':is([aria-invalid="true"])': colors["--danger"],
    },
    borderRadius: shape.control,
    paddingBlock: controls.paddingBlock,
    paddingInline: controls.paddingInline,
    minWidth: 0,
    width: "100%",
    font: "inherit",
  },
  description: {
    gridColumn: "1 / -1",
    marginBlock: 0,
    marginInline: 0,
    fontSize: type.label,
    color: colors["--muted"],
    lineHeight: 1.5,
  },
  error: {
    gridColumn: "1 / -1",
    fontSize: type.label,
    color: colors["--danger"],
  },
});

// Inline editors mount only after an explicit edit action. Keep the ref stable
// so typing does not repeatedly move focus or reset selection.
export function focusInlineInput(input: HTMLInputElement | null) {
  input?.focus();
}
