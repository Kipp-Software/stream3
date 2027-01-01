import { Toolbar as BaseToolbar } from "@base-ui/react/toolbar";
import * as stylex from "@stylexjs/stylex";
import type { ComponentProps, ReactNode, Ref } from "react";
import { Button } from "./Button";
import { useControlDisabled } from "./Fieldset";
import { Toggle } from "./Toggle";

export function Toolbar({
  label,
  orientation = "horizontal",
  children,
  ref,
  xstyle,
}: {
  label: string;
  orientation?: BaseToolbar.Root.Orientation;
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <BaseToolbar.Root
      ref={ref}
      aria-label={label}
      orientation={orientation}
      loopFocus={orientation === "horizontal"}
      onFocusCapture={(event) => {
        const toolbar = event.currentTarget;
        const button = event.target;
        if (!button.hasAttribute("data-toolbar-item")) return;
        // Disabling a command during a React commit can skip synthetic blur.
        // Follow Base UI's new tab stop only if the browser dropped focus.
        button.addEventListener(
          "blur",
          () => {
            if (!button.matches(":disabled")) return;
            requestAnimationFrame(() => {
              const doc = toolbar.ownerDocument;
              if (doc.activeElement === doc.body)
                toolbar
                  .querySelector<HTMLButtonElement>(
                    '[data-toolbar-item]:enabled[tabindex="0"]',
                  )
                  ?.focus();
            });
          },
          { once: true },
        );
      }}
      onKeyDown={(event) => {
        // Inline pickers, disclosure buttons and add actions keep their own keys.
        if (
          event.defaultPrevented ||
          !(event.target instanceof Element) ||
          !event.target.hasAttribute("data-toolbar-item")
        ) {
          event.preventBaseUIHandler();
          return;
        }
        // Keep arrow keys inside the toolbar even at an edge. The canvas
        // otherwise interprets unhandled arrows as moves of the selected layer.
        if (event.key.startsWith("Arrow")) {
          event.stopPropagation();
          if (
            orientation === "vertical" &&
            (event.key === "ArrowDown" || event.key === "ArrowUp") &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            !event.shiftKey
          )
            event.preventDefault();
        }
        // Toolbar handles arrow navigation but has no Home/End option.
        if (
          (event.key !== "Home" && event.key !== "End") ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        const items = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "[data-toolbar-item]:enabled",
          ),
        ];
        if (event.key === "End") items.reverse();
        items.find((item) => item.checkVisibility())?.focus();
      }}
      {...stylex.props(xstyle)}
    >
      {children}
    </BaseToolbar.Root>
  );
}

/** Keep the toolbar's roving focus and the rendered control's disabled state in sync. */
export function ToolbarButton(
  props: ComponentProps<typeof Button> | ComponentProps<typeof Toggle>,
) {
  const disabled = useControlDisabled(props.disabled || props.loading);
  return (
    <BaseToolbar.Button
      data-toolbar-item=""
      disabled={disabled}
      focusableWhenDisabled={false}
      render={
        "pressed" in props ? <Toggle {...props} /> : <Button {...props} />
      }
    />
  );
}
