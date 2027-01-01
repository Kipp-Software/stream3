import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { PlayerControl, PlayerRoster } from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { Field, Input } from "../ui/Field";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { integrationStyles as layout } from "../ui/integration.styles";

export function ComponentPlayers({
  client,
  pluginId,
  pluginRevision,
  disabled,
}: {
  client: Stream3Client;
  pluginId: string;
  pluginRevision: number;
  disabled: boolean;
}) {
  const [roster, setRoster] = useState<PlayerRoster>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await client.request(
          "/api/plugins/players",
          { pluginId, pluginRevision, command: { type: "list" } },
          { signal },
        );
        if (!signal.aborted) {
          setRoster(next);
          if (!next.identifying) setCode("");
          setOffline(false);
        }
      } catch {
        if (!signal.aborted) setOffline(true);
      } finally {
        if (!signal.aborted) timer = setTimeout(() => void refresh(), 2000);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, pluginId, pluginRevision, busy]);
  async function run(command: PlayerControl["command"]) {
    if (busy || disabled) return;
    setBusy(true);
    setError("");
    try {
      const next = await client.request("/api/plugins/players", {
        pluginId,
        pluginRevision,
        command,
      });
      setRoster(next);
      setOffline(false);
      setCode("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update this player.",
      );
    } finally {
      setBusy(false);
    }
  }
  const locked = disabled || busy || offline;
  return (
    <section aria-label="Live players" {...stylex.props(layout.section)}>
      <h3 {...stylex.props(layout.sectionTitle)}>Live players</h3>
      <Text size="small" tone="muted">
        Publish the overlay and add it to a scene. Choose one player for each
        playlist. Refreshing the browser source or republishing ends its access.
      </Text>
      {offline && (
        <Text as="p" tone="warning">
          Player status unavailable. Reconnecting…
        </Text>
      )}
      {error && (
        <Text as="p" tone="warning">
          {error}
        </Text>
      )}
      {roster && !roster.players.length && (
        <Text size="small">Waiting for a published player…</Text>
      )}
      {roster?.players
        .filter((p) => p.designated)
        .map(({ session, name, overlay, playback }) => (
          <div key={session} {...stylex.props(layout.row)}>
            <div {...stylex.props(layout.name)}>
              <Text>
                {overlay} · {name}
              </Text>
              <Text
                size="small"
                tone={playback?.status === "error" ? "warning" : "muted"}
              >
                {playback
                  ? playback.title +
                    " · " +
                    (playback.reason ?? playback.status)
                  : "Waiting for a playlist"}
              </Text>
            </div>
            <ActionGroup>
              {playback && playback.status !== "ended" && (
                <Button
                  size="small"
                  disabled={locked}
                  onClick={() =>
                    void run({
                      type: "skip",
                      session,
                      playbackId: playback.playbackId,
                    })
                  }
                >
                  Skip
                </Button>
              )}
              <Button
                size="small"
                disabled={locked}
                onClick={() => void run({ type: "release", session })}
              >
                Release player
              </Button>
            </ActionGroup>
          </div>
        ))}
      {!!roster?.players.some((p) => !p.designated) && (
        <>
          <Text size="small" tone="warning">
            Use off air. Codes appear over unpaired live sources for 20 seconds.
          </Text>
          <ActionGroup>
            <Button
              size="small"
              disabled={locked || roster.identifying}
              onClick={() => void run({ type: "identify" })}
            >
              Show player codes
            </Button>
          </ActionGroup>
          {roster.identifying && (
            <Field label="Code shown in the scene" layout="row">
              <Input
                value={code}
                aria-label="Code shown in the scene"
                inputMode="numeric"
                maxLength={6}
                disabled={locked}
                onChange={(event) => setCode(event.target.value)}
              />
              <Button
                disabled={locked || !/^\d{6}$/.test(code)}
                onClick={() => void run({ type: "authorize", code })}
              >
                Authorize player
              </Button>
            </Field>
          )}
        </>
      )}
    </section>
  );
}
