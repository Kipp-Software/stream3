import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput, CompiledCommunityApp } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { ActionGroup } from "../ui/ActionGroup";
import { integrationStyles as layout } from "../ui/integration.styles";

type Summary = ApiOutput<"/api/community-apps/summary">;
export function PublisherReleases({
  summary,
  client,
  disabled,
  review,
  run,
}: {
  summary: Summary;
  client: Stream3Client;
  disabled: boolean;
  review: (app: CompiledCommunityApp, digest: string) => Promise<void>;
  run: (label: string, operation: () => Promise<string>) => void;
}) {
  const [feed, setFeed] = useState<ApiOutput<"/api/community-apps/releases">>();
  const [channel, setChannel] = useState("stable");
  if (!summary.updates) return null;
  const { requestId, revision, version } = summary.installation;
  const target = { requestId, expectedRevision: revision };
  const visible = feed?.releases.filter(
    (item) => item.channel === channel && item.version !== version,
  );
  return (
    <section aria-label="Publisher releases" {...stylex.props(layout.section)}>
      <h3 {...stylex.props(layout.sectionTitle)}>Publisher releases</h3>
      <Text size="small" tone="muted" xstyle={layout.name}>
        Checking contacts {summary.updates.feed}. Review each download before
        installing.{" "}
        {summary.updates.ed25519
          ? "Feed downloads require a signature from the publisher key in your installed package."
          : "The publisher supplies the archive digest. Its identity is unverified."}
      </Text>
      <ActionGroup>
        <Button
          size="small"
          disabled={disabled}
          onClick={() =>
            run("Checking for releases", async () => {
              setFeed(undefined);
              setFeed(
                await client.request("/api/community-apps/releases", target),
              );
              return "Checked the publisher feed.";
            })
          }
        >
          Check for releases
        </Button>
        <Select
          aria-label="Release channel"
          value={channel}
          disabled={disabled}
          onValueChange={setChannel}
          options={[
            { value: "stable", label: "Stable" },
            { value: "preview", label: "Preview" },
          ]}
        />
      </ActionGroup>
      {visible?.length === 0 && (
        <Text size="small" tone="muted">
          No other releases on this channel.
        </Text>
      )}
      {visible?.map((item) => (
        <div key={item.version} {...stylex.props(layout.row)}>
          <div {...stylex.props(layout.name)}>
            <Text>Version {item.version}</Text>
            {item.signature && (
              <Text size="small">
                Signed release · {summary.metadata?.publisherId}
              </Text>
            )}
            {item.helperSha256 && (
              <Text size="small" xstyle={layout.name}>
                Helper SHA-256 · {item.helperSha256}
              </Text>
            )}
            {item.notes && <Text size="small">{item.notes}</Text>}
          </div>
          <Button
            size="small"
            disabled={disabled}
            onClick={() =>
              run("Downloading release", async () => {
                const app = await client.request(
                  "/api/community-apps/download",
                  { ...target, release: item },
                );
                await review(app, item.sha256);
                return "Downloaded for review.";
              })
            }
          >
            Download to review
          </Button>
        </div>
      ))}
    </section>
  );
}
