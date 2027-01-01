import { SettingsProfiles } from "./SettingsProfiles";
import { ImageSetup, resetUploadDraft } from "./ImageSetup";
import { HueSetup, hueApproval, pendingHue, type HueDraft } from "./HueSetup";
import { useRef, useState } from "react";
import { ActionTarget } from "./ActionTarget";
import { StreamDeckKey } from "./StreamDeckKey";
import { VisualSetting } from "./VisualSetting";
import { SettingsPreview } from "./SettingsPreview";
import type { Stream3Client } from "@stream3/client";
import {
  communityFieldVisible,
  productionAccessId,
  usesProductionCapture,
  communitySettingDefaults,
  validateCommunitySettings,
  type CommunityConfiguration,
  type ApiInput,
  type CommunitySetting,
  type CommunitySettingValues,
  type InstalledPlugin,
  type PluginJson,
  type AccountConnection,
} from "@stream3/contracts";
import { Field, PasswordInput } from "../ui/Field";
import { Button } from "../ui/Button";
import { Select } from "../ui/Select";
import { SaveStatus } from "../ui/SaveStatus";
import { Text } from "../ui/Text";
import { OperationError } from "../ui/OperationError";
import { ActionGroup } from "../ui/ActionGroup";
import { integrationStyles as layout } from "../ui/integration.styles";
import * as stylex from "@stylexjs/stylex";
import { colors, space } from "../ui/tokens.stylex";
import {
  RequestSetup,
  pendingOrigin,
  mismatchedCredential,
} from "./RequestSetup";
import {
  DirectorySetup,
  folderChanges,
  type FolderDraft,
} from "./DirectorySetup";

import { ScalarInput, communitySettingError } from "./AppFormFields";
import { ReviewPageEdits, settingLayout, SettingsPages } from "./SettingsPages";
export { communitySettingError } from "./AppFormFields";

export type AppConnectionTarget = {
  id: "obs" | "discord" | "twitch" | "youtube" | "kick";
};
export type SettingsDraft = {
  revision: number;
  values: CommunitySettingValues;
  secrets: Record<string, string | null>;
  secretOrigins?: Record<string, { key: string; origin: string }>;
  approvedOrigins?: Record<string, string>;
  hue?: HueDraft;
  directories?: FolderDraft;
  uploads?: ApiInput<"/api/community-settings/save">["uploads"];
};

