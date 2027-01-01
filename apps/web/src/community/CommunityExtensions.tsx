import { useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { CommunityExtensionState } from "@stream3/contracts";
import { Button } from "../ui/Button";
import * as stylex from "@stylexjs/stylex";
import { integrationStyles as layout } from "../ui/integration.styles";
import { ActionGroup } from "../ui/ActionGroup";
import { ContentSection } from "../ui/ContentSection";
import { Inspector } from "../ui/Inspector";
import { Text } from "../ui/Text";

export function CommunityExtensions({
  client,
  active,
  appId,
  disabled,
  enabled,
  ready,
}: {
  client: Stream3Client;
  active: boolean;
  appId: string;
  disabled: boolean;
  enabled: ReadonlySet<string>;
  ready: boolean;
}) {
  const [extensions, setExtensions] = useState<
    readonly CommunityExtensionState[]
  >([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const working = useRef(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let reading = false;
    const refresh = () => {
      if (reading || working.current) return;
      reading = true;
      const version = ++generation.current;
      void client
        .request(
          "/api/community-extensions/list",
          {},
          { signal: controller.signal },
        )
        .then((result) => {
          if (!controller.signal.aborted && generation.current === version)
            setExtensions(result.extensions);
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted)
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load extensions.",
            );
        })
        .finally(() => {
          reading = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      controller.abort();
      clearInterval(timer);
      generation.current = generation.current + 1;
    };
  }, [client, active]);
  const visible = extensions.filter((extension) => extension.appId === appId);
  if (!visible.length && !error) return null;
  return (
    <section aria-label="Background activity" {...stylex.props(layout.section)}>
      <h3 {...stylex.props(layout.sectionTitle)}>Background activity</h3>
      {visible.map((extension) => (
        <ContentSection
          key={`${extension.appId}:${extension.definition.id}`}
          title={extension.definition.name}
          hint={
            {
              disabled: "Stopped",
              running: "Running",
              stopping: "Stopping",
              failed: "Needs attention",
            }[extension.status]
          }
          actions={
            <>
              <ActionGroup>
                <Button
                  size="small"
                  disabled={
                    !active ||
                    disabled ||
                    busy ||
                    extension.status === "stopping" ||
                    (extension.status !== "running" &&
                      (!ready || !enabled.has(extension.definition.actionId)))
                  }
                  onClick={() => {
                    if (working.current) return;
                    working.current = true;
                    generation.current = generation.current + 1;
                    setBusy(true);
                    setError("");
                    void client
                      .request("/api/community-extensions/control", {
                        appId: extension.appId,
                        id: extension.definition.id,
                        expectedRevision: extension.revision,
                        command:
                          extension.status === "running" ? "stop" : "start",
                      })
                      .then((result) => {
                        setExtensions((current) =>
                          current.map((item) =>
                            item.appId === result.appId &&
                            item.definition.id === result.definition.id
                              ? result
                              : item,
                          ),
                        );
                      })
                      .catch((cause: unknown) => {
                        setError(
                          cause instanceof Error
                            ? cause.message
                            : "Refresh status before retrying.",
                        );
                      })
                      .finally(() => {
                        working.current = false;
                        setBusy(false);
                      });
                  }}
                >
                  {extension.status === "stopping"
                    ? "Stopping…"
                    : extension.status === "running"
                      ? "Stop"
                      : extension.status === "failed"
                        ? "Restart"
                        : "Start"}
                </Button>

                <Inspector
                  title={extension.definition.name}
                  label="Run details"
                >
                  <Text size="small">
                    Interval: {extension.definition.intervalMs / 1000}s
                  </Text>
                  {extension.runId && (
                    <Text size="small">Run: {extension.runId}</Text>
                  )}
                </Inspector>
              </ActionGroup>
            </>
          }
        >
          <Text size="small" tone="muted">
            Every {extension.definition.intervalMs / 1000}s
            {enabled.has(extension.definition.actionId)
              ? ""
              : " · Enable the assigned action first."}
          </Text>
          {extension.status === "failed" && (
            <Text role="alert" tone="danger" size="small">
              {extension.error}
            </Text>
          )}
        </ContentSection>
      ))}
      {error && (
        <Text role="alert" tone="danger" size="small">
          {error}
        </Text>
      )}
    </section>
  );
}
