import * as stylex from "@stylexjs/stylex";
import { colors, space, type } from "../ui/tokens.stylex";
import { Field } from "../ui/Field";
import { Note, Steps, Step } from "../ui/Instructions";
import { Checkbox } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { Button } from "../ui/Button";
import { useEffectEvent, useEffect, useRef, useState } from "react";
import type {
  ApiRequest,
  YoutubeStudioCatalog,
  AccountDestination,
} from "@stream3/contracts";
type Settings = NonNullable<AccountDestination["youtube"]>;
export function YoutubeStudioSetup({
  request,
  accountId,
  value,
  onChange,
  disabled,
}: {
  request: ApiRequest;
  accountId: string;
  value: Settings | null;
  onChange: (value: Settings | null) => void;
  disabled: boolean;
}) {
  const [catalog, setCatalog] = useState<YoutubeStudioCatalog | null>(null);
  const [broadcastId, setBroadcastId] = useState(
    value?.studio?.broadcastId ?? "",
  );
  const [portraitId, setPortraitId] = useState(
    value?.studio?.portraitStreamId ?? "",
  );
  const [paired, setPaired] = useState(!!value?.studio?.paired);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await request("/api/accounts/youtube/studio", {});
      if (alive.current) {
        if (result.accountId !== accountId)
          throw new Error(
            "The YouTube account changed. Select the connected account again.",
          );
        setCatalog(result);
      }
    } catch (error) {
      if (alive.current) setError((error as Error).message);
    } finally {
      if (alive.current) setLoading(false);
    }
  };
  useEffect(() => {
    alive.current = true;
    let active = true;
    void request("/api/accounts/youtube/studio", {})
      .then((result) => {
        if (!active) return;
        if (result.accountId !== accountId)
          throw new Error(
            "The YouTube account changed. Select the connected account again.",
          );
        setCatalog(result);
      })
      .catch((error) => {
        if (active) setError((error as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      alive.current = false;
    };
  }, [request, accountId]);
  const broadcast = catalog?.broadcasts.find((b) => b.id === broadcastId);
  const valid =
    !!broadcast?.streamId &&
    broadcast.autoStart &&
    broadcast.autoStop &&
    portraitId !== broadcast.streamId &&
    !!catalog?.streams.some((s) => s.id === portraitId);
  const publishSelection = useEffectEvent(onChange);
  useEffect(() => {
    if (!catalog) return;
    publishSelection(
      valid && paired && broadcast
        ? {
            title: broadcast.title,
            privacy: broadcast.privacy,
            madeForKids: broadcast.madeForKids,
            studio: { broadcastId, portraitStreamId: portraitId, paired: true },
          }
        : null,
    );
  }, [catalog, broadcastId, portraitId, paired, broadcast, valid]);
  return (
    <section
      {...stylex.props(styles.root)}
      aria-label="YouTube paired broadcast"
    >
      <Note>
        <strong>Pair feeds in YouTube Studio</strong>
        <Steps>
          <Step>
            <span>
              Create a broadcast in{" "}
              <a
                href="https://studio.youtube.com"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => {
                  if (!window.stream3) return;
                  event.preventDefault();
                  void window.stream3
                    .openExternal("https://studio.youtube.com")
                    .catch((cause) => {
                      setError(
                        `Could not open the browser: ${(cause as Error).message}`,
                      );
                    });
                }}
              >
                YouTube Studio ↗
              </a>
              .
            </span>
          </Step>
          <Step>
            <span>
              Enable vertical streaming, select <b>Encoder</b>, and pair a
              separate portrait stream key.
            </span>
          </Step>
          <Step>
            <span>
              Enable <b>Auto-start</b> and <b>Auto-stop</b>, then select both
              feeds below.
            </span>
          </Step>
        </Steps>
        <Text as="p" tone="muted" size="small">
          Pairing requires Studio; the public API cannot do it. stream3
          retrieves both keys securely. If Encoder is unavailable, your channel
          does not yet support this feature.
        </Text>
      </Note>
      <Field label="Upcoming broadcast">
        <Select
          value={broadcastId}
          disabled={disabled || loading}
          onValueChange={(selectedValue) => {
            setBroadcastId(selectedValue);
            setPaired(false);
            onChange(null);
          }}
          options={[
            { value: "", label: "Select a Studio broadcast" },
            ...(catalog?.broadcasts.map((b) => ({
              value: b.id,
              label: (
                <>
                  {b.title} · {b.privacy}
                </>
              ),
            })) ?? []),
            ...(broadcastId &&
            !catalog?.broadcasts.some((b) => b.id === broadcastId)
              ? [
                  {
                    value: broadcastId,
                    label: "Saved broadcast · reload to check",
                  },
                ]
              : []),
          ]}
        />
      </Field>
      {broadcast && (
        <Text as="p" tone="muted" size="small">
          {broadcast.privacy} ·{" "}
          {broadcast.madeForKids ? "Made for kids" : "Not made for kids"}
          {!broadcast.streamId || !broadcast.autoStart || !broadcast.autoStop
            ? " · Finish stream key, Auto-start, and Auto-stop setup in Studio."
            : ""}
        </Text>
      )}
      <Field label="Paired portrait stream">
        <Select
          value={portraitId}
          disabled={disabled || loading}
          onValueChange={(selectedValue) => {
            setPortraitId(selectedValue);
            setPaired(false);
            onChange(null);
          }}
          options={[
            { value: "", label: "Select the portrait stream paired in Studio" },
            ...(catalog?.streams
              .filter((s) => s.id !== broadcast?.streamId)
              .map((s) => ({ value: s.id, label: s.title })) ?? []),
            ...(portraitId && !catalog?.streams.some((s) => s.id === portraitId)
              ? [
                  {
                    value: portraitId,
                    label: "Saved portrait stream · reload to check",
                  },
                ]
              : []),
          ]}
        />
      </Field>
      <label {...stylex.props(styles.confirm)}>
        <Checkbox
          checked={paired}
          disabled={disabled || loading || !valid}
          onCheckedChange={(nextChecked) => setPaired(nextChecked)}
        />{" "}
        I paired these landscape and portrait streams in YouTube Studio.
      </label>
      <Button
        loading={loading}
        type="button"
        disabled={disabled || loading}
        onClick={() => void load()}
      >
        Reload Studio broadcasts
      </Button>
      {catalog && !catalog.broadcasts.length && (
        <output>
          No upcoming broadcasts found. Create one in Studio, then reload.
        </output>
      )}
      {catalog?.truncated && (
        <Text as="p" tone="muted" size="small">
          Showing up to 150 broadcasts and streams. Archive old items in Studio
          if your selection is missing.
        </Text>
      )}
      {error && (
        <Text as="p" tone="danger" role="alert">
          {error}
        </Text>
      )}
    </section>
  );
}

const styles = stylex.create({
  root: {
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
    minWidth: 0,
    fontSize: type.body,
  },
  confirm: {
    flexDirection: "row",
    color: colors["--text"],
    display: "flex",
    alignItems: "flex-start",
    gap: space.md,
    fontSize: type.body,
    lineHeight: 1.5,
  },
});
