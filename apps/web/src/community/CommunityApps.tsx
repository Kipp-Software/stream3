import type { StudioLink } from "@stream3/contracts";
import { StatusRegion } from "../ui/StatusRegion";
import { CommunityAppReview, AppConsent } from "./CommunityAppReview";
import { CommunityUpgrades } from "./CommunityUpgrades";
import { useCompanionImpact } from "./use-companion-impact";
import { RetainedData } from "./RetainedData";
import { PointsRecovery } from "./PointsRecovery";
import {
  InstalledApp,
  type AppTab,
  type AppDestinations,
} from "./InstalledApp";
import type { SettingsDraft } from "./CommunitySettings";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Package,
  Upload,
  MoreHorizontal,
  CircleAlert,
  RefreshCw,
} from "lucide-react";
import { ApiError, type Stream3Client } from "@stream3/client";
import {
  communityMigrationReview,
  type ApiInput,
  type CompiledCommunityApp,
  type CommunityAppInstallation,
  type InstalledPlugin,
  communityPermissions,
} from "@stream3/contracts";
import { readCommunityAppFolder, readCommunityArchive } from "./files";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/Button";
import { ConfirmDialog, Dialog, DialogFooter } from "../ui/Dialog";
import { ActionGroup } from "../ui/ActionGroup";
import { OperationError } from "../ui/OperationError";
import { Listbox, ListboxRow } from "../ui/Listbox";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../ui/Menu";
import { integrationStyles as layout } from "../ui/integration.styles";
import { Input } from "../ui/Field";
import { Spinner } from "../ui/Spinner";
import { Text } from "../ui/Text";
import { space } from "../ui/tokens.stylex";

export { CommunityAppReview } from "./CommunityAppReview";

export function CommunityAppInstallStatus({
  installation,
  disabled,
  resume,
}: {
  installation: CommunityAppInstallation;
  disabled: boolean;
  resume: () => void;
}) {
  return (
    <div {...stylex.props(styles.stack)}>
      <Text>
        <span {...stylex.props(layout.status)}>
          {installation.status === "pending" ? (
            <CircleAlert size={15} />
          ) : (
            <Package size={15} />
          )}
          {installation.status === "complete"
            ? "Installed"
            : installation.status === "removed"
              ? "Removed"
              : installation.operation === "remove"
                ? "Removal incomplete"
                : installation.operation === "update"
                  ? "Update incomplete"
                  : "Installation incomplete"}
        </span>
      </Text>
      {installation.status === "pending" && (
        <Text size="small">
          {installation.actionIds.length} action{" "}
          {installation.actionIds.length === 1 ? "draft" : "drafts"}
          {installation.plugins.length > 0 && (
            <>
              {" "}
              ·{" "}
              {
                installation.plugins.filter(
                  (item) => item.status === "installed",
                ).length
              }
              /{installation.plugins.length} integrations installed
            </>
          )}
        </Text>
      )}
      {installation.error && <OperationError message={installation.error} />}
      {installation.status === "pending" && (
        <ActionGroup>
          <Button size="small" disabled={disabled} onClick={resume}>
            {installation.operation === "remove"
              ? "Resume removal…"
              : installation.upgradePlanId
                ? "Review upgrade plan"
                : installation.operation === "update"
                  ? "Resume update"
                  : "Resume installation"}
          </Button>
        </ActionGroup>
      )}
    </div>
  );
}

type Submission = ApiInput<"/api/community-apps/install">;
type RecoveryReview = {
  app: CompiledCommunityApp;
  installation: CommunityAppInstallation;
  plugins: readonly InstalledPlugin[];
  expectedPluginRevisions: Record<string, number>;
  outcome: "reviewed" | "unknown";
};
type InstallerState =
  | { kind: "choose" }
  | { kind: "choose-update"; target: CommunityAppInstallation }
  | { kind: "install"; app: CompiledCommunityApp }
  | {
      kind: "update";
      app: CompiledCommunityApp;
      target: CommunityAppInstallation;
    }
  | ({
      kind: "update-submission";
      target: CommunityAppInstallation;
    } & ApiInput<"/api/community-apps/update">)
  | ({ kind: "submission" } & Submission)
  | { kind: "recovery"; review: RecoveryReview };

