import {
  type CoreKeyboardPress,
  type AutomationRuntimeFields,
} from "@stream3/contracts";

import type { UiohookKeyboardEvent, UiohookMouseEvent } from "uiohook-napi";
type HookModule = {
  uIOhook: {
    start(): void;
    stop(): void;
    keyTap(key: number, modifiers?: number[]): void;
    on(
      event: "keydown" | "keyup",
      listener: (event: UiohookKeyboardEvent) => void,
    ): unknown;
    on(
      event: "mousedown",
      listener: (event: UiohookMouseEvent) => void,
    ): unknown;
    removeListener(
      event: "keydown" | "keyup",
      listener: (event: UiohookKeyboardEvent) => void,
    ): unknown;
    removeListener(
      event: "mousedown",
      listener: (event: UiohookMouseEvent) => void,
    ): unknown;
  };
  UiohookKey: Readonly<Record<string, number>>;
};
async function requireNativeInput() {
  if (!(
    (process.platform === "linux" && process.arch === "x64") ||
    (process.platform === "darwin" && process.arch === "arm64") ||
    (process.platform === "win32" && process.arch === "x64")
  ))
    throw new Error(
      "Global input requires Apple silicon, Windows x64 or Linux x64",
    );
  if (
    process.platform === "linux" &&
    (process.env.WAYLAND_DISPLAY ||
      process.env.XDG_SESSION_TYPE === "wayland" ||
      !process.env.DISPLAY)
  )
    throw new Error("Global keyboard/mouse requires an X11 desktop session");
  if (
    process.platform === "darwin" &&
    !(await import("electron")).systemPreferences.isTrustedAccessibilityClient(
      false,
    )
  )
    throw new Error(
      "Enable stream3 Accessibility access in macOS System Settings before using global input",
    );
}
async function loadNativeHook(): Promise<HookModule> {
  await requireNativeInput();
  try {
    return await import("uiohook-napi");
  } catch (cause) {
    throw new Error(
      process.platform === "linux"
        ? "Native input unavailable. Check the X11, Xrandr, Xtst and Xt runtime libraries."
        : "Native input unavailable. Check the stream3 desktop installation.",
      { cause },
    );
  }
}
/** One opt-in hook owns global input. No text buffers or typing history are retained. */
export function nativeCoreInput(
  emit: (event: string, fields: AutomationRuntimeFields) => boolean,
  loadHook: () => Promise<HookModule> = loadNativeHook,
  checkAccess: () => Promise<void> = loadHook === loadNativeHook
    ? requireNativeInput
    : async () => {},
) {
  let library: HookModule | undefined;
  let active = false;
  let stopped = false;
  let keyboard = false;
  let mouse = false;
  let failed = false;
  let identity = "";
  let generation = 0;
  let loading: Promise<HookModule> | undefined;
  const load = async () => {
    if (library) return library;
    loading ??= loadHook().finally(() => {
      loading = undefined;
    });
    return (library = await loading);
  };
  const stop = () => {
    if (active) library?.uIOhook.stop();
    active = false;
    library?.uIOhook.removeListener("keydown", down);
    library?.uIOhook.removeListener("keyup", up);
    library?.uIOhook.removeListener("mousedown", click);
  };
  const push = (event: string, fields: AutomationRuntimeFields) => {
    if (!emit(event, fields)) {
      failed = true;
      stop();
    }
  };
  const key = (state: "down" | "up", value: UiohookKeyboardEvent) => {
    if (!keyboard || !active) return;
    const name =
      Object.entries(library!.UiohookKey).find(
        ([, code]) => code === value.keycode,
      )?.[0] ?? String(value.keycode);
    push("key-press", {
      key: name,
      keycode: value.keycode,
      state,
      ctrl: value.ctrlKey,
      alt: value.altKey,
      shift: value.shiftKey,
      meta: value.metaKey,
    });
  };
  const down = (value: UiohookKeyboardEvent) => key("down", value);
  const up = (value: UiohookKeyboardEvent) => key("up", value);
  const click = (value: UiohookMouseEvent) => {
    if (mouse && active)
      push("mouse-click", {
        button: typeof value.button === "number" ? value.button : 0,
        x: value.x,
        y: value.y,
        clicks: value.clicks,
        ctrl: value.ctrlKey,
        alt: value.altKey,
        shift: value.shiftKey,
        meta: value.metaKey,
      });
  };
  return {
    async configure(configuration: { keyboard?: boolean; mouse?: boolean }) {
      const next = `${!!configuration.keyboard}:${!!configuration.mouse}`;
      if (identity === next || stopped) return;
      const current = ++generation;
      stop();
      identity = next;
      failed = false;
      keyboard = configuration.keyboard === true;
      mouse = configuration.mouse === true;
      if (!keyboard && !mouse) return;
      try {
        const module = await load();
        if (stopped || generation !== current) return;
        await checkAccess();
        if (stopped || generation !== current) return;
        module.uIOhook.on("keydown", down);
        module.uIOhook.on("keyup", up);
        module.uIOhook.on("mousedown", click);
        module.uIOhook.start();
        active = true;
      } catch (error) {
        if (stopped || generation !== current) return;
        failed = true;
        stop();
        emit("input-error", {
          message:
            error instanceof Error ? error.message : "Native hook failed",
        });
      }
    },
    async press(operation: CoreKeyboardPress) {
      if (stopped) throw new Error("Native input owner stopped");
      const module = await load();
      if (stopped) throw new Error("Native input owner stopped");
      await checkAccess();
      if (stopped) throw new Error("Native input owner stopped");
      const key = Object.entries(module.UiohookKey).find(
        ([name]) => name.toLowerCase() === operation.key.toLowerCase(),
      )?.[1];
      if (key === undefined)
        throw new Error("Choose a named key such as A, Enter, ArrowLeft or F1");
      const modifiers = [...new Set(operation.modifiers)].map(
        (name) => module.UiohookKey[name],
      );
      if (modifiers.some((code) => !Number.isInteger(code)))
        throw new Error("A selected modifier is unavailable on this keyboard");
      module.uIOhook.keyTap(key, modifiers);
      return { dispatched: true };
    },
    status: () => ({ active, failed }),
    close() {
      stopped = true;
      stop();
    },
  };
}
