import * as stylex from "@stylexjs/stylex";
import { useEffect, useState } from "react";
import {
  type ApiOutput,
  type SourceLibrary,
  visualSourceKind,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { colors, shape, space } from "../ui/tokens.stylex";
import { PeakMeter, useAudioLevels } from "./AudioWorkspace";

type Source = SourceLibrary["sources"][number];

// Checking a source only samples its existing feed. Never enable a placement,
// unmute a microphone or publish a change to make a preview appear.
export function SourceCheck({
  source,
  client,
  disabled,
  activeTest,
  onTest,
}: {
  source: Source;
  client: Stream3Client;
  disabled: boolean;
  activeTest?: string;
  onTest?: (id: string) => void;
}) {
  const visual =
    visualSourceKind(source.inputKind) || source.inputKind === "browser_source";
  const [requested, setRequested] = useState(false);
  const testing =
    requested && (activeTest === undefined || activeTest === source.inputUuid);
  if (requested && (!testing || disabled)) setRequested(false);
  if (!source.audio && !visual)
    return (
      <Text size="small" tone="muted">
        No preview available for this source type.
      </Text>
    );
  return (
    <>
      <ActionGroup>
        <Button
          size="small"
          variant="secondary"
          disabled={disabled && !testing}
          onClick={() => {
            setRequested(!testing);
            onTest?.(testing ? "" : source.inputUuid);
          }}
        >
          {testing ? "Stop test" : "Test signal"}
        </Button>
        <Text size="small" tone="muted">
          Testing leaves your live mix and scene visibility unchanged.
        </Text>
      </ActionGroup>
      {testing && !disabled && (
        <>
          {visual && <FrameCheck client={client} source={source} />}
          {source.audio && <AudioCheck client={client} source={source} />}
        </>
      )}
    </>
  );
}

function FrameCheck({
  source,
  client,
}: {
  source: Source;
  client: Stream3Client;
}) {
  const [capture, setCapture] =
    useState<ApiOutput<"/api/obs/source-preview">>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void client
      .request(
        "/api/obs/source-preview",
        { inputUuid: source.inputUuid },
        { signal: controller.signal },
      )
      .then(
        (frame) => {
          if (!controller.signal.aborted) setCapture(frame);
        },
        (reason) => {
          if (!controller.signal.aborted)
            setError(
              reason instanceof Error
                ? reason.message
                : "Could not capture a frame. Check the selected source.",
            );
        },
      );
    return () => controller.abort();
  }, [client, source.inputUuid, refresh]);
  return (
    <div {...stylex.props(styles.stack)}>
      {error ? (
        <Text role="alert" tone="warning">
          {error}
        </Text>
      ) : capture ? (
        <img
          {...stylex.props(styles.frame)}
          alt={`Test frame from ${source.inputName}`}
          src={capture.image}
          onError={() =>
            setError(
              "The test frame could not be displayed. Check the selected device.",
            )
          }
        />
      ) : (
        <Text as="output">Waiting for a frame…</Text>
      )}
      {(capture || error) && (
        <ActionGroup>
          <Button
            variant="quiet"
            size="small"
            onClick={() => {
              setError("");
              setCapture(undefined);
              setRefresh((value) => value + 1);
            }}
          >
            Capture another frame
          </Button>
          <Text size="small" tone="muted">
            Check for the expected image. If blank, review the device and its
            permissions.
          </Text>
        </ActionGroup>
      )}
    </div>
  );
}

function AudioCheck({
  source,
  client,
}: {
  source: Source;
  client: Stream3Client;
}) {
  const levels = useAudioLevels(client, true);
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setWaiting(false), 1600);
    return () => clearTimeout(timer);
  }, []);
  const peak = levels.find(
    (level) => level.inputUuid === source.inputUuid,
  )?.peak;
  return (
    <div {...stylex.props(styles.stack)}>
      <Text size="small">
        {source.audio?.muted ? "Muted in the mix. " : ""}
        {peak === undefined
          ? waiting
            ? "Make a sound and watch the level."
            : "No level received. Check the input and its permissions."
          : "Make a sound and watch the level. Check a test recording to confirm the final mix."}
      </Text>
      {peak !== undefined && (
        <div {...stylex.props(styles.meter)}>
          <PeakMeter peak={peak} name={source.inputName} />
        </div>
      )}
    </div>
  );
}

const styles = stylex.create({
  frame: {
    width: "100%",
    maxWidth: 480,
    maxHeight: 270,
    objectFit: "contain",
    backgroundColor: colors["--hover"],
    borderRadius: shape.control,
  },
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    minWidth: 0,
  },
  meter: { display: "flex", maxWidth: 480, paddingBlock: space.lg },
});
