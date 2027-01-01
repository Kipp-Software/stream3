import { Suspense, useState, type ReactNode } from "react";
import { Text } from "./Text";

/** Load a workspace on first visit, then retain its unfinished edits while hidden.
 * The workspace still owns pausing its subscriptions through its active prop. */
export function DeferredWorkspace({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  if (!active && !visited) return null;
  return (
    <Suspense
      fallback={
        active ? (
          <Text as="output" paragraph tone="muted">
            Loading workspace…
          </Text>
        ) : null
      }
    >
      {children}
    </Suspense>
  );
}
