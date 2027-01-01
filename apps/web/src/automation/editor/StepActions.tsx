import { copyText, readStepClipboard } from "../../clipboard";
import { useLayoutEffect, useEffect, useRef } from "react";
import { ClipboardPaste, Copy, CopyPlus, MoreHorizontal } from "lucide-react";
import type { AutomationStep } from "@stream3/contracts";
import { Button } from "../../ui/Button";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuSeparator,
} from "../../ui/Menu";
import { copyAutomationSteps, pasteAutomationSteps } from "./step-clipboard";
import { isAutomationMarker } from "./authoring";

/** Clipboard awaits never overwrite a draft that changed while access was pending. */
export function StepActions({
  steps,
  index,
  change,
  error,
  extract,
}: {
  steps: readonly AutomationStep[];
  index: number;
  change: (steps: AutomationStep[], index: number) => void;
  error: (message: string) => void;
  extract?: () => void;
}) {
  const current = useRef<{
    steps: readonly AutomationStep[];
    index: number;
  } | null>({ steps, index });
  useLayoutEffect(() => {
    current.current = { steps, index };
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const step = steps[index];
  if (!step || isAutomationMarker(step.type)) return null;
  const paste = (text: string) => {
    if (
      !mounted.current ||
      current.current?.steps !== steps ||
      current.current?.index !== index
    )
      throw new Error("The draft changed. Paste again into the current draft.");
    const next = pasteAutomationSteps(steps, index, text);
    change(next.steps, next.index);
  };
  const perform = (action: () => void | Promise<void>) => {
    void Promise.resolve()
      .then(action)
      .catch((cause: unknown) =>
        error(
          cause instanceof Error
            ? cause.message
            : "Clipboard access failed. Try again.",
        ),
      );
  };
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size="icon"
            aria-label={`Step ${index + 1} controls`}
            title="Step controls"
          />
        }
      >
        <MoreHorizontal size={14} />
      </MenuTrigger>
      <MenuPopup label="Step controls">
        <MenuItem
          onClick={() =>
            perform(() => copyText(copyAutomationSteps(steps, index)))
          }
        >
          <Copy size={14} />
          Copy
        </MenuItem>
        <MenuItem
          onClick={() => perform(async () => paste(await readStepClipboard()))}
        >
          <ClipboardPaste size={14} />
          Paste after
        </MenuItem>
        <MenuItem
          onClick={() =>
            perform(() => paste(copyAutomationSteps(steps, index)))
          }
        >
          <CopyPlus size={14} />
          Duplicate
        </MenuItem>
        {extract && <MenuItem onClick={extract}>Extract into action</MenuItem>}
        <MenuSeparator />
        <MenuItem
          onClick={() =>
            change(
              steps.map((item, i) =>
                i === index
                  ? { ...item, enabled: item.enabled === false }
                  : item,
              ),
              index,
            )
          }
        >
          {step.enabled === false ? "Enable" : "Disable"}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
