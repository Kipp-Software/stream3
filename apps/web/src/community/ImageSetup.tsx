import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  imageAccess,
  type ApiOutput,
  type CommunityConfiguration,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { Text } from "../ui/Text";
import { CheckboxField } from "../ui/Checkbox";
import { Button } from "../ui/Button";
import { Select } from "../ui/Select";
import { Field } from "../ui/Field";
import { OperationError } from "../ui/OperationError";
import { integrationStyles as layout } from "../ui/integration.styles";
import type { SettingsDraft } from "./CommunitySettings";

export function resetUploadDraft(
  configuration: CommunityConfiguration,
  draft: SettingsDraft | null,
  changed: (
    item: NonNullable<CommunityConfiguration["media"]>[number],
  ) => boolean,
) {
  const pending = { ...draft?.uploads };
  for (const item of configuration.media ?? []) {
    if (changed(item)) {
      if (configuration.approvedUploads?.[item.id]) pending[item.id] = null;
      else delete pending[item.id];
    }
  }
  return pending;
}

type Images = ApiOutput<"/api/community-settings/images">["images"];
export function ImageSetup({
  configuration,
  draft,
  disabled,
  client,
  edit,
}: {
  configuration: CommunityConfiguration;
  draft: SettingsDraft | null;
  disabled: boolean;
  client: Stream3Client;
  edit: (next: SettingsDraft | null) => void;
}) {
  const [images, setImages] = useState<Images>();
  const [selected, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const values = draft?.values ?? configuration.values;
  const source = images?.find((i) => i.preview === selected);
  const label = (id: string) =>
    configuration.media?.find((m) => m.id === id)?.label ?? id;
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const result = await client.request("/api/community-settings/images", {
        appId: configuration.appId,
      });
      setImages(result.images);
      select(result.images[0]?.preview ?? "");
    } catch {
      setError("Could not load recent images. Check the Live connection.");
    } finally {
      setBusy(false);
    }
  }
  if (!configuration.media?.length) return null;
  return (
    <div {...stylex.props(layout.section)}>
      <Text>Local images</Text>
      <Text size="small" tone="muted">
        Images expire after 10 minutes. Test captures locally before allowing
        automatic uploads. Turning off uploads stops future sends after you
        save. Check Discord for any send already in progress.
      </Text>
      {configuration.media.map((m) => {
        const destination = configuration.connections?.find(
          (c) =>
            c.provider === "discord" && m.discord && c.id === values[m.discord],
        );
        const current = configuration.approvedUploads?.[m.id];
        const staged = draft?.uploads?.[m.id];
        const effective = staged === undefined ? current : staged;
        const selectedTarget =
          destination?.revision &&
          effective?.connectionId === destination.id &&
          effective.revision === destination.revision;
        function toggle(checked: boolean) {
          const uploads = { ...draft?.uploads };
          if (checked && destination?.revision)
            uploads[m.id] = {
              connectionId: destination.id,
              revision: destination.revision,
            };
          else uploads[m.id] = null;
          if (!current && !uploads[m.id]) delete uploads[m.id];
          if (
            current &&
            current.connectionId === uploads[m.id]?.connectionId &&
            current.revision === uploads[m.id]?.revision
          )
            delete uploads[m.id];
          if (
            !Object.keys(uploads).length &&
            !Object.keys(draft?.directories ?? {}).length &&
            !Object.keys(draft?.secrets ?? {}).length &&
            JSON.stringify(values) === JSON.stringify(configuration.values)
          )
            edit(null);
          else
            edit({
              ...draft,
              revision: configuration.revision,
              values,
              secrets: draft?.secrets ?? {},
              uploads,
            });
        }
        return (
          <div {...stylex.props(layout.section)} key={m.id}>
            <Text size="small">
              {m.label} · {imageAccess(m)}
            </Text>
            {m.discord && (
              <>
                {destination?.revision ? (
                  <CheckboxField
                    label={
                      "Allow automatic image uploads from " +
                      m.label +
                      " to " +
                      destination.name
                    }
                    checked={!!selectedTarget}
                    disabled={disabled}
                    onCheckedChange={toggle}
                  />
                ) : (
                  <Text size="small" tone="muted">
                    Choose an available Discord webhook to enable sharing.
                  </Text>
                )}
                {current && !selectedTarget && staged !== null && (
                  <Button
                    size="small"
                    disabled={disabled}
                    onClick={() => toggle(false)}
                  >
                    Revoke previous upload approval
                  </Button>
                )}
                {current && staged === null && (
                  <Text size="small" tone="warning">
                    Uploads stop when you save.
                  </Text>
                )}
              </>
            )}
          </div>
        );
      })}
      <Button
        variant="quiet"
        size="small"
        loading={busy}
        disabled={disabled || busy}
        onClick={() => void refresh()}
      >
        {images ? "Refresh images" : "Preview recent images"}
      </Button>
      {error && <OperationError message={error} />}
      {images?.length === 0 && (
        <Text size="small">
          No recent images. Run a capture or open a picture in the app first.
        </Text>
      )}
      {images && source && (
        <>
          <Field label="Local preview">
            <Select
              value={selected}
              options={images.map((i, index) => ({
                value: i.preview,
                label:
                  index +
                  1 +
                  " · " +
                  label(i.media) +
                  " · " +
                  i.width +
                  " × " +
                  i.height,
              }))}
              onValueChange={(v) => v && select(v)}
            />
          </Field>
          <img
            {...stylex.props(styles.image)}
            src={
              client.session.url.replace(/\/$/, "") +
              "/plugin-media/" +
              configuration.appId +
              "/" +
              source.preview
            }
            alt={label(source.media) + " local preview"}
            onError={() =>
              setError("Image unavailable or expired. Refresh images.")
            }
          />
          <Text size="small" tone="muted">
            {Math.ceil(source.bytes / 1024)} KiB · Expires at{" "}
            {new Date(source.expiresAt).toLocaleTimeString()}
          </Text>
        </>
      )}
    </div>
  );
}
const styles = stylex.create({
  image: { maxWidth: "100%", maxHeight: 240, objectFit: "contain" },
});
