import { readCommunityArchive } from "./files";
import { useCompanionImpact } from "./use-companion-impact";
import { useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  communityPermissions,
  communityAppArchiveBytes,
  type ApiInput,
  type CommunityUpgradePlan,
  type InstalledPlugin,
} from "@stream3/contracts";
import { CommunityAppReview, AppConsent } from "./CommunityAppReview";
import { ContentSection } from "../ui/ContentSection";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { Input } from "../ui/Field";
import { Text } from "../ui/Text";

type Review = {
  input: ApiInput<"/api/community-apps/upgrade-plan">;
  plugins: readonly InstalledPlugin[];
  previous: Map<string, readonly string[]>;
  companions: string[];
  digests: Map<string, string>;
};
export function CommunityUpgrades({
  client,
  active,
  disabled,
  changed,
  dirty,
}: {
  client: Stream3Client;
  active: boolean;
  dirty: ReadonlySet<string>;
  disabled: boolean;
  changed: (plan: CommunityUpgradePlan) => void;
}) {
  const chooser = useRef<HTMLInputElement>(null);
  const [approved, setApproved] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const impact = useCompanionImpact(client, review?.companions ?? []);
  const [plans, setPlans] = useState<readonly CommunityUpgradePlan[]>([]);
  const [repair, setRepair] = useState<CommunityUpgradePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!active || disabled) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/community-apps/upgrade-plans",
        {},
        { signal: controller.signal },
      )
      .then((result) => {
        if (!controller.signal.aborted) setPlans(result.plans);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load upgrade plans.",
          );
      });
    return () => controller.abort();
  }, [client, active, disabled]);
  const run = async (operation: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Upgrade failed; review is retained.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const accept = (plan: CommunityUpgradePlan) => {
    setPlans((previous) => [
      plan,
      ...previous.filter((item) => item.planId !== plan.planId),
    ]);
    setReview(null);
    setRepair(null);
    changed(plan);
    setNotice(
      plan.status === "complete"
        ? "Upgrade complete. Activate actions and publish components explicitly."
        : "Upgrade incomplete. Resolve the reported error and resume the plan.",
    );
  };
  return (
    <ContentSection title="Related apps">
      <ActionGroup>
        <Button
          size="small"
          disabled={disabled || busy || !!review}
          onClick={() => chooser.current?.click()}
        >
          {repair ? "Choose replacement ZIPs" : "Choose upgrade ZIPs"}
        </Button>
      </ActionGroup>
      <Input
        ref={chooser}
        type="file"
        accept=".zip,application/zip"
        multiple
        hidden
        aria-label="Related app upgrade ZIPs"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (!files.length) return;
          void run(async () => {
            if (files.length < 2 || files.length > 8)
              throw new Error("Choose 2–8 app ZIPs.");
            if (
              files.some((file) => file.size > communityAppArchiveBytes) ||
              files.reduce((n, file) => n + file.size, 0) > 36 * 1024 * 1024
            )
              throw new Error("Selected archives exceed 36 MiB combined.");
            const apps = [];
            const digests = new Map<string, string>();
            for (const file of files) {
              const { app, digest } = await readCommunityArchive(file);
              if (digests.has(app.manifest.metadata.id))
                throw new Error("Choose one ZIP per app.");
              digests.set(app.manifest.metadata.id, digest);
              apps.push(app);
            }
            const [installed, catalog] = await Promise.all([
              client.request("/api/community-apps/list", {}),
              client.request("/api/plugins/list", {}),
            ]);
            const updates = apps.map((app) => {
              const installation = installed.installations.find(
                (item) =>
                  item.appId === app.manifest.metadata.id &&
                  item.status !== "removed",
              );
              if (!installation)
                throw new Error(
                  `Install ${app.manifest.metadata.name} before upgrading it.`,
                );
              if (dirty.has(installation.requestId))
                throw new Error(
                  "Save or discard unfinished settings for " +
                    installation.name +
                    " first.",
                );
              return {
                requestId: installation.requestId,
                approvedPermissions: communityPermissions(app),
                expectedRevision: installation.revision,
                app,
                expectedPluginRevisions: Object.fromEntries(
                  app.plugins.map((plugin) => [
                    plugin.id,
                    catalog.plugins.find(
                      (item) => item.manifest.id === plugin.id,
                    )?.revision ?? 0,
                  ]),
                ),
              };
            });
            const previous = new Map<string, readonly string[]>();
            const companions: string[] = [];
            for (const update of updates) {
              const snapshot = await client.request(
                "/api/community-apps/summary",
                { requestId: update.requestId },
              );
              if (snapshot.installation.revision !== update.expectedRevision)
                throw new Error("An app changed. Review the upgrade again.");
              previous.set(update.requestId, snapshot.permissions);
              if (snapshot.companion && snapshot.installation.installationId)
                companions.push(snapshot.installation.installationId);
            }
            setApproved(false);
            setReview({
              previous,
              companions,
              digests,
              input: {
                planId: repair?.planId ?? crypto.randomUUID(),
                ...(repair ? { expectedRevision: repair.revision } : {}),
                updates,
              },
              plugins: catalog.plugins,
            });
          });
        }}
      />
      {review && (
        <>
          {impact && (
            <Text size="small" tone="warning">
              {impact}
            </Text>
          )}
          {review.input.updates.map((update) => (
            <CommunityAppReview
              key={update.requestId}
              app={update.app}
              archiveDigest={review.digests.get(
                update.app.manifest.metadata.id,
              )}
              plugins={review.plugins}
              previousPermissions={review.previous.get(update.requestId)}
            />
          ))}
          <AppConsent
            approved={approved}
            disabled={disabled || busy}
            onChange={setApproved}
          />
          <Button
            size="small"
            disabled={disabled || busy || !approved}
            onClick={() =>
              void run(async () =>
                accept(
                  await client.request(
                    "/api/community-apps/upgrade-plan",
                    review.input,
                  ),
                ),
              )
            }
          >
            Apply upgrade plan
          </Button>
          <Button
            size="small"
            disabled={busy}
            onClick={() => {
              setReview(null);
              setRepair(null);
            }}
          >
            Discard review
          </Button>
        </>
      )}
      {plans
        .filter((plan) => plan.status === "pending")
        .map((plan) => (
          <ContentSection key={plan.planId} title="Incomplete upgrade">
            {plan.installations.map((item) => (
              <Text key={item.requestId} size="small">
                {item.name} · {item.version}
                {item.error ? ` · ${item.error}` : ""}
              </Text>
            ))}
            <Button
              size="small"
              disabled={disabled || busy || !!review}
              onClick={() =>
                void run(async () =>
                  accept(
                    await client.request(
                      "/api/community-apps/resume-upgrade-plan",
                      { planId: plan.planId },
                    ),
                  ),
                )
              }
            >
              Resume upgrade
            </Button>
            <Button
              size="small"
              disabled={disabled || busy || !!review}
              onClick={() => {
                setRepair(plan);
                chooser.current?.click();
              }}
            >
              Repair upgrade
            </Button>
          </ContentSection>
        ))}
      {notice && (
        <Text as="output" size="small">
          {notice}
        </Text>
      )}
      {error && (
        <Text size="small" tone="danger" role="alert">
          {error}
        </Text>
      )}
    </ContentSection>
  );
}
