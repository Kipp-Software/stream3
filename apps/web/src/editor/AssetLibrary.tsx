import * as stylex from "@stylexjs/stylex";
import { EmptyState } from "../ui/EmptyState";
import { ListItemButton } from "../ui/ListItemButton";
import { colors, space, type } from "../ui/tokens.stylex";
import { Text } from "../ui/Text";
import { Input } from "../ui/Field";
import { Button, IconButton } from "../ui/Button";
import { useRef, useState } from "react";
import { FileType2, Image, Plus, Trash2 } from "lucide-react";
import { assetSource, assetUrl, type Asset } from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";

export function AssetLibrary({
  client,
  overlayId,
  assets,
  disabled,
  onUse,
  refresh,
}: {
  client: Stream3Client;
  overlayId: string;
  assets: readonly Asset[];
  disabled: boolean;
  onUse: (asset: Asset) => void;
  refresh: () => Promise<unknown>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false),
    [error, setError] = useState("");
  const run = async (operation: () => Promise<unknown>) => {
    setWorking(true);
    setError("");
    try {
      await operation();
      await refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not update assets",
      );
    } finally {
      setWorking(false);
    }
  };
  return (
    <section {...stylex.props(styles.root)} aria-label="Design assets">
      <div {...stylex.props(styles.heading)}>
        <strong {...stylex.props(styles.title)}>Design assets</strong>
        <Button
          type="button"
          disabled={working || disabled}
          onClick={() => input.current?.click()}
        >
          <Plus size={14} /> Add files
        </Button>
      </div>
      <Text as="p" tone="muted" size="small">
        Images, GIFs, and fonts stored with this design. Included in portable
        exports.
      </Text>
      <Input
        ref={input}
        type="file"
        hidden
        multiple
        accept=".png,.jpg,.jpeg,.gif,.webp,.woff,.woff2,.ttf,.otf"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          void run(async () => {
            for (const file of files) {
              if (file.size > 20 * 1024 * 1024)
                throw new Error(`${file.name} exceeds 20 MB`);
              const bytes = new Uint8Array(await file.arrayBuffer());
              let binary = "";
              for (let offset = 0; offset < bytes.length; offset += 8192)
                binary += String.fromCharCode(
                  ...bytes.subarray(offset, offset + 8192),
                );
              await client.request("/api/assets/upload", {
                overlayId,
                name: file.name,
                data: btoa(binary),
              });
            }
          });
        }}
      />
      {error && (
        <Text as="p" tone="warning" role="alert">
          {error}
        </Text>
      )}
      {working && (
        <Text as="output" paragraph tone="muted" size="small">
          Updating assets…
        </Text>
      )}
      {!assets.length && (
        <EmptyState>
          Add a logo, background, animated alert, or font.
        </EmptyState>
      )}
      <div>
        {assets.map((asset) => (
          <div {...stylex.props(styles.row)} key={asset.id}>
            <ListItemButton
              disabled={working || disabled}
              aria-label={`Add ${asset.name} to the canvas`}
              onClick={() => onUse(asset)}
              title={<span title={asset.name}>{asset.name}</span>}
              description={
                <>
                  {asset.kind === "image" ? <Image size={11} /> : null}{" "}
                  {Math.max(1, Math.round(asset.bytes / 1024))} KB
                </>
              }
              leading={
                <span {...stylex.props(styles.thumbnail)}>
                  {asset.kind === "image" ? (
                    <img
                      src={assetUrl(assetSource(asset.id), client.session.url)}
                      alt=""
                      loading="lazy"
                      {...stylex.props(styles.image)}
                    />
                  ) : (
                    <FileType2 size={20} />
                  )}
                </span>
              }
            />
            <IconButton
              type="button"
              variant="quiet"
              label={`Remove ${asset.name}`}
              title="Remove unused asset"
              disabled={working || disabled}
              onClick={() =>
                void run(() =>
                  client.request("/api/assets/remove", { id: asset.id }),
                )
              }
            >
              <Trash2 size={13} />
            </IconButton>
          </div>
        ))}
      </div>
    </section>
  );
}

const styles = stylex.create({
  root: { paddingBlock: space.lg, paddingInline: space.lg },
  heading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  title: { fontSize: type.body, fontWeight: 500 },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    paddingBlock: 3,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  thumbnail: {
    width: 38,
    height: 38,
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    backgroundColor: colors["--input"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 4,
    overflow: "hidden",
  },
  image: { maxWidth: "100%", maxHeight: "100%", objectFit: "contain" },
});
