import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const SectionActionsTarget = createContext<HTMLElement | null>(null);

/** Keep actions with their state owner while placing them beside the section title. */
export function SectionActions({ children }: { children: ReactNode }) {
  const target = useContext(SectionActionsTarget);
  return target ? createPortal(children, target) : children;
}