export function CommunityApps({
  link,
  client,
  active,
  online,
  refreshing = false,
  plugins,
  installed,
  ...destinations
}: AppDestinations & {
  client: Stream3Client;
  link?: Extract<StudioLink, { page: "apps" }>;
  active: boolean;
  online: boolean;
  refreshing?: boolean;
  plugins: readonly InstalledPlugin[] | null;
  installed: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<InstallerState>({ kind: "choose" });
  const preview = "app" in state ? state : null;
  const recovery = state.kind === "recovery" ? state.review : null;
  const pendingSubmission =
    state.kind === "submission" ||
    state.kind === "update-submission" ||
    (state.kind === "recovery" && state.review.outcome === "unknown");
  const [approved, setApproved] = useState(false);
  const [previousPermissions, setPreviousPermissions] =
    useState<readonly string[]>();
  const [previousCompanion, setPreviousCompanion] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, SettingsDraft | null>>(
    {},
  );
  const [webhookEdits, setWebhookEdits] = useState<
    Record<string, { revision: number; sources: ReadonlySet<string> }>
  >({});
  function editingWebhook(item: CommunityAppInstallation) {
    const edits = webhookEdits[item.installationId];
    return edits?.revision === item.revision && edits.sources.size > 0;
  }
  function hasEdits(item: CommunityAppInstallation) {
    return !!drafts[item.installationId] || editingWebhook(item);
  }
  function needsSave(item: CommunityAppInstallation) {
    if (!hasEdits(item)) return false;
    setError(
      "Save or discard unfinished settings and webhook tokens before updating or removing this app.",
    );
    setDetailTab("settings");
    return true;
  }
  const [archiveDigest, setArchiveDigest] = useState<string>();
  const [migration, setMigration] =
    useState<ReturnType<typeof communityMigrationReview>>();
  async function reviewPackage(app: CompiledCommunityApp, digest?: string) {
    const target =
      state.kind === "choose-update"
        ? state.target
        : installations?.find(
            (item) =>
              item.status !== "removed" &&
              item.appId === app.manifest.metadata.id,
          );
    setApproved(false);
    if (target) {
      if (target.appId !== app.manifest.metadata.id)
        throw new Error(
          "This file belongs to a different app. Choose an update for " +
            target.name +
            ".",
        );
      if (target.operation === "remove")
        throw new Error("Finish removing this app before installing it again.");
      if (hasEdits(target))
        throw new Error(
          "Save or discard unfinished settings and webhook tokens for " +
            target.name +
            " before updating.",
        );
      const previous = await client.request("/api/community-apps/summary", {
        requestId: target.requestId,
      });
      if (previous.installation.revision !== target.revision)
        throw new Error(
          "This installation changed. Refresh apps and review the update again.",
        );
      setArchiveDigest(digest);
      setPreviousPermissions(previous.permissions);
      setPreviousCompanion(
        previous.companion ? previous.installation.installationId : undefined,
      );
      setMigration(
        communityMigrationReview(previous.settingsVersion ?? 1, app),
      );
      setState({ kind: "update", app, target });
    } else {
      setArchiveDigest(digest);
      setPreviousPermissions(undefined);
      setPreviousCompanion(undefined);
      setMigration(undefined);
      setState({ kind: "install", app });
    }
  }
  const [installations, setInstallations] = useState<
    readonly CommunityAppInstallation[] | null
  >(null);
  // A local install can complete before the first list request. A replacement
  // client must load its own list before offering removal of retained rows.
  const [listClient, setListClient] = useState(client);
  const listCurrent = listClient === client;
  const [selection, setSelectedId] = useState<string | null>(null);
  const [openedIds, setOpenedIds] = useState<ReadonlySet<string>>(new Set());
  const [detailTab, setDetailTab] = useState<AppTab>("overview");
  const followed = useRef<typeof link>(undefined);
  const [search, setSearch] = useState("");
  const [upgradesOpen, setUpgradesOpen] = useState(false);
  const [listError, setListError] = useState("");
  const [reload, setReload] = useState(0);
  const [removalReview, setRemovalReview] =
    useState<CommunityAppInstallation | null>(null);
  const manageTrigger = useRef<HTMLButtonElement>(null);
  const installTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const focusAfterRemoval = useRef(false);
  function select(requestId: string) {
    setSelectedId(requestId);
    setDetailTab("overview");
    setOpenedIds((previous) => new Set([...previous, requestId]));
  }
  const selectable = installations?.filter((item) => item.status !== "removed");
  const selectedApp = selectable?.find((item) => item.requestId === selection);
  const selectedId = selectedApp?.requestId ?? null;
  const confirmRemoval =
    removalReview &&
    active &&
    online &&
    listCurrent &&
    selectedApp?.requestId === removalReview.requestId &&
    selectedApp.installationId === removalReview.installationId &&
    selectedApp.appId === removalReview.appId &&
    selectedApp.revision === removalReview.revision
      ? removalReview
      : null;
  if (removalReview && !confirmRemoval) setRemovalReview(null);
  const removalImpact = useCompanionImpact(client, [
    confirmRemoval?.installationId,
  ]);
  const updateImpact = useCompanionImpact(
    client,
    preview?.kind === "update" ? [previousCompanion] : [],
  );
  const cancelPending =
    confirmRemoval?.status === "pending" &&
    confirmRemoval.operation === "install";
  const missingApp =
    link?.appId &&
    link.appId === search &&
    !selectable?.some((item) => item.appId === search)
      ? search
      : undefined;
  const visible = selectable?.filter(
    (item) =>
      item.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()) ||
      item.appId.includes(search.toLowerCase()),
  );
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const working = useRef(false);
  const disabled = !!busy || !online;
  // Removal and refresh can replace the focused controls in the same commit.
  // Cancel still returns to the original trigger via the dialog.
  useLayoutEffect(() => {
    if (!focusAfterRemoval.current || busy || confirmRemoval) return;
    focusAfterRemoval.current = false;
    if (!active) return;
    const target = manageTrigger.current ?? installTrigger.current;
    (listCurrent && target && !target.disabled
      ? target
      : searchInput.current
    )?.focus();
  }, [active, busy, confirmRemoval, selectedId, listCurrent]);
  const refresh = () => {
    installed();
    setReload((value) => value + 1);
  };
  const [previousRequestInputs, setPreviousRequestInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousRequestInputs === null ||
    !Object.is(previousRequestInputs[0], client) ||
    !Object.is(previousRequestInputs[1], active) ||
    !Object.is(previousRequestInputs[2], online) ||
    !Object.is(previousRequestInputs[3], reload)
  ) {
    setPreviousRequestInputs([client, active, online, reload]);
    if (!(!active || !online)) {
      setListError("");
    }
  }
  useEffect(() => {
    if (!active || !online) return;
    const controller = new AbortController();

    const current = ++generation.current;
    void client
      .request("/api/community-apps/list", {}, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted && current === generation.current) {
          setListClient(client);
          setInstallations(result.installations);
          if (link && link.appId && followed.current !== link) {
            followed.current = link;
            const installed = result.installations.find(
              (item) => item.appId === link.appId && item.status !== "removed",
            );
            setError("");
            setNotice("");
            if (installed) {
              setSearch("");
              select(installed.requestId);
            } else {
              setSearch(link.appId);
              setSelectedId(null);
            }
          }
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted && current === generation.current)
          setListError(
            cause instanceof Error
              ? cause.message
              : "Could not load community apps.",
          );
      });
    return () => controller.abort();
  }, [client, active, online, reload, link]);
  async function run(label: string, operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (cause) {
      if (
        (preview || recovery) &&
        !pendingSubmission &&
        cause instanceof ApiError &&
        cause.code !== "incompatible" &&
        [400, 403, 404, 409, 422].includes(cause.status)
      ) {
        // A rejected first submission has no uncertain acknowledgement to recover.
        setState(state);
        setApproved(false);
      }
      setError(
        cause instanceof Error
          ? cause.message
          : "The operation failed. Your package is retained.",
      );
    } finally {
      working.current = false;
      setBusy("");
    }
  }
  function accept(result: CommunityAppInstallation) {
    ++generation.current;
    setState((current) =>
      (current.kind === "submission" &&
        current.requestId === result.requestId) ||
      (current.kind === "recovery" &&
        current.review.installation.requestId === result.requestId) ||
      ((current.kind === "update" || current.kind === "update-submission") &&
        current.target.requestId === result.requestId)
        ? { kind: "choose" }
        : current,
    );
    if (result.status === "removed") {
      setDrafts((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(
            ([id]) => id !== result.installationId,
          ),
        ),
      );
      setWebhookEdits((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(
            ([id]) => id !== result.installationId,
          ),
        ),
      );
      const index =
        visible?.findIndex((item) => item.requestId === result.requestId) ?? -1;
      let next = visible?.[index + 1] ?? visible?.[index - 1];
      if (!next) {
        setSearch("");
        const original =
          selectable?.findIndex(
            (item) => item.requestId === result.requestId,
          ) ?? -1;
        next = selectable?.[original + 1] ?? selectable?.[original - 1];
      }
      focusAfterRemoval.current = true;
      setOpenedIds((previous) => {
        const remaining = new Set(previous);
        remaining.delete(result.requestId);
        return remaining;
      });
      if (next) select(next.requestId);
      else setSelectedId(null);
    } else {
      setSearch("");
      select(result.requestId);
    }
    setInstallations((current) => {
      const remaining = (current ?? []).filter(
        (item) => item.requestId !== result.requestId,
      );
      return result.status === "removed" ? remaining : [result, ...remaining];
    });
    installed();
    setNotice(
      result.status === "complete"
        ? `${result.name} ${result.operation === "update" ? "updated" : "installed"}.`
        : result.status === "removed"
          ? `${result.name} removed.`
          : result.operation === "remove"
            ? "Removal is incomplete. Resolve the error before resuming."
            : result.operation === "update"
              ? "Update is incomplete. Resume or choose a corrected package."
              : "Installation is incomplete. Resume or cancel from Manage app.",
    );
  }
  async function reviewInstallation(requestId: string) {
    const [review, current] = await Promise.all([
      client.request("/api/community-apps/review", { requestId }),
      client.request("/api/plugins/list", {}),
    ]);
    if (review.installation.status === "complete") {
      accept(review.installation);
      return;
    }
    setApproved(false);
    setState({
      kind: "recovery",
      review: {
        ...review,
        plugins: current.plugins,
        expectedPluginRevisions: Object.fromEntries(
          review.installation.plugins
            .filter((item) => item.status === "pending")
            .map((item) => [
              item.id,
              current.plugins.find((plugin) => plugin.manifest.id === item.id)
                ?.revision ?? 0,
            ]),
        ),
        outcome: "reviewed",
      },
    });
  }
  const installMenu = (
    <Menu>
      <MenuTrigger
        ref={installTrigger}
        render={
          <Button
            size="small"
            variant="primary"
            disabled={disabled || pendingSubmission}
          />
        }
      >
        <Upload size={14} /> Install app
      </MenuTrigger>
      <MenuPopup label="Install app">
        <MenuItem
          onClick={() => {
            setState({ kind: "choose" });
            fileInput.current?.click();
          }}
        >
          Choose ZIP
        </MenuItem>
        <MenuItem
          onClick={() => {
            setState({ kind: "choose" });
            folderInput.current?.click();
          }}
        >
          Choose folder
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
  return (
    <section aria-label="Community apps" {...stylex.props(layout.root)}>
      <header {...stylex.props(layout.header)}>
        <h1 {...stylex.props(layout.title)}>Apps</h1>
        <ActionGroup>
          {active && <RetainedData client={client} disabled={disabled} />}
          {active && <PointsRecovery client={client} disabled={disabled} />}
          <Button
            size="small"
            variant="quiet"
            aria-label="Refresh apps"
            title="Refresh apps"
            disabled={disabled}
            onClick={refresh}
          >
            <RefreshCw size={14} />
          </Button>
          {(selectable?.length !== 0 || selectedId) && installMenu}
          {!!selectable?.length && (
            <Button
              size="small"
              variant="quiet"
              onClick={() => setUpgradesOpen(true)}
            >
              Update apps
            </Button>
          )}
        </ActionGroup>
      </header>
      <Input
        ref={fileInput}
        type="file"
        accept=".zip,application/zip"
        aria-label="Community app archive"
        hidden
        disabled={disabled || pendingSubmission}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          void run("Reading app archive", async () => {
            const { app, digest } = await readCommunityArchive(file);
            await reviewPackage(app, digest);
          });
        }}
      />
      <Input
        ref={(element) => {
          folderInput.current = element;
          element?.setAttribute("webkitdirectory", "");
        }}
        type="file"
        multiple
        aria-label="Community app folder"
        hidden
        disabled={disabled || pendingSubmission}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (!files.length) return;
          void run("Reading app folder", async () => {
            await reviewPackage(await readCommunityAppFolder(files));
          });
        }}
      />

      {!online && (
        <OperationError message="Connection lost. Reconnect to manage apps." />
      )}
      <div {...stylex.props(layout.body)}>
        <aside aria-label="Installed apps" {...stylex.props(layout.library)}>
          <div {...stylex.props(layout.search)}>
            <Input
              ref={searchInput}
              aria-label="Search apps"
              placeholder="Search apps…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div {...stylex.props(layout.list)}>
            {listError ? (
              <OperationError
                message="Couldn't load apps."
                detail={listError}
                disabled={disabled}
                retry={refresh}
              />
            ) : installations === null ? (
              <output {...stylex.props(layout.empty)}>Loading apps…</output>
            ) : !visible?.length ? (
              <p {...stylex.props(layout.empty)}>
                {search ? "No matching apps." : "No apps installed."}
              </p>
            ) : (
              <Listbox
                label="Installed apps"
                value={selectedId}
                onValueChange={(id) => {
                  setNotice("");
                  setError("");
                  select(id);
                }}
              >
                {visible.map((installation) => (
                  <ListboxRow
                    key={installation.requestId}
                    title={installation.name}
                    value={installation.requestId}
                    leading={<Package size={16} />}
                    trailing={
                      installation.status === "pending" ? (
                        <CircleAlert size={14} aria-label="Needs attention" />
                      ) : undefined
                    }
                  />
                ))}
              </Listbox>
            )}
          </div>
        </aside>
        <div {...stylex.props(layout.detail)}>
          {!selectedId && selectable && !listError && (
            <EmptyState
              fill
              icon={<Package size={26} />}
              title={
                missingApp
                  ? "App not installed"
                  : !selectable.length
                    ? "Install your first app"
                    : visible?.length
                      ? "Select an app"
                      : "No matching apps"
              }
              action={
                !selectable.length
                  ? installMenu
                  : missingApp && (
                      <Button size="small" onClick={() => setSearch("")}>
                        Show installed apps
                      </Button>
                    )
              }
            >
              {missingApp ? (
                <output>{missingApp} is not installed.</output>
              ) : !selectable.length ? (
                "Choose a ZIP file or folder to review its contents and permissions."
              ) : visible?.length ? (
                "Open an app to manage its settings."
              ) : (
                "Try a different name."
              )}
            </EmptyState>
          )}
          {selectable
            ?.filter((item) => openedIds.has(item.requestId))
            .map((installation) => {
              const appPlugins = (plugins ?? []).filter((plugin) =>
                installation.plugins.some(
                  (item) =>
                    item.id === plugin.manifest.id &&
                    item.status === "installed" &&
                    item.revision === plugin.revision,
                ),
              );
              const selected = selectedId === installation.requestId;
              return (
                <div key={installation.installationId} hidden={!selected}>
                  <div {...stylex.props(layout.content)}>
                    <header {...stylex.props(layout.row, layout.detailHeader)}>
                      <div {...stylex.props(layout.name)}>
                        <h2 {...stylex.props(layout.title)}>
                          {installation.name}
                        </h2>
                        <span {...stylex.props(layout.meta)}>
                          Version {installation.version}
                        </span>
                      </div>
                      <Menu>
                        <MenuTrigger
                          ref={selected ? manageTrigger : undefined}
                          render={
                            <Button
                              size="icon"
                              variant="quiet"
                              aria-label={`Manage ${installation.name}`}
                              title="Manage app"
                            />
                          }
                        >
                          <MoreHorizontal size={16} />
                        </MenuTrigger>
                        <MenuPopup label="Manage app">
                          <MenuItem
                            disabled={
                              disabled ||
                              pendingSubmission ||
                              installation.operation === "remove" ||
                              !listCurrent
                            }
                            onClick={() => {
                              if (needsSave(installation)) return;
                              setState({
                                kind: "choose-update",
                                target: installation,
                              });
                              fileInput.current?.click();
                            }}
                          >
                            Update from ZIP
                          </MenuItem>
                          <MenuItem
                            danger
                            disabled={
                              disabled ||
                              !listCurrent ||
                              (installation.status === "pending" &&
                                installation.operation === "update")
                            }
                            onClick={() => {
                              if (needsSave(installation)) return;
                              setError("");
                              focusAfterRemoval.current = true;
                              setRemovalReview(installation);
                            }}
                          >
                            {installation.operation === "remove"
                              ? "Resume removal…"
                              : installation.status === "pending"
                                ? "Cancel installation…"
                                : "Remove app…"}
                          </MenuItem>
                        </MenuPopup>
                      </Menu>
                    </header>
                    <CommunityAppInstallStatus
                      installation={installation}
                      disabled={disabled || pendingSubmission}
                      resume={() => {
                        if (installation.operation === "remove") {
                          setError("");
                          focusAfterRemoval.current = true;
                          setRemovalReview(installation);
                        } else if (installation.upgradePlanId)
                          setUpgradesOpen(true);
                        else
                          void run("Reviewing installation", () =>
                            reviewInstallation(installation.requestId),
                          );
                      }}
                    />
                    {installation.status === "complete" && (
                      <>
                        {!refreshing &&
                          plugins &&
                          appPlugins.length !== installation.plugins.length && (
                            <OperationError
                              message="The installed components changed. Refresh to review this app."
                              retry={refresh}
                              disabled={disabled}
                            />
                          )}
                        <InstalledApp
                          {...destinations}
                          reviewRelease={reviewPackage}
                          key={installation.revision}
                          active={active && online && selected && listCurrent}
                          disabled={disabled || !listCurrent || refreshing}
                          client={client}
                          installation={installation}
                          plugins={appPlugins}
                          tab={detailTab}
                          selectTab={(tab) => {
                            setNotice("");
                            setDetailTab(tab);
                          }}
                          draft={drafts[installation.installationId] ?? null}
                          webhookDirty={editingWebhook(installation)}
                          onWebhookEdit={(id, dirty) => {
                            const { installationId, revision } = installation;
                            setWebhookEdits((previous) => {
                              const current = previous[installationId];
                              const sources = new Set(
                                current?.revision === revision
                                  ? current.sources
                                  : [],
                              );
                              if (dirty) sources.add(id);
                              else sources.delete(id);
                              return {
                                ...previous,
                                [installationId]: { revision, sources },
                              };
                            });
                            setError("");
                          }}
                          edit={(value) => {
                            setError("");
                            setDrafts((previous) => ({
                              ...previous,
                              [installation.installationId]: value,
                            }));
                          }}
                          refresh={refresh}
                          reload={reload}
                          run={(label, operation) =>
                            void run(label, async () =>
                              setNotice(await operation()),
                            )
                          }
                        />
                      </>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </div>
      <StatusRegion aria-live="polite" xstyle={styles.actions}>
        {busy && (
          <>
            <Spinner size={12} />
            <Text>{busy}…</Text>
          </>
        )}
        {notice && <Text>{notice}</Text>}
      </StatusRegion>
      {error && !preview && !recovery && <OperationError message={error} />}
      {preview && (
        <Dialog
          title={
            preview.kind === "update" || preview.kind === "update-submission"
              ? `Update ${preview.app.manifest.metadata.name}`
              : `Install ${preview.app.manifest.metadata.name}`
          }
          onClose={() => setState({ kind: "choose" })}
          busy={!!busy}
          xstyle={layout.dialog}
        >
          <div {...stylex.props(layout.review)}>
            {migration && (
              <Text tone={migration.blocked ? "warning" : "muted"} size="small">
                {migration.note}
              </Text>
            )}
            {(preview.kind === "update" ||
              preview.kind === "update-submission") && (
              <Text>
                {preview.target.version} →{" "}
                {preview.app.manifest.metadata.version}
              </Text>
            )}
            {updateImpact && (
              <Text size="small" tone="warning">
                {updateImpact}
              </Text>
            )}
            {plugins && (
              <CommunityAppReview
                app={preview.app}
                archiveDigest={archiveDigest}
                plugins={plugins}
                showName={false}
                previousPermissions={previousPermissions}
              />
            )}
          </div>
          {!pendingSubmission && (
            <AppConsent
              approved={approved}
              onChange={setApproved}
              disabled={disabled}
            />
          )}
          {error && <OperationError message={error} />}
          <DialogFooter xstyle={layout.footer}>
            <Button
              size="small"
              variant="quiet"
              disabled={disabled}
              onClick={() => setState({ kind: "choose" })}
            >
              {pendingSubmission ? "Close preview" : "Cancel"}
            </Button>
            <Button
              size="small"
              variant="primary"
              disabled={
                disabled || plugins === null || !approved || migration?.blocked
              }
              onClick={
                plugins === null
                  ? undefined
                  : () =>
                      void run("Installing app", async () => {
                        if (
                          preview.kind === "update" ||
                          preview.kind === "update-submission"
                        ) {
                          const {
                            kind: _kind,
                            target: _target,
                            ...input
                          } = preview.kind === "update-submission"
                            ? preview
                            : {
                                kind: "update-submission" as const,
                                target: preview.target,
                                requestId: preview.target.requestId,
                                expectedRevision: preview.target.revision,
                                app: preview.app,
                                approvedPermissions: communityPermissions(
                                  preview.app,
                                ),
                                expectedPluginRevisions: Object.fromEntries(
                                  preview.app.plugins.map((plugin) => [
                                    plugin.id,
                                    plugins.find(
                                      (item) => item.manifest.id === plugin.id,
                                    )?.revision ?? 0,
                                  ]),
                                ),
                              };
                          setState({
                            kind: "update-submission",
                            target: preview.target,
                            ...input,
                          });
                          accept(
                            await client.request(
                              "/api/community-apps/update",
                              input,
                            ),
                          );
                          return;
                        }
                        const { kind: _kind, ...input } =
                          preview.kind === "submission"
                            ? preview
                            : {
                                kind: "submission" as const,
                                requestId: crypto.randomUUID(),
                                app: preview.app,
                                approvedPermissions: communityPermissions(
                                  preview.app,
                                ),
                                expectedPluginRevisions: Object.fromEntries(
                                  preview.app.plugins.map((plugin) => [
                                    plugin.id,
                                    plugins.find(
                                      (item) => item.manifest.id === plugin.id,
                                    )?.revision ?? 0,
                                  ]),
                                ),
                              };
                        setState({ kind: "submission", ...input });
                        accept(
                          await client.request(
                            "/api/community-apps/install",
                            input,
                          ),
                        );
                      })
              }
            >
              {pendingSubmission
                ? "Check installation"
                : preview.kind === "update"
                  ? "Update app"
                  : "Install app"}
            </Button>
          </DialogFooter>
          {pendingSubmission && (
            <Text size="small" tone="muted">
              The request is retained. Check installation to recover its result
              without creating another copy. Closing this preview does not
              cancel an accepted installation.
            </Text>
          )}
        </Dialog>
      )}
      {recovery && (
        <Dialog
          title={`Resume ${recovery.installation.name}`}
          onClose={() => setState({ kind: "choose" })}
          busy={!!busy}
          xstyle={layout.dialog}
        >
          <div {...stylex.props(layout.review)}>
            <CommunityAppReview
              app={recovery.app}
              plugins={recovery.plugins}
              pendingPluginIds={
                new Set(Object.keys(recovery.expectedPluginRevisions))
              }
            />
          </div>
          {!pendingSubmission && (
            <AppConsent
              approved={approved}
              onChange={setApproved}
              disabled={disabled}
            />
          )}
          {error && <OperationError message={error} />}
          <DialogFooter xstyle={layout.footer}>
            <Button
              size="small"
              variant="primary"
              disabled={disabled || !approved}
              onClick={() =>
                void run("Resuming installation", async () => {
                  const requestId = recovery.installation.requestId;
                  setState({
                    kind: "recovery",
                    review: { ...recovery, outcome: "unknown" },
                  });
                  const result = await client.request(
                    "/api/community-apps/resume",
                    recovery.outcome === "reviewed"
                      ? {
                          requestId,
                          review: {
                            expectedRevision: recovery.installation.revision,
                            expectedPluginRevisions:
                              recovery.expectedPluginRevisions,
                          },
                        }
                      : { requestId },
                  );
                  accept(result);
                })
              }
            >
              {recovery.outcome === "unknown"
                ? "Check resumed installation"
                : "Resume reviewed installation"}
            </Button>
            <Button
              size="small"
              variant="quiet"
              disabled={disabled}
              onClick={() =>
                void run("Refreshing review", () =>
                  reviewInstallation(recovery.installation.requestId),
                )
              }
            >
              Refresh review
            </Button>
            <Button
              size="small"
              variant="quiet"
              disabled={disabled}
              onClick={() => setState({ kind: "choose" })}
            >
              Close review
            </Button>
          </DialogFooter>
          {recovery.outcome === "unknown" && (
            <Text size="small" tone="muted">
              Check the existing request to recover progress. Refresh review
              before accepting changes to the installed components.
            </Text>
          )}
        </Dialog>
      )}

      {upgradesOpen && (
        <Dialog
          title="Update apps"
          onClose={() => setUpgradesOpen(false)}
          xstyle={layout.dialog}
        >
          <div {...stylex.props(layout.review)}>
            <CommunityUpgrades
              dirty={
                new Set(
                  selectable?.filter(hasEdits).map((item) => item.requestId),
                )
              }
              client={client}
              active={active && upgradesOpen}
              disabled={disabled || pendingSubmission}
              changed={(plan) => {
                setInstallations((current) => [
                  ...plan.installations,
                  ...(current ?? []).filter(
                    (item) =>
                      !plan.installations.some(
                        (next) => next.requestId === item.requestId,
                      ),
                  ),
                ]);
                installed();
              }}
            />
          </div>
        </Dialog>
      )}
      {confirmRemoval && (
        <ConfirmDialog
          title={
            cancelPending
              ? "Cancel installation of " + confirmRemoval.name + "?"
              : `Remove ${confirmRemoval.name}?`
          }
          description={
            (cancelPending
              ? "Delete unfinished setup and drafts imported by this installation."
              : "Stop background tasks and undeploy actions with Deactivate actions. Remove app components from draft and published overlays first. Removal deletes owned drafts and settings, disables app webhooks and clears credentials. It stops managed helpers and deletes their local files. Review changes to other programs separately. Stored collections remain.") +
            (removalImpact ? " " + removalImpact : "")
          }
          confirmLabel={cancelPending ? "Cancel installation" : "Remove app"}
          finalFocus={() =>
            focusAfterRemoval.current ? false : manageTrigger.current
          }
          busy={!!busy}
          disabled={!online}
          error={error}
          onClose={() => {
            focusAfterRemoval.current = false;
            setRemovalReview(null);
          }}
          onConfirm={() =>
            void run("Removing app", async () => {
              accept(
                await client.request(
                  cancelPending
                    ? "/api/community-apps/cancel"
                    : "/api/community-apps/remove",
                  {
                    requestId: confirmRemoval.requestId,
                    expectedRevision: confirmRemoval.revision,
                  },
                ),
              );
              setRemovalReview(null);
            })
          }
        />
      )}
    </section>
  );
}

const styles = stylex.create({
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    minWidth: 0,
  },
  actions: {
    display: "flex",
    paddingInline: space.lg,
    paddingBlock: { default: 0, ":not(:empty)": space.sm },
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
  },
});
