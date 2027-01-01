import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type {
  AutomationDraft,
  CommunityAppInstallation,
  CommunityConfiguration,
  InstalledPlugin,
} from "@stream3/contracts";
import {
  loadAutomationWorkspace,
  type AutomationWorkspaceState,
} from "../automation/workspace-state";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { commandApproval, resolveCommunityBindings } from "@stream3/contracts";
import {
  CommandReview,
  reviewCommands,
  initialBindings,
  type Review,
} from "./CommandReview";
import { ConfirmDialog, Dialog, DialogActions } from "../ui/Dialog";
import { OperationError } from "../ui/OperationError";
import { Text } from "../ui/Text";
import { integrationStyles as layout } from "../ui/integration.styles";
import { PluginOwnerControls } from "./PluginOwnerControls";
import { CommunityExtensions } from "./CommunityExtensions";
import { useCompanionImpact } from "./use-companion-impact";

export function AppActions({
  installation,
  configuration,
  client,
  plugins,
  active,
  disabled,
  ready,
  dirty,
  refreshKey,
  onDeactivation,
  companion,
  onAutomations,
}: {
  installation: CommunityAppInstallation;
  configuration?: CommunityConfiguration;
  client: Stream3Client;
  plugins: readonly InstalledPlugin[];
  active: boolean;
  disabled: boolean;
  ready: boolean;
  dirty: boolean;
  refreshKey: number;
  onDeactivation: () => void;
  companion: boolean;
  onAutomations?: (id: string) => void;
}) {
  const [state, setState] = useState<
    AutomationWorkspaceState & {
      reviewed: Readonly<AutomationWorkspaceState["execution"]["definitions"]>;
    }
  >();
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [review, setReview] = useState<Review>();
  const [copy, setCopy] = useState<readonly AutomationDraft[]>();
  const [copiedId, setCopiedId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ id: string; activate: boolean }>();
  const [preview, setPreview] = useState<{ id: string; name: string }>();
  const [notice, setNotice] = useState("");
  const working = useRef(false);
  const { requestId, revision, actionIds } = installation;
  const [deactivating, setDeactivating] = useState<number>();
  const confirmDeactivation = active && deactivating === revision;
  const impact = useCompanionImpact(
    client,
    confirmDeactivation ? [installation.installationId] : [],
  );
  if (deactivating !== undefined && !confirmDeactivation)
    setDeactivating(undefined);
  useEffect(() => {
    if (!active || !actionIds.length) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const { signal } = controller;
    async function load() {
      try {
        const next = await loadAutomationWorkspace(client, signal);
        // Live runtime revisions count deployments. The acknowledged catalog
        // preserves the draft revisions reviewed by Studio, including aliases.
        const applied =
          next.deployment.status === "active"
            ? next.deployment
            : next.deployment.status === "failed"
              ? await client.request(
                  "/api/automations/deployment",
                  {},
                  { signal },
                )
              : undefined;
        if (signal.aborted) return;
        setState({
          ...next,
          reviewed: applied?.request.definitions ?? next.execution.definitions,
        });
        const deployment = next.deployment;
        if (pending && deployment.status !== "pending") {
          if (
            deployment.status === "none" ||
            deployment.request.operationId !== pending.id
          )
            setError(
              "The deployment changed. Review the current actions before trying again.",
            );
          else if (deployment.status === "failed") setError(deployment.error);
          else
            setNotice(
              pending.activate
                ? "Action deployment confirmed."
                : "Actions deactivated.",
            );
          setPending(undefined);
        }
        if (deployment.status === "pending")
          timer = setTimeout(() => void load(), 1000);
      } catch (cause) {
        if (!signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not check deployed actions.",
          );
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, active, reload, refreshKey, actionIds.length, pending]);
  useEffect(() => {
    if (!preview || !active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const { signal } = controller;
    async function inspect(id: string, name: string) {
      try {
        const run = await client.request(
          "/api/automations/inspect",
          { id },
          { signal },
        );
        if (signal.aborted) return;
        if (run.status === "failed" || run.status === "interrupted")
          setError(name + " preview · " + run.error);
        else setNotice(name + " preview · " + run.status);
        if (["queued", "running", "waiting"].includes(run.status)) {
          timer = setTimeout(() => void inspect(id, name), 1500);
          return;
        }
        setPreview(undefined);
      } catch (cause) {
        if (!signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Check the preview in Automations.",
          );
          setPreview(undefined);
        }
      }
    }
    void inspect(preview.id, preview.name);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, active, preview]);
  async function run(operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await operation();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Check the current deployment before retrying.",
      );
    } finally {
      working.current = false;
      setBusy(false);
      setReload((value) => value + 1);
    }
  }
  async function deploy(selection?: Review) {
    const input = { requestId, expectedRevision: revision };
    if (selection && (!check || check.blocked)) return;
    const result = selection
      ? await client.request("/api/community-apps/activate", {
          ...input,
          ...(check?.overlaps.length
            ? { commandApproval: await commandApproval(check.overlaps) }
            : {}),
          drafts: selection.drafts.map(({ definition, revision }) => ({
            id: definition.id,
            expectedRevision: revision,
            enabled: selection.enabled.has(definition.id),
            expectedSettingsRevision: selection.settingsRevision,
            bindings: selection.bindings.get(definition.id)?.map((binding) => ({
              ...binding,
              commands: [...binding.commands],
            })),
          })),
        })
      : await client
          .request("/api/community-apps/deactivate", input)
          .finally(onDeactivation);
    if (result.status === "failed") throw new Error(result.error);
    setReview(undefined);
    if (result.status === "pending")
      setPending({ id: result.request.operationId, activate: !!selection });
    else
      setNotice(
        selection ? "Action deployment confirmed." : "Actions deactivated.",
      );
  }
  if (!actionIds.length) return null;
  const drafts = (state?.saved ?? []).filter((item) =>
    actionIds.includes(item.definition.id),
  );
  const live = (state?.execution.definitions ?? []).filter((item) =>
    actionIds.includes(item.definition.id),
  );
  const check = review
    ? reviewCommands(review, state?.reviewed ?? [])
    : undefined;
  const failure =
    state?.deployment.status === "failed" &&
    state.deployment.request.definitions.some((item) =>
      actionIds.includes(item.definition.id),
    )
      ? state.deployment.error
      : undefined;
  const blocked =
    disabled ||
    !active ||
    busy ||
    !!pending ||
    state?.deployment.status === "pending";
  const enabled = new Set(
    live.filter((item) => item.enabled).map((item) => item.definition.id),
  );
  return (
    <section aria-label="App actions" {...stylex.props(layout.section)}>
      <h3 {...stylex.props(layout.sectionTitle)}>Actions</h3>
      {!state && !error && <Text as="output">Loading actions…</Text>}
      {state && (
        <>
          <Text size="small" tone="muted">
            {enabled.size} of {actionIds.length} enabled. Preview uses the saved
            draft with an empty sample. Open the action to test with your own
            sample. Make a copy before editing to keep app updates available.
          </Text>
          {drafts.map((draft) => {
            const current = live.find(
              (item) => item.definition.id === draft.definition.id,
            );
            return (
              <div
                key={draft.definition.id}
                {...stylex.props(layout.row, styles.wrap)}
              >
                <div {...stylex.props(layout.name)}>
                  <Text>{draft.definition.name}</Text>{" "}
                  <Text size="small" tone="muted">
                    {!current
                      ? "Draft"
                      : current.enabled
                        ? "Enabled"
                        : "Disabled"}
                    {current &&
                    draft.revision !==
                      state.reviewed.find(
                        (item) => item.definition.id === draft.definition.id,
                      )?.revision
                      ? " · New draft"
                      : ""}
                  </Text>
                </div>
                <ActionGroup>
                  <Button
                    size="small"
                    disabled={blocked || dirty || !!preview}
                    onClick={() =>
                      void run(async () => {
                        const result = await client.request(
                          "/api/automation-drafts/preview",
                          {
                            id: draft.definition.id,
                            expectedRevision: draft.revision,
                            requestId: crypto.randomUUID(),
                            fields: {},
                          },
                        );
                        if (result.runId)
                          setPreview({
                            id: result.runId,
                            name: draft.definition.name,
                          });
                        else setNotice("No preview run was created.");
                      })
                    }
                  >
                    Preview
                  </Button>
                  {onAutomations && (
                    <Button
                      size="small"
                      onClick={() => onAutomations(draft.definition.id)}
                    >
                      Open action
                    </Button>
                  )}
                </ActionGroup>
              </div>
            );
          })}
          {drafts.length !== actionIds.length && (
            <OperationError message="An action is missing. Repair the installation before deploying." />
          )}
          {failure && !error && (
            <OperationError
              message="The last deployment included this app and failed. Review deployment to retry or deactivate actions before removal."
              detail={failure}
            />
          )}
          <ActionGroup>
            <Button
              size="small"
              disabled={blocked || !ready || drafts.length !== actionIds.length}
              onClick={() => {
                setError("");
                try {
                  const resolved = configuration
                    ? drafts.map((item) => ({
                        ...item,
                        definition: resolveCommunityBindings(
                          item.definition,
                          configuration.fields,
                          configuration.values,
                        ),
                      }))
                    : drafts;
                  setReview({
                    drafts: resolved,
                    enabled,
                    settingsRevision: configuration?.revision,
                    bindings: initialBindings(resolved, state.reviewed),
                  });
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Review connection choices in Settings.",
                  );
                }
              }}
            >
              Review deployment
            </Button>
            <Button
              size="small"
              disabled={blocked || dirty || drafts.length !== actionIds.length}
              onClick={() => {
                setError("");
                setCopy(drafts);
              }}
            >
              Make my own copy
            </Button>
            {copiedId && onAutomations && (
              <Button size="small" onClick={() => onAutomations(copiedId)}>
                Open copy
              </Button>
            )}
            {(live.length > 0 || failure) && (
              <Button
                size="small"
                disabled={blocked}
                onClick={() => {
                  if (!companion) return void run(() => deploy());
                  setError("");
                  setDeactivating(revision);
                }}
              >
                Deactivate actions
              </Button>
            )}
          </ActionGroup>
        </>
      )}
      {(pending || state?.deployment.status === "pending") && (
        <Text as="output">
          {pending && !pending.activate ? "Deactivation" : "Deployment"} pending
          · Waiting for Live
        </Text>
      )}
      {notice && (
        <Text as="output" size="small">
          {notice}
        </Text>
      )}
      {copy && active && (
        <ConfirmDialog
          title={"Copy " + installation.name + " actions?"}
          description={
            (copy.length === 1
              ? "Save a copy of this action draft"
              : "Save copies of all " + copy.length + " action drafts") +
            " in Automations and restore this app’s drafts to their packaged versions. Copies use saved connection choices and can still depend on app settings, requests or resources. Live actions stay unchanged. Review triggers before deploying the copies."
          }
          confirmLabel="Copy and restore"
          variant="primary"
          busy={busy}
          disabled={blocked}
          error={error}
          onClose={() => setCopy(undefined)}
          onConfirm={() =>
            void run(async () => {
              const result = await client.request("/api/community-apps/copy", {
                requestId,
                expectedRevision: revision,
                drafts: copy.map((item) => ({
                  id: item.definition.id,
                  expectedRevision: item.revision,
                })),
              });
              setCopiedId(result.drafts[0]?.definition.id);
              setCopy(undefined);
              setNotice(
                "Copies saved in Automations. The original app drafts were restored.",
              );
            })
          }
        />
      )}
      {confirmDeactivation && (
        <ConfirmDialog
          title={"Deactivate " + installation.name + " actions?"}
          description={
            "Stop this app’s deployed actions and revoke any paired access." +
            (impact ? " " + impact : "")
          }
          confirmLabel="Deactivate and revoke"
          busy={busy}
          disabled={blocked}
          error={error}
          onClose={() => setDeactivating(undefined)}
          onConfirm={() =>
            void run(async () => {
              await deploy();
              setDeactivating(undefined);
            })
          }
        />
      )}
      {error && !review && !copy && !confirmDeactivation && (
        <OperationError
          message={error}
          retry={() => {
            setError("");
            setReload((value) => value + 1);
          }}
          disabled={busy || disabled}
        />
      )}
      {review && active && (
        <Dialog
          title={"Deploy " + installation.name + " actions"}
          busy={busy}
          onClose={() => setReview(undefined)}
          xstyle={layout.dialog}
        >
          <div {...stylex.props(layout.review, layout.section)}>
            <Text>
              Deploy this app’s saved drafts together. Selected actions can
              respond to live triggers immediately. Unchecked actions will be
              disabled.
            </Text>
            {check && (
              <CommandReview
                review={review}
                setReview={setReview}
                blocked={blocked}
                check={check}
              />
            )}
            {error && <OperationError message={error} />}
          </div>
          <DialogActions>
            <Button
              size="small"
              disabled={busy}
              onClick={() => setReview(undefined)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="small"
              disabled={blocked || !ready || check?.blocked}
              onClick={() => void run(() => deploy(review))}
            >
              Deploy · Enable {review.enabled.size}
            </Button>
          </DialogActions>
        </Dialog>
      )}
      <PluginOwnerControls
        client={client}
        installationId={installation.installationId}
        active={active}
        disabled={blocked || !ready}
        plugins={plugins}
        definitions={live}
      />
      <CommunityExtensions
        client={client}
        active={active}
        appId={installation.appId}
        disabled={blocked}
        enabled={enabled}
        ready={ready}
      />
    </section>
  );
}
const styles = stylex.create({ wrap: { flexWrap: "wrap" } });
