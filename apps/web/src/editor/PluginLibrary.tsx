import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  communityAssetMime,
  equalPluginManifest,
  libraryPath,
  libraryValues,
  parsePluginManifest,
  pluginAssetHash,
  pluginAssetKind,
  validatePluginMedia,
  type CommunityAssetPayload,
  type PluginComponent,
  type PluginLibraryValues,
  type PluginManifest,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Dialog, DialogActions, dialogLayout } from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { CheckboxField } from "../ui/Checkbox";
import { Select } from "../ui/Select";
import { Slider } from "../ui/Slider";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";

type Props = {
  client: Stream3Client;
  overlayId: string;
  manifest: PluginManifest;
  componentId: string;
  disabled: boolean;
  apply: (manifest: PluginManifest) => void;
};
type Html = Extract<PluginComponent, { html: string }>;
export function PluginLibrary(props: Props) {
  const [open, setOpen] = useState(false);
  const component = props.manifest.components.find(
    (item) => item.id === props.componentId,
  );
  if (!component?.html || !component.library?.length) return null;
  return (
    <>
      <Button disabled={props.disabled} onClick={() => setOpen(true)}>
        Edit media ({component.library.length})
      </Button>
      {open && (
        <MediaEditor
          {...props}
          initial={component}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

function MediaEditor({
  client,
  manifest,
  initial,
  overlayId,
  apply,
  disabled,
  close,
}: Props & { initial: Html; close: () => void }) {
  const [baseline] = useState(manifest);
  const [component, setComponent] = useState(initial);
  const [uploads, setUploads] = useState<Record<string, CommunityAssetPayload>>(
    {},
  );
  const slots = component.library!;
  const [id, select] = useState(slots[0]!.id);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const stale = disabled || !equalPluginManifest(baseline, manifest);
  useEffect(() => {
    if (stale) request.current?.abort();
    return () => request.current?.abort();
  }, [stale]);
  const path = libraryPath(id);
  const slot = slots.find((item) => item.id === id)!;
  const settings = libraryValues(component)[id]!;
  const asset = component.assets?.find((item) => item.path === settings.asset);
  const upload = uploads[path];
  const src = asset
    ? upload
      ? "data:" + upload.mime + ";base64," + upload.data
      : new URL("/plugin-assets/" + asset.hash, client.session.url).href
    : undefined;
  const audiovisual = settings.kind === "audio" || settings.kind === "video";
  function change(
    values: PluginLibraryValues[string],
    file?: CommunityAssetPayload,
  ) {
    const previous = component.libraryValues?.[id];
    const next = values.source === "initial" ? {} : { ...previous, ...values };
    const reset = values.source !== undefined;
    const assets = reset
      ? (component.assets ?? []).filter((item) => item.path !== path)
      : component.assets?.slice();
    const queued = { ...uploads };
    if (reset) delete queued[path];
    if (file) {
      queued[path] = file;
      const { bytes, mime, hash } = file;
      assets?.push({ path, hash, mime, bytes });
    }
    if (
      Object.values(queued).reduce((sum, item) => sum + item.bytes, 0) >
      48 * 1024 * 1024
    )
      throw new Error(
        "Apply these changes before selecting more than 48 MiB of media.",
      );
    setUploads(queued);
    setComponent({
      ...component,
      assets,
      libraryValues: { ...component.libraryValues, [id]: next },
    });
    setError("");
  }
  async function read(file: File) {
    setBusy(true);
    try {
      const mime = communityAssetMime(file.name.toLowerCase());
      if (!mime || file.size > 20 * 1024 * 1024)
        throw new Error("Use a supported file up to 20 MiB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      validatePluginMedia(bytes, mime);
      const asset = {
        mime,
        path,
        bytes: bytes.length,
        hash: await pluginAssetHash(bytes),
      };
      if (!slot.accept.includes(pluginAssetKind(asset)))
        throw new Error("Choose one of the listed media types.");
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 8192)
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      change({ source: "file" }, { ...asset, data: btoa(binary) });
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not read file.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (stale || busy) return;
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const next = parsePluginManifest({
        ...manifest,
        components: manifest.components.map((item) =>
          item.id === component.id ? component : item,
        ),
      });
      for (const asset of Object.values(uploads))
        await client.request(
          "/api/assets/component",
          { overlayId, asset },
          { signal: controller.signal },
        );
      if (controller.signal.aborted) return;
      apply(next);
      close();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not save media.",
      );
    } finally {
      setBusy(false);
    }
  }
  const framed = stylex.props(styles.framing(settings.zoom, settings.fit));
  return (
    <Dialog
      title="Edit media"
      busy={busy}
      onClose={close}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <Field label="Media slot">
          <Select
            aria-label="Media slot"
            filterLabel={slots.length > 8 ? "Search media slots" : undefined}
            value={id}
            disabled={busy}
            options={slots.map((item) => ({
              value: item.id,
              label: item.label,
            }))}
            onValueChange={select}
          />
        </Field>
        <div
          {...stylex.props(styles.preview)}
          aria-label={slot.label + " preview"}
        >
          {settings.kind === "image" ? (
            <img {...framed} alt={slot.label} src={src} />
          ) : settings.kind === "video" ? (
            <video {...framed} controls muted loop={settings.loop} src={src} />
          ) : settings.kind === "audio" ? (
            // oxlint-disable-next-line jsx-a11y/media-has-caption -- The owner is auditioning a local file with no supplied captions.
            <audio
              controls
              aria-label={slot.label}
              src={src}
              loop={settings.loop}
            />
          ) : settings.kind === "font" ? (
            <FontSample key={src} src={src!} title={settings.title} />
          ) : (
            <Text>{settings.title || "No media selected"}</Text>
          )}
        </div>
        <ActionGroup>
          <Input
            hidden
            ref={input}
            type="file"
            aria-label="Choose media"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void read(file);
            }}
          />
          <Button
            size="small"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            Choose file
          </Button>
          <Button
            size="small"
            disabled={busy || !asset}
            onClick={() => change({ source: "text" })}
          >
            Text only
          </Button>
          <Button
            size="small"
            disabled={busy}
            onClick={() => change({ source: "initial" })}
          >
            Restore original
          </Button>
        </ActionGroup>
        <Text size="small" tone="muted">
          {slot.accept.join(" · ")} · Up to 20 MiB per file
        </Text>
        <Field label="Label">
          <Input
            aria-label="Label"
            value={settings.title}
            disabled={busy}
            maxLength={80}
            onChange={(event) => change({ title: event.currentTarget.value })}
          />
        </Field>
        {(settings.kind === "image" || settings.kind === "video") && (
          <>
            <Field label={"Zoom · " + settings.zoom + "%"}>
              <Slider
                aria-label="Zoom"
                min={25}
                max={300}
                disabled={busy}
                value={settings.zoom}
                onValueChange={(zoom) => change({ zoom })}
              />
            </Field>
            <CheckboxField
              label="Crop to fill"
              checked={settings.fit === "cover"}
              disabled={busy}
              onCheckedChange={(value) =>
                change({ fit: value ? "cover" : "contain" })
              }
            />
          </>
        )}
        {audiovisual && (
          <>
            <Field label={"Playback volume · " + settings.volume + "%"}>
              <Slider
                aria-label="Playback volume"
                min={0}
                max={100}
                disabled={busy}
                value={settings.volume}
                onValueChange={(volume) => change({ volume })}
              />
            </Field>
            <CheckboxField
              label="Loop playback"
              checked={settings.loop}
              disabled={busy}
              onCheckedChange={(loop) => change({ loop })}
            />
          </>
        )}
        <Text size="small" tone="muted">
          Only the draft changes. Publish the overlay separately when ready.
        </Text>
        {(stale || error) && (
          <Text size="small" role="alert" tone="danger">
            {stale ? "The layer changed. Close and reopen this editor." : error}
          </Text>
        )}
      </div>
      <DialogActions>
        <Button size="small" disabled={busy} onClick={close}>
          Discard
        </Button>
        <Button
          size="small"
          variant="primary"
          disabled={stale}
          loading={busy}
          onClick={() => void save()}
        >
          Apply to draft
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function FontSample({ src, title }: { src: string; title: string }) {
  const [font, setFont] = useState("");
  useEffect(() => {
    let alive = true;
    const face = new FontFace(
      "Slot-" + crypto.randomUUID(),
      "url(" + JSON.stringify(src) + ")",
    );
    void face.load().then(
      () => {
        if (alive) {
          document.fonts.add(face);
          setFont(face.family);
        }
      },
      () => {
        if (alive) setFont("error");
      },
    );
    return () => {
      alive = false;
      document.fonts.delete(face);
    };
  }, [src]);
  return (
    <span {...stylex.props(styles.sample(font))}>
      {font === "error" ? "Font unavailable" : title || "Aa Bb 123"}
    </span>
  );
}
const styles = stylex.create({
  preview: {
    height: 180,
    maxWidth: "100%",
    width: 180,
    alignSelf: "center",
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    backgroundColor: colors["--input"],
    overflow: "hidden",
    overflowWrap: "anywhere",
    paddingBlock: space.xs,
    paddingInline: space.xs,
    gridTemplateColumns: "minmax(0, 1fr)",
    gridTemplateRows: "minmax(0, 1fr)",
  },
  framing: (zoom: number, fit: string) => ({
    width: "100%",
    height: "100%",
    objectFit: fit,
    transform: "scale(" + zoom / 100 + ")",
  }),
  sample: (family: string) => ({ fontFamily: family }),
});
