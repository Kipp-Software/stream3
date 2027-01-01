import { Input } from "./Field";
import { popupStyles } from "./popup.styles";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import * as stylex from "@stylexjs/stylex";
import { Check } from "lucide-react";
import {
  useEffect,
  useRef,
  useCallback,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { colors, shape, space, type } from "./tokens.stylex";

export function Menu<Payload>({
  onOpenChange,
  ...props
}: Pick<
  BaseMenu.Root.Props<Payload>,
  "children" | "disabled" | "handle" | "open"
> & {
  onOpenChange?: (open: boolean, trigger: HTMLElement | null) => void;
}) {
  return (
    <BaseMenu.Root
      {...props}
      onOpenChange={(open, { trigger }) =>
        onOpenChange?.(open, trigger instanceof HTMLElement ? trigger : null)
      }
    />
  );
}
export const createMenuHandle = BaseMenu.createHandle;
export type MenuHandle<T> = BaseMenu.Handle<T>;
export const MenuTrigger = BaseMenu.Trigger;
// Feature code ranks its own results. Keep preview filtering and the
// combobox input/list relationship inside the Menu adapter.
export function MenuFilter({
  query,
  onQueryChange,
  children,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  children: ReactNode;
}) {
  return (
    <BaseMenu.FilterProvider
      filter={null}
      value={query}
      onValueChange={onQueryChange}
    >
      {children}
    </BaseMenu.FilterProvider>
  );
}
export function MenuSearch({ label }: { label: string }) {
  return (
    <BaseMenu.Input
      aria-label={label}
      placeholder="Search…"
      render={<Input />}
    />
  );
}
export function MenuList({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return <BaseMenu.List aria-label={label}>{children}</BaseMenu.List>;
}
export function MenuGroup({
  label,
  labelStyle,
  children,
}: {
  label: string;
  labelStyle?: stylex.StyleXStyles;
  children: ReactNode;
}) {
  return (
    <BaseMenu.Group>
      <BaseMenu.GroupLabel {...stylex.props(styles.label, labelStyle)}>
        {label}
      </BaseMenu.GroupLabel>
      {children}
    </BaseMenu.Group>
  );
}
export const Submenu = BaseMenu.SubmenuRoot;
export function SubmenuTrigger(
  props: Omit<
    ComponentProps<typeof BaseMenu.SubmenuTrigger>,
    "className" | "style"
  >,
) {
  return <BaseMenu.SubmenuTrigger {...props} {...stylex.props(styles.item)} />;
}
export function MenuText({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.text)}>{children}</span>;
}
export function MenuShortcut({ children }: { children: ReactNode }) {
  return <kbd {...stylex.props(styles.shortcut)}>{children}</kbd>;
}
const menuTransition = { duration: 240, easing: "ease-in-out" };

export type MenuSurfaceTransition = {
  node: HTMLElement;
  rect: DOMRect;
  content: HTMLElement;
  scrollTop: number;
};

// A visual-only copy: it must never participate in menu navigation or accessibility.
function copyMenuContent(content: HTMLElement) {
  const copy = content.cloneNode(true) as HTMLElement;
  for (const element of [copy, ...copy.querySelectorAll("*")]) {
    for (const name of element.getAttributeNames())
      if (
        name === "id" ||
        name === "role" ||
        name === "tabindex" ||
        name.startsWith("aria-")
      )
        element.removeAttribute(name);
  }
  copy.inert = true;
  return copy;
}

export function MenuPopup({
  children,
  label,
  width = 240,
  anchor,
  finalFocus,
  align = "end",
  side = "bottom",
  sideOffset = 4,
  popupRef,
  portalRef,
  xstyle,
  maxHeight,
  transitionSurface,
  collisionAvoidance,
}: {
  children: ReactNode;
  label: string;
  width?: number;
  anchor?: BaseMenu.Positioner.Props["anchor"];
  finalFocus?: BaseMenu.Popup.Props["finalFocus"];
  align?: "start" | "end";
  side?: BaseMenu.Positioner.Props["side"];
  sideOffset?: number;
  popupRef?: RefObject<HTMLDivElement | null>;
  portalRef?: RefObject<HTMLDivElement | null>;
  xstyle?: stylex.StyleXStyles;
  maxHeight?: number;
  transitionSurface?: RefObject<MenuSurfaceTransition | null>;
  collisionAvoidance?: BaseMenu.Positioner.Props["collisionAvoidance"];
}) {
  const outgoing = useRef<HTMLDivElement>(null);
  const attachPopup = useCallback(
    (node: HTMLDivElement | null) => {
      if (popupRef) popupRef.current = node;
      if (!node || !transitionSurface) return;
      let animation: Animation | undefined;
      let contentAnimation: Animation | undefined;
      let outgoingAnimation: Animation | undefined;
      let trackingFrame = 0;
      const rememberBounds = () => {
        const rect = node.getBoundingClientRect();
        if (
          rect.width > 0 &&
          rect.height > 0 &&
          transitionSurface.current?.node === node
        )
          transitionSurface.current.rect = rect;
      };
      const frame = requestAnimationFrame(() => {
        const rect = node.getBoundingClientRect();
        const previous = transitionSurface.current;
        // Read the current visual position, including any interrupted animation.
        const liveRect = previous?.node.isConnected
          ? previous.node.getBoundingClientRect()
          : undefined;
        const from =
          liveRect && liveRect.width > 0 && liveRect.height > 0
            ? liveRect
            : previous?.rect;
        const content = node.firstElementChild as HTMLElement;
        const oldContent = previous?.node.firstElementChild as
          | HTMLElement
          | null
          | undefined;
        const oldSnapshot = oldContent
          ? copyMenuContent(oldContent)
          : previous?.content;
        const oldScrollTop = oldContent
          ? previous!.node.scrollTop
          : (previous?.scrollTop ?? 0);
        transitionSurface.current = {
          node,
          rect,
          content: copyMenuContent(content),
          scrollTop: node.scrollTop,
        };
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          if (from)
            animation = node.animate(
              [
                {
                  height: `${from.height}px`,
                  transform: `translate(${from.x - rect.x}px, ${from.y - rect.y}px)`,
                },
                { height: `${rect.height}px`, transform: "translate(0, 0)" },
              ],
              menuTransition,
            );
          const host = outgoing.current;
          if (oldSnapshot && host) {
            const copy = copyMenuContent(oldSnapshot);
            copy.style.transform = `translateY(${-oldScrollTop}px)`;
            host.replaceChildren(copy);
            outgoingAnimation = host.animate([{ opacity: 1 }, { opacity: 0 }], {
              ...menuTransition,
              fill: "forwards",
            });
            const fade = outgoingAnimation;
            void fade.finished.then(
              () => {
                if (outgoingAnimation === fade) host.replaceChildren();
              },
              () => {},
            );
          }
          contentAnimation = content.animate([{ opacity: 0 }, { opacity: 1 }], {
            ...menuTransition,
          });
        }
        const track = () => {
          rememberBounds();
          if (animation?.playState === "running")
            trackingFrame = requestAnimationFrame(track);
        };
        track();
      });
      return () => {
        cancelAnimationFrame(frame);
        cancelAnimationFrame(trackingFrame);
        rememberBounds();
        const content = node.firstElementChild as HTMLElement | null;
        if (content && transitionSurface.current?.node === node) {
          transitionSurface.current.content = copyMenuContent(content);
          transitionSurface.current.scrollTop = node.scrollTop;
        }
        outgoingAnimation?.cancel();
        outgoing.current?.replaceChildren();
        animation?.cancel();
        contentAnimation?.cancel();
        if (popupRef) popupRef.current = null;
      };
    },
    [popupRef, transitionSurface],
  );
  return (
    <BaseMenu.Portal ref={portalRef}>
      <BaseMenu.Positioner
        anchor={anchor}
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        collisionAvoidance={collisionAvoidance}
        {...stylex.props(styles.positioner)}
      >
        <BaseMenu.Popup
          ref={attachPopup}
          aria-label={label}
          finalFocus={finalFocus}
          render={(props) => (
            <div {...props}>
              {transitionSurface ? (
                <>
                  <div>{props.children}</div>
                  <div
                    ref={outgoing}
                    aria-hidden="true"
                    inert
                    {...stylex.props(styles.outgoing)}
                  />
                </>
              ) : (
                props.children
              )}
            </div>
          )}
          {...stylex.props(
            popupStyles.surface,
            styles.popup,
            styles.width(width),
            maxHeight !== undefined && styles.maxHeight(maxHeight),
            transitionSurface !== undefined && styles.motion,
            xstyle,
          )}
        >
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}
export function PointMenu({
  x,
  y,
  onClose,
  triggerRef,
  children,
  ...props
}: {
  x: number;
  y: number;
  onClose: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
  label: string;
  width?: number;
}) {
  // Nested submenus and selects portal alongside the popup within this portal.
  const portalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dismiss = (event: Event) => {
      if (!portalRef.current?.contains(event.target as Node)) onClose();
    };
    const resize = () => onClose();
    document.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", resize);
    };
  }, [onClose]);
  return (
    <Menu
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <MenuPopup
        {...props}
        portalRef={portalRef}
        align="start"
        anchor={{
          getBoundingClientRect: () => ({
            x,
            y,
            left: x,
            top: y,
            right: x,
            bottom: y,
            width: 0,
            height: 0,
          }),
        }}
        finalFocus={triggerRef}
      >
        {children}
      </MenuPopup>
    </Menu>
  );
}
export function MenuItem({
  danger = false,
  xstyle,
  ...props
}: Omit<ComponentProps<typeof BaseMenu.Item>, "className" | "style"> & {
  danger?: boolean;
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <BaseMenu.Item
      {...props}
      {...stylex.props(styles.item, danger && styles.danger, xstyle)}
    />
  );
}
export function MenuCheckboxItem({
  xstyle,
  ...props
}: Omit<ComponentProps<typeof BaseMenu.CheckboxItem>, "className" | "style"> & {
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <BaseMenu.CheckboxItem
      closeOnClick={false}
      {...props}
      {...stylex.props(styles.item, xstyle)}
    />
  );
}
export function MenuRadioGroup<Value extends string>({
  label,
  value,
  options,
  onValueChange,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onValueChange: (value: Value) => void;
}) {
  return (
    <BaseMenu.RadioGroup<Value>
      aria-label={label}
      value={value}
      onValueChange={onValueChange}
    >
      {options.map((option) => (
        <BaseMenu.RadioItem
          key={option.value}
          value={option.value}
          title={option.label}
          closeOnClick
          {...stylex.props(styles.item)}
        >
          <span {...stylex.props(styles.radioLabel)}>{option.label}</span>
          <BaseMenu.RadioItemIndicator>
            <Check size={13} aria-hidden="true" />
          </BaseMenu.RadioItemIndicator>
        </BaseMenu.RadioItem>
      ))}
    </BaseMenu.RadioGroup>
  );
}
export function MenuLabel({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.label)}>{children}</div>;
}
export function MenuSeparator() {
  return <BaseMenu.Separator {...stylex.props(styles.separator)} />;
}
export function MenuDescription({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.description)}>{children}</span>;
}
const styles = stylex.create({
  text: { flexGrow: 1, minWidth: 0 },
  radioLabel: {
    flex: 1,
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    overflow: "hidden",
  },
  shortcut: {
    font: "inherit",
    fontSize: type.caption,
    color: colors["--muted"],
  },
  positioner: { zIndex: 200, outline: "none" },
  popup: {
    paddingBlock: 5,
    paddingInline: 5,
    maxWidth: "min(var(--available-width), calc(100vw - 16px))",
    maxHeight: "var(--available-height)",
    overflowY: "auto",
    outline: "none",
  },
  width: (width: number) => ({ width }),
  maxHeight: (height: number) => ({
    maxHeight: `min(${height}px, var(--available-height))`,
  }),
  outgoing: {
    position: "absolute",
    inset: 5,
    overflow: "hidden",
    pointerEvents: "none",
  },
  motion: {
    position: "relative",
    pointerEvents: { default: "auto", ":is([data-ending-style])": "none" },
  },
  danger: { color: colors["--danger"] },
  item: {
    display: "flex",
    width: "100%",
    alignItems: "center",
    gap: 9,
    minHeight: 31,
    paddingBlock: 7,
    paddingInline: 9,
    borderRadius: shape.control,
    fontSize: type.label,
    color: colors["--text"],
    cursor: "default",
    outline: "none",
    backgroundColor: {
      default: "transparent",
      ":is([data-highlighted])": colors["--hover"],
    },
    opacity: { default: 1, ":is([data-disabled])": 0.38 },
    userSelect: "none",
  },
  label: {
    paddingBlock: 7,
    paddingInline: 9,
    fontSize: type.caption,
    color: colors["--muted"],
  },
  separator: {
    height: 1,
    backgroundColor: colors["--line"],
    marginBlock: 5,
    marginInline: space.xs,
  },
  description: {
    display: "block",
    marginTop: 2,
    fontSize: type.caption,
    color: colors["--muted"],
  },
});
