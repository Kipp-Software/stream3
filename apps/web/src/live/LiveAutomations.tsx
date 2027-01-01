import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Pause, Play, PinOff, Workflow } from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput } from "@stream3/contracts";
import { accessibility } from "../ui/accessibility.stylex";
import { Button, IconButton } from "../ui/Button";
import { Text } from "../ui/Text";
import { SearchPicker } from "../ui/SearchPicker";
import { space } from "../ui/tokens.stylex";
import { ShowModes } from "../automation/editor/ShowModes";

type State = ApiOutput<"/api/automations/live">;
export function LiveAutomations({
  client,
  hostId,
  online,
  onOpen,
}: {
  client: Stream3Client;
  hostId: string;
  online: boolean;
  onOpen: () => void;
}) {
  const storage = `stream3:live-actions:${hostId}`;
  const [pins, setPins] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storage) ?? "[]");
      return Array.isArray(saved)
        ? saved
            .filter((id): id is string => typeof id === "string")
            .slice(0, 12)
        : [];
    } catch {
      return [];
    }
  });
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await client.request(
          "/api/automations/live",
          {},
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setState(next);
          setLoadError("");
        }
      } catch (cause) {
        if (!controller.signal.aborted)
          setLoadError(
            cause instanceof Error
              ? cause.message
              : "Could not load live actions",
          );
      } finally {
        if (!controller.signal.aborted)
          timer = setTimeout(() => void poll(), 3000);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, online, refresh]);
  const savePins = (next: string[]) => {
    setPins(next);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
    } catch {
      setError("Couldn’t save pins. They’ll last until you leave Live.");
    }
  };
  const action = async (run: () => Promise<string>) => {
    setPending(true);
    setError("");
    setNotice("");
    try {
      setNotice(await run());
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Action failed. Check the run before retrying.",
      );
    } finally {
      setPending(false);
    }
  };
  const enabled = state?.actions.filter((item) => item.enabled) ?? [];
  const queued =
    state?.queues.reduce((sum, queue) => sum + queue.pending, 0) ?? 0;
  const paused = state?.queues.filter((queue) => queue.paused).length ?? 0;
  return (
    <section aria-label="Live automations" {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.row)}>
        <ShowModes
          client={client}
          state={state?.showModes}
          disabled={!online}
        />
        <Button
          size="small"
          variant="quiet"
          onClick={onOpen}
          title={
            state?.failureCount
              ? `${state.failureCount} recent failures · Open queues and actions`
              : "Open queues and actions"
          }
        >
          <Workflow size={13} />
          {!online
            ? "Offline"
            : !state
              ? loadError
                ? "Unavailable"
                : "Loading…"
              : queued || paused
                ? `${queued} queued${paused ? ` · ${paused} paused` : ""}`
                : "Automations"}
          {!!state?.failureCount && (
            <Text tone="danger" size="caption">
              {state.failureCount} failed
            </Text>
          )}
          <span {...stylex.props(accessibility.visuallyHidden)}>
            Open queues and actions
          </span>
        </Button>
        {!!state?.queues.length && (
          <IconButton
            variant="quiet"
            label="Pause queues"
            title="Pause queues. Running actions continue."
            disabled={
              !online || pending || state.queues.every((queue) => queue.paused)
            }
            onClick={() =>
              void action(async () => {
                await client.request("/api/automations/queue-control", {
                  type: "pause-all",
                  queues: state.queues,
                });
                return "Queues paused. Running actions continue.";
              })
            }
          >
            <Pause size={12} />
          </IconButton>
        )}
        {pins.map((id) => {
          const item = state?.actions.find((entry) => entry.id === id);
          return (
            <div key={id} {...stylex.props(styles.pin)}>
              <Button
                size="small"
                disabled={
                  !online ||
                  pending ||
                  !enabled.some((entry) => entry.id === id)
                }
                title={item?.name ?? "Action unavailable"}
                onClick={() =>
                  void action(async () => {
                    const result = await client.request(
                      "/api/automations/run",
                      {
                        id,
                        requestId: crypto.randomUUID(),
                        expectedRevision: item!.revision,
                        dryRun: false,
                        fields: {},
                      },
                    );
                    return result.runId
                      ? `${item!.name} queued.`
                      : "Action didn’t start. Check its cooldown and enabled status.";
                  })
                }
              >
                <Play size={12} />
                {item?.name ?? "Unavailable action"}
              </Button>
              <IconButton
                variant="quiet"
                label={`Unpin ${item?.name ?? "action"}`}
                onClick={() => savePins(pins.filter((pin) => pin !== id))}
              >
                <PinOff size={12} />
              </IconButton>
            </div>
          );
        })}
        {pins.length < 12 && (enabled.length > 0 || pins.length > 0) && (
          <div {...stylex.props(styles.picker)}>
            <SearchPicker
              inlineSearch
              label="Pin a live action"
              searchLabel="Search manual actions"
              fallback="Pin an action"
              disabled={!online || !state}
              options={enabled
                .filter((item) => !pins.includes(item.id))
                .map((item) => ({
                  key: item.id,
                  label: item.name,
                }))}
              onSelect={(item) => savePins([...pins, item.key])}
            />
          </div>
        )}
      </div>
      {!!state?.intake.pending && (
        <Text as="output" size="small">
          {state.intake.pending} accepted event actions waiting to run.{" "}
          {state.intake.error}
        </Text>
      )}
      {notice && (
        <Text as="output" size="small">
          {notice}
        </Text>
      )}
      {(error || loadError || state?.error) && (
        <Text role="alert" size="small" tone="danger">
          {error || loadError || state?.error}
        </Text>
      )}
    </section>
  );
}
const styles = stylex.create({
  root: {
    display: "flex",
    minWidth: 0,
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
  },
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.xs,
  },
  pin: { display: "flex", alignItems: "center", gap: space.xs },
  picker: { flexShrink: 0 },
});
