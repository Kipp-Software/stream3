import { focusStyles } from "./focus.styles";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import * as stylex from "@stylexjs/stylex";
import { Fragment, useId, type ReactNode } from "react";
import { useControlDisabled } from "./Fieldset";
import { colors, space, shape, type } from "./tokens.stylex";
export function RadioChoices<V extends string>({
  label,
  name,
  value,
  onValueChange,
  options,
  disabled,
}: {
  label: string;
  name?: string;
  value: V;
  onValueChange: (value: V) => void;
  disabled?: boolean;
  options: readonly {
    value: V;
    label: string;
    group?: string;
    description?: string;
    icon?: ReactNode;
    disabled?: boolean;
  }[];
}) {
  const inheritedDisabled = useControlDisabled(disabled);
  const id = useId();
  return (
    <RadioGroup
      aria-label={label}
      name={name}
      value={value}
      disabled={inheritedDisabled}
      onValueChange={onValueChange}
      {...stylex.props(styles.group)}
    >
      <span {...stylex.props(styles.label)}>{label}</span>
      {options.map((option, index) => {
        const startsGroup = option.group !== options[index - 1]?.group;
        const groupId =
          option.group && `${id}-group-${encodeURIComponent(option.group)}`;
        const descriptionId = option.description && `${id}-${index}`;
        return (
          <Fragment key={option.value}>
            {startsGroup && option.group && (
              <span
                id={groupId}
                {...stylex.props(styles.label, styles.groupLabel)}
              >
                {option.group}
              </span>
            )}
            <Radio.Root
              value={option.value}
              disabled={option.disabled}
              aria-labelledby={`${id}-${index}-title`}
              aria-describedby={
                [groupId, descriptionId].filter(Boolean).join(" ") || undefined
              }
              {...stylex.props(styles.option, focusStyles.visible)}
            >
              <span {...stylex.props(styles.radio)}>
                <Radio.Indicator {...stylex.props(styles.indicator)} />
              </span>
              {option.icon && (
                <span {...stylex.props(styles.icon)}>{option.icon}</span>
              )}
              <span {...stylex.props(styles.content)}>
                <span
                  id={`${id}-${index}-title`}
                  {...stylex.props(styles.title)}
                >
                  {option.label}
                </span>
                {option.description && (
                  <span
                    id={descriptionId}
                    {...stylex.props(styles.description)}
                  >
                    {option.description}
                  </span>
                )}
              </span>
            </Radio.Root>
          </Fragment>
        );
      })}
    </RadioGroup>
  );
}
const styles = stylex.create({
  label: { fontSize: type.label, color: colors["--muted"] },
  group: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: space.sm,
  },
  groupLabel: { marginTop: space.md },
  option: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingBlock: space.md,
    paddingInline: space.md,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: colors["--line"],
      ":is([data-checked])": colors["--accent"],
    },
    borderRadius: shape.control,
    color: colors["--text"],
    cursor: { default: "pointer", ":is([data-disabled])": "not-allowed" },
    opacity: { default: 1, ":is([data-disabled])": 0.5 },
    backgroundColor: {
      default: "transparent",
      ":hover:not([data-disabled], [data-checked])": colors["--hover"],
      ":is([data-checked])": colors["--raised"],
    },
  },
  radio: {
    display: "grid",
    placeItems: "center",
    width: 14,
    height: 14,
    flexShrink: 0,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--muted"],
    borderRadius: "50%",
  },
  indicator: {
    width: 6,
    height: 6,
    borderRadius: "50%",
    backgroundColor: colors["--accent"],
  },
  icon: { display: "flex", color: colors["--muted"], flexShrink: 0 },
  content: { minWidth: 0, overflowWrap: "anywhere" },
  title: { display: "block", fontSize: type.body, fontWeight: 500 },
  description: {
    display: "block",
    fontSize: type.label,
    color: colors["--muted"],
    marginTop: 2,
  },
});