export function CommunitySettings({
  plugins = [],
  samples,
  configuration,
  client,
  disabled,
  accounts,
  onConnect,
  saved,
  draft,
  edit,
  refresh,
}: {
  configuration: CommunityConfiguration;
  plugins?: readonly InstalledPlugin[];
  samples?: Readonly<Record<string, PluginJson>>;
  client: Stream3Client;
  disabled: boolean;
  accounts: readonly AccountConnection[];
  onConnect?: (target: AppConnectionTarget) => void;
  saved: (next: CommunityConfiguration) => void;
  draft: SettingsDraft | null;
  edit: (next: SettingsDraft | null) => void;
  refresh: () => void;
}) {
  const [page, selectPage] = useState("");
  const [cleared, setCleared] = useState<string>();
  const form = useRef<HTMLElement>(null);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<
    Record<string, string | undefined>
  >({});
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  if (
    !configuration.fields.length &&
    !configuration.directories?.length &&
    !configuration.media?.length &&
    !configuration.requestSetup?.length &&
    !draft
  )
    return <Text>No settings for this app.</Text>;
  const values = draft?.values ?? configuration.values;
  const origin = client.session.url.trim().replace(/\/+$/, "");
  const assets = plugins.flatMap((p) =>
    p.manifest.components.flatMap((c) => (c.html ? (c.assets ?? []) : [])),
  );
  const secrets = draft?.secrets ?? {};
  const stale = !!draft && draft.revision !== configuration.revision;
  const locked = busy || disabled || stale;
  function scenes(id: unknown) {
    return (
      configuration.connections?.find(
        (item) => item.provider === "obs" && item.id === id,
      )?.scenes ?? []
    );
  }
  function change(
    field: CommunitySetting,
    value: string | number | boolean | null,
  ) {
    // Keep defaults effective in the draft and preview while a focused
    // number or color input is temporarily empty for replacement.
    setCleared(
      value === null && (field.type === "number" || field.type === "color")
        ? field.key
        : undefined,
    );
    const next = { ...values };
    const credentials = { ...secrets };
    const secretOrigins = { ...draft?.secretOrigins };
    const approvedOrigins = { ...draft?.approvedOrigins };
    delete approvedOrigins[field.key];
    if (field.type === "secret") {
      const origin = configuration.requestSetup?.find(
        (rule) => rule.secretKey === field.key,
      )?.originSetting;
      if (value === "" || value === null) delete secretOrigins[field.key];
      else if (origin && !secretOrigins[field.key])
        secretOrigins[field.key] = {
          key: origin,
          origin: String(values[origin] ?? ""),
        };
      if (value === "") delete credentials[field.key];
      else credentials[field.key] = value === null ? null : String(value);
    } else if (
      value === null ||
      (value === "" && field.type !== "text" && field.type !== "number")
    ) {
      const fallback = communitySettingDefaults([field])[field.key];
      if (fallback === undefined) delete next[field.key];
      else next[field.key] = fallback;
    } else next[field.key] = value;
    if (field.type === "connection" && field.provider === "obs") {
      const available = scenes(value);
      for (const other of configuration.fields)
        if (
          other.type === "scene" &&
          other.connection === field.key &&
          !available.includes(String(next[other.key]))
        )
          delete next[other.key];
    }
    setError("");
    setFieldErrors((previous) => ({ ...previous, [field.key]: undefined }));
    const uploads = resetUploadDraft(configuration, draft, (m) =>
      [m.binding, m.sourceName, m.discord].includes(field.key),
    );
    const dirty =
      draft?.hue !== undefined ||
      Object.keys(uploads).length > 0 ||
      Object.keys(draft?.directories ?? {}).length > 0 ||
      Object.keys(credentials).length > 0 ||
      configuration.fields.some(
        (item) => next[item.key] !== configuration.values[item.key],
      );
    edit(
      dirty
        ? {
            revision: configuration.revision,
            values: next,
            secrets: credentials,
            ...(draft?.hue !== undefined ? { hue: draft.hue } : {}),
            ...(Object.keys(uploads).length ? { uploads } : {}),
            ...(Object.keys(secretOrigins).length ? { secretOrigins } : {}),
            ...(draft?.directories ? { directories: draft.directories } : {}),
            ...(Object.keys(approvedOrigins).length ? { approvedOrigins } : {}),
          }
        : null,
    );
  }
  async function save() {
    if (
      working.current ||
      locked ||
      !draft ||
      pendingOrigin(configuration, draft) ||
      pendingHue(configuration, draft) ||
      !folderChanges(draft.directories)
    )
      return;
    // A hidden incomplete draft must neither block the visible form nor
    // overwrite an existing option when the owner switches modes.
    const submitted = { ...values };
    for (const field of configuration.fields) {
      if (communityFieldVisible(field, values)) continue;
      const saved = configuration.values[field.key];
      if (saved === undefined) delete submitted[field.key];
      else submitted[field.key] = saved;
    }
    const revocations = [
      ...Object.values(secrets),
      ...Object.values(draft.directories ?? {}),
      ...Object.values(draft.uploads ?? {}),
      ...(draft.hue === undefined ? [] : [draft.hue]),
    ];
    const clearingSecrets =
      revocations.length > 0 &&
      revocations.every((value) => value === null) &&
      JSON.stringify(configuration.values) === JSON.stringify(values);
    const errors = clearingSecrets
      ? {}
      : Object.fromEntries(
          configuration.fields.map((field) => [
            field.key,
            field.type === "secret" &&
            field.required &&
            !(
              configuration.hue?.credential === field.key &&
              hueApproval(draft.hue)
            ) &&
            !secrets[field.key] &&
            !configuration.secrets.includes(field.key)
              ? field.label + " is required."
              : communitySettingError(field, values),
          ]),
        );
    setFieldErrors(errors);
    const invalid = configuration.fields.find((field) => errors[field.key]);
    if (invalid) {
      const target = settingLayout(invalid);
      if (target) selectPage(target.page);
      requestAnimationFrame(() => {
        const control = form.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]:not(:disabled)',
        );
        control?.focus();
        control?.scrollIntoView({ block: "center" });
      });
      return;
    }
    working.current = true;
    setBusy(true);
    setError("");
    try {
      if (!clearingSecrets)
        validateCommunitySettings(configuration.fields, submitted);
      const result = await client.request("/api/community-settings/save", {
        appId: configuration.appId,
        expectedRevision: draft.revision,
        ...(draft.hue !== undefined ? { hue: hueApproval(draft.hue) } : {}),
        ...(draft.uploads ? { uploads: draft.uploads } : {}),
        ...(draft.directories
          ? { directories: folderChanges(draft.directories) }
          : {}),
        ...(draft.approvedOrigins
          ? { approvedOrigins: draft.approvedOrigins }
          : {}),
        values: submitted,
        secrets,
      });
      setCleared(undefined);
      saved(result);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save settings. Your edits are still here.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      ref={form}
      onBlurCapture={() => setCleared(undefined)}
      aria-label="Settings"
      {...stylex.props(layout.section)}
    >
      <h3 {...stylex.props(layout.sectionTitle)}>Settings</h3>
      <Text size="small" tone="muted">
        * Required. Only secret fields use the host credential vault. The app
        can read your other settings.
      </Text>
      {configuration.fields.some(settingLayout) && (
        <SettingsProfiles
          key={configuration.appId + ":" + configuration.revision}
          configuration={configuration}
          disabled={locked || !!draft}
          load={(values) => {
            setError("");
            setFieldErrors({});
            edit({ revision: configuration.revision, values, secrets: {} });
          }}
        />
      )}
      <SettingsPages
        page={page}
        select={selectPage}
        errors={fieldErrors}
        fields={configuration.fields.filter(
          (field) =>
            field.key !== configuration.hue?.credential &&
            communityFieldVisible(field, values),
        )}
      >
        {(field) => (
          <Field
            key={field.key}
            size="reading"
            layout={settingLayout(field) ? "stacked" : "row"}
            xstyle={!settingLayout(field) && settingsStyles.field}
            error={
              field.type === "secret" && mismatchedCredential(draft, field.key)
                ? "This draft credential belongs to another address. Restore that address or clear the field and re-enter the credential."
                : fieldErrors[field.key]
            }
            description={
              "display" in field && field.display
                ? [
                    field.description,
                    "Shared with your published overlay after saving.",
                  ]
                    .filter(Boolean)
                    .join(" ")
                : field.description
            }
            label={
              field.label +
              (field.required || (field.type === "repeat" && field.minRows)
                ? " *"
                : "")
            }
          >
            {field.type === "text" ||
            field.type === "number" ||
            field.type === "boolean" ||
            field.type === "choice" ? (
              <ScalarInput
                field={field}
                disabled={locked}
                value={cleared === field.key ? undefined : values[field.key]}
                onChange={(value) => change(field, value)}
              />
            ) : field.type === "stream-deck-key" ? (
              <StreamDeckKey
                client={client}
                label={field.label}
                value={String(values[field.key] ?? "")}
                change={(next) => change(field, next || null)}
                disabled={locked}
              />
            ) : field.type === "repeat" ||
              field.type === "color" ||
              field.type === "asset" ? (
              <VisualSetting
                field={field}
                value={cleared === field.key ? undefined : values[field.key]}
                assets={assets}
                origin={origin}
                disabled={locked}
                change={(value) => change(field, value)}
              />
            ) : field.type === "action" ||
              field.type === "timer" ||
              field.type === "observe" ||
              field.type === "view" ? (
              <ActionTarget
                field={field}
                targets={configuration.targets}
                disabled={locked}
                value={String(values[field.key] ?? "")}
                change={(value) => change(field, value)}
              />
            ) : field.type === "source" ||
              field.type === "scene" ||
              field.type === "account" ||
              field.type === "connection" ? (
              <ActionGroup>
                <Select
                  aria-label={field.label}
                  disabled={
                    locked ||
                    (field.type === "scene" &&
                      !scenes(values[field.connection]).length)
                  }
                  value={String(values[field.key] ?? "")}
                  options={[
                    { value: "", label: "Choose…" },
                    ...(field.type === "scene"
                      ? scenes(values[field.connection]).map((value) => ({
                          value,
                          label: value,
                        }))
                      : field.type === "source"
                        ? field.sources.map((value) => ({
                            value,
                            label: value,
                          }))
                        : field.type === "connection"
                          ? (configuration.connections ?? [])
                              .filter(
                                (connection) =>
                                  connection.provider === field.provider &&
                                  (connection.provider !== "obs" ||
                                    connection.id === productionAccessId ||
                                    !usesProductionCapture(
                                      configuration.media,
                                      field.key,
                                    )),
                              )
                              .map((connection) => ({
                                value: connection.id,
                                label: connection.name,
                              }))
                          : accounts
                              .filter(
                                (account) =>
                                  account.provider === field.provider &&
                                  account.accountId &&
                                  account.status === "connected",
                              )
                              .map((account) => ({
                                value: account.accountId!,
                                label:
                                  account.displayName ?? account.accountId!,
                              }))),
                  ]}
                  onValueChange={(value) => change(field, value)}
                />
                {field.type === "scene" &&
                  !scenes(values[field.connection]).length && (
                    <Text tone="muted" size="small">
                      Choose a connected target with at least one scene.
                    </Text>
                  )}
                {((field.type === "connection" &&
                  field.provider !== "audio" &&
                  field.provider !== "obs") ||
                  field.type === "account") &&
                  onConnect && (
                    <Button
                      size="small"
                      disabled={locked}
                      onClick={() =>
                        field.provider !== "audio" &&
                        onConnect({ id: field.provider })
                      }
                    >
                      Connect {field.provider}
                    </Button>
                  )}
              </ActionGroup>
            ) : (
              <ActionGroup>
                <PasswordInput
                  xstyle={settingsStyles.secretInput}
                  aria-label={field.label}
                  secretLabel={field.label}
                  autoComplete="new-password"
                  disabled={locked}
                  placeholder={
                    secrets[field.key] === null
                      ? "Clears on save"
                      : configuration.secrets.includes(field.key)
                        ? "Stored · leave unchanged"
                        : "Not configured"
                  }
                  value={secrets[field.key] ?? ""}
                  onChange={(event) => change(field, event.target.value)}
                />
                {configuration.secrets.includes(field.key) && (
                  <Button
                    size="small"
                    disabled={locked}
                    onClick={() =>
                      change(field, secrets[field.key] === null ? "" : null)
                    }
                  >
                    {secrets[field.key] === null
                      ? "Keep secret"
                      : "Clear secret"}
                  </Button>
                )}
              </ActionGroup>
            )}
          </Field>
        )}
      </SettingsPages>
      <HueSetup
        key={"hue:" + configuration.appId + ":" + configuration.revision}
        client={client}
        configuration={configuration}
        draft={draft}
        edit={edit}
        disabled={locked}
      />
      <RequestSetup
        configuration={configuration}
        client={client}
        disabled={locked}
        draft={draft}
        approve={(approvedOrigins) => {
          if (draft) edit({ ...draft, approvedOrigins });
        }}
        select={(choice) => {
          setFieldErrors({});
          setError("");
          edit({
            ...draft,
            revision: configuration.revision,
            values: { ...values, ...choice },
            secrets,
          });
        }}
      />
      <DirectorySetup
        configuration={configuration}
        disabled={locked}
        draft={draft?.directories}
        change={(directories) => {
          setError("");
          const uploads = resetUploadDraft(
            configuration,
            draft,
            (m) =>
              m.source === "folder" &&
              draft?.directories?.[m.binding] !== directories[m.binding],
          );
          if (
            draft?.hue === undefined &&
            !Object.keys(uploads).length &&
            !Object.keys(directories).length &&
            !Object.keys(secrets).length &&
            !configuration.fields.some(
              (item) => values[item.key] !== configuration.values[item.key],
            )
          ) {
            edit(null);
            return;
          }
          edit({
            ...draft,
            revision: configuration.revision,
            values,
            secrets,
            directories,
            uploads,
          });
        }}
      />
      <ImageSetup
        key={"media:" + configuration.appId + ":" + configuration.revision}
        client={client}
        configuration={configuration}
        draft={draft}
        edit={edit}
        disabled={locked}
      />
      <SettingsPreview
        configuration={configuration}
        values={values}
        plugins={plugins}
        samples={samples}
        origin={origin}
      />
      <div {...stylex.props(settingsStyles.save)}>
        {stale && (
          <OperationError message="Settings changed elsewhere. Copy any edits you need before discarding this draft." />
        )}
        {error && (
          <OperationError
            message={error}
            retry={refresh}
            disabled={disabled || busy}
          />
        )}
        <ActionGroup>
          <Button
            size="small"
            disabled={
              locked ||
              !draft ||
              pendingOrigin(configuration, draft) ||
              pendingHue(configuration, draft) ||
              !folderChanges(draft.directories)
            }
            loading={busy}
            onClick={() => void save()}
          >
            Save settings
          </Button>
          {draft && (
            <ReviewPageEdits configuration={configuration} draft={draft} />
          )}
          {draft && (
            <Button
              variant="quiet"
              size="small"
              disabled={busy}
              onClick={() => {
                edit(null);
                setFieldErrors({});
                setError("");
              }}
            >
              Discard edits
            </Button>
          )}
          {!draft && configuration.missing?.length ? (
            <Text size="small" tone="warning">
              Setup incomplete
            </Text>
          ) : (
            <SaveStatus state={busy ? "saving" : draft ? "unsaved" : "saved"} />
          )}
        </ActionGroup>
      </div>
    </section>
  );
}
const settingsStyles = stylex.create({
  secretInput: { flex: "1 1 160px" },
  save: {
    position: "sticky",
    bottom: 0,
    backgroundColor: colors["--bg"],
    paddingBlock: space.md,
    zIndex: 1,
  },
  field: {
    gridTemplateColumns: {
      default: "160px minmax(0, 1fr)",
      "@media (max-width: 1100px)": "120px minmax(0, 1fr)",
    },
    alignItems: "center",
  },
});
