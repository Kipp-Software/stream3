import { ViewerFields, ViewerBatchFields } from "./ViewerFields";
import {
  viewerPopulation,
  customFieldKind,
  isAutomationScalar,
  isConnectorOperation,
} from "@stream3/contracts";
import { ConnectorFields } from "./ConnectorFields";
import { useRef } from "react";
import { Section } from "../../ui/Section";
import { Button } from "../../ui/Button";
import { CheckboxField } from "../../ui/Checkbox";
import { NumberField } from "../../ui/NumberField";

import type {
  AutomationCoreOperation,
  StepBinding,
  AutomationValue,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TemplateInput } from "./TemplateInput";
import { RuntimeValueEditor } from "./RuntimeValueEditor";
function isObject(
  value: AutomationValue,
): value is Record<string, AutomationValue> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function CoreStepEditor({
  bindings,
  operation: op,
  change,
}: {
  bindings?: readonly StepBinding[];
  operation: AutomationCoreOperation;
  change: (op: AutomationCoreOperation) => void;
}) {
  const addViewer = useRef<HTMLButtonElement>(null);
  const text = (
    label: string,
    value: string,
    edit: (value: string) => void,
    maxLength = 100,
  ) => (
    <Field label={label} layout="row">
      <Input
        value={value}
        maxLength={maxLength}
        onChange={(event) => edit(event.target.value)}
      />
    </Field>
  );
  const number = (
    label: string,
    value: number,
    edit: (value: number) => void,
    min = 0,
    max = Number.MAX_SAFE_INTEGER,
    unit = "",
  ) => (
    <NumberField
      label={label}
      value={value}
      min={min}
      max={max}
      step={1}
      unit={unit}
      change={edit}
    />
  );
  if (isConnectorOperation(op))
    return (
      <ConnectorFields bindings={bindings} operation={op} change={change} />
    );
  if (op.type === "chat-retained")
    return text(
      "Chat IDs",
      op.ids.join(","),
      (ids) => change({ ...op, ids: ids.split(",").map((id) => id.trim()) }),
      32768,
    );
  if (
    op.type === "user-in-group" ||
    op.type === "viewer-query" ||
    op.type === "viewer-delete" ||
    op.type === "delete-message"
  )
    return (
      <>
        <Field label="Platform" layout="row">
          <Select
            value={op.platform}
            options={[
              "twitch",
              "youtube",
              "kick",
              ...(op.type === "viewer-query" || op.type === "viewer-delete"
                ? ["joysticktv"]
                : []),
            ].map((value) => ({
              value,
              label: value === "joysticktv" ? "JoystickTV" : value,
            }))}
            onValueChange={(value) => {
              if (value === "joysticktv") {
                if (op.type === "viewer-query" || op.type === "viewer-delete")
                  change({ ...op, platform: value });
                return;
              }
              if (value !== "twitch" && value !== "youtube" && value !== "kick")
                return;
              change({
                ...op,
                platform: value,
                ...(op.type === "delete-message" ? { botId: undefined } : {}),
                ...(op.type === "viewer-query" && value === "youtube"
                  ? { excludeLogins: undefined }
                  : {}),
              });
            }}
          />
        </Field>
        {op.type === "user-in-group" ? (
          <>
            <Field label="Viewer ID" layout="row">
              <TemplateInput
                label="Viewer ID"
                value={op.userId}
                onChange={(userId) => change({ ...op, userId })}
              />
            </Field>
            {text("Group name (blank for any)", op.groupName, (groupName) =>
              change({ ...op, groupName }),
            )}
          </>
        ) : (
          text(
            "Account ID",
            op.accountId,
            (accountId) => change({ ...op, accountId }),
            200,
          )
        )}
        {"key" in op &&
          text("Exact key", op.key, (key) => change({ ...op, key }))}
        {(op.type === "viewer-query" || op.type === "viewer-delete") && (
          <ViewerFields bindings={bindings} op={op} change={change} />
        )}
        {op.type === "viewer-query" && (
          <>
            <Field label="Order" layout="row">
              <Select
                value={op.order}
                options={[
                  { value: "top", label: "Highest numbers" },
                  { value: "bottom", label: "Lowest numbers" },
                  { value: "id", label: "Viewer ID" },
                  ...(viewerPopulation(op.population).temporary
                    ? []
                    : [{ value: "changes", label: "Changes since cursor" }]),
                ]}
                onValueChange={(value) =>
                  change(
                    value === "top" || value === "bottom"
                      ? { ...op, order: value }
                      : {
                          type: op.type,
                          accountId: op.accountId,
                          population: op.population,
                          userIds: op.userIds,
                          platform: op.platform,
                          key: op.key,
                          order: value as typeof op.order,
                          limit: op.limit,
                          cursor: "",
                        },
                  )
                }
              />
            </Field>
            {(op.order === "top" || op.order === "bottom") && (
              <>
                {text(
                  "Rank viewer ID (optional)",
                  op.rankUserId ?? "",
                  (value) => change({ ...op, rankUserId: value || undefined }),
                  200,
                )}
                {text(
                  "Ignore viewer IDs, comma separated",
                  op.excludeUserIds?.join(",") ?? "",
                  (value) =>
                    change({
                      ...op,
                      excludeUserIds: value
                        ? value.split(",").map((id) => id.trim())
                        : undefined,
                    }),
                  24000,
                )}
                {op.platform !== "youtube" &&
                  text(
                    "Ignore logins",
                    op.excludeLogins ?? "",
                    (value) =>
                      change({ ...op, excludeLogins: value || undefined }),
                    1000,
                  )}
              </>
            )}
            {number(
              "Limit",
              op.limit,
              (limit) => change({ ...op, limit }),
              1,
              20,
            )}
            {text(
              "Cursor",
              op.cursor,
              (cursor) => change({ ...op, cursor }),
              200,
            )}
          </>
        )}
        {op.type === "viewer-delete" && (
          <>
            {text(
              "Preview ID",
              op.preview,
              (preview) => change({ ...op, preview }),
              64,
            )}
            {op.rows.map((row, i) => (
              <div key={i}>
                {text(
                  "Viewer ID " + (i + 1),
                  row.userId,
                  (userId) =>
                    change({
                      ...op,
                      rows: op.rows.map((r, index) =>
                        index === i ? { ...r, userId } : r,
                      ),
                    }),
                  200,
                )}
                {text(
                  "Value revision " + (i + 1),
                  row.revision,
                  (revision) =>
                    change({
                      ...op,
                      rows: op.rows.map((r, index) =>
                        index === i ? { ...r, revision } : r,
                      ),
                    }),
                  64,
                )}
                {op.rows.length > 1 && (
                  <Button
                    size="small"
                    variant="quiet"
                    onClick={() => {
                      change({
                        ...op,
                        rows: op.rows.filter((_, index) => index !== i),
                      });
                      requestAnimationFrame(() => addViewer.current?.focus());
                    }}
                  >
                    Remove viewer {i + 1}
                  </Button>
                )}
              </div>
            ))}
            <Button
              ref={addViewer}
              size="small"
              disabled={op.rows.length >= 20}
              onClick={() =>
                change({
                  ...op,
                  rows: [...op.rows, { userId: "", revision: "" }],
                })
              }
            >
              Add viewer
            </Button>
          </>
        )}
        {op.type === "delete-message" && (
          <>
            {text(
              "Channel ID",
              op.channelId,
              (channelId) => change({ ...op, channelId }),
              200,
            )}
            {text(
              "Bot ID (blank for broadcaster)",
              op.botId ?? "",
              (botId) => change({ ...op, botId: botId || undefined }),
              200,
            )}
            {text(
              "Exempt user IDs, comma separated",
              (op.exemptUserIds ?? []).join(","),
              (list) =>
                change({
                  ...op,
                  exemptUserIds: list.split(",").map((id) => id.trim()),
                }),
              2000,
            )}
          </>
        )}
      </>
    );
  const choose = <T extends string>(
    label: string,
    value: T,
    options: readonly T[],
    edit: (value: T) => void,
  ) => (
    <Field label={label} layout="row">
      <Select
        value={value}
        options={options.map((value) => ({ value, label: value }))}
        onValueChange={(next) => edit(next as T)}
      />
    </Field>
  );
  if (op.type === "emote-catalog" || op.type === "broadcast-snapshot")
    return (
      <>
        {op.type === "emote-catalog"
          ? choose("Platform", op.platform, ["twitch", "kick"], (platform) =>
              change({
                type: op.type,
                platform,
                accountId: "",
                catalog: "7tv",
              }),
            )
          : choose(
              "Platform",
              op.platform,
              ["twitch", "youtube", "kick"],
              (platform) => change({ ...op, platform, accountId: "" }),
            )}
        {text(
          "Account ID",
          op.accountId,
          (accountId) => change({ ...op, accountId }),
          200,
        )}
        {op.type === "emote-catalog" &&
          op.platform === "twitch" &&
          choose("Channel catalog", op.catalog, ["7tv", "bttv"], (catalog) =>
            change({
              type: op.type,
              platform: op.platform,
              accountId: op.accountId,
              catalog,
            }),
          )}
      </>
    );
  if (
    op.type === "audience-stats" ||
    op.type === "audience-history" ||
    op.type === "currency-get" ||
    op.type === "currency-spend"
  )
    return (
      <>
        {choose(
          "Platform",
          op.platform,
          ["twitch", "youtube", "kick"],
          (platform) => change({ ...op, platform, accountId: "" }),
        )}
        {text(
          "Account ID",
          op.accountId,
          (accountId) => change({ ...op, accountId }),
          200,
        )}
        <Field label="Viewer ID" layout="row">
          <TemplateInput
            value={op.userId}
            label="Viewer ID"
            maxLength={200}
            onChange={(userId) => change({ ...op, userId })}
          />
        </Field>
        {op.type === "audience-history" && (
          <>
            {number(
              "Streams",
              op.limit ?? 10,
              (limit) => change({ ...op, limit }),
              1,
              20,
            )}
            {number("Cursor (0 starts over)", op.cursor ?? 0, (cursor) =>
              change({ ...op, cursor: cursor || undefined }),
            )}
          </>
        )}
        {(op.type === "currency-get" || op.type === "currency-spend") && (
          <>
            {text("App ID", op.appId, (appId) => change({ ...op, appId }), 80)}
            {text("Currency ID", op.currency, (currency) =>
              change({ ...op, currency }),
            )}
          </>
        )}
        {op.type === "currency-spend" && (
          <>
            {number(
              "Amount",
              op.amount,
              (amount) => change({ ...op, amount }),
              1,
              1000000000,
            )}
            <Field label="Transaction ID" layout="row">
              <TemplateInput
                value={op.transactionId}
                label="Transaction ID"
                maxLength={512}
                onChange={(transactionId) => change({ ...op, transactionId })}
              />
            </Field>
            <CheckboxField
              label="Deliver the reward to the overlay"
              checked={!!op.delivery}
              onCheckedChange={(checked) =>
                change({ ...op, delivery: checked ? { name: "" } : undefined })
              }
            />
            {op.delivery && (
              <Field label="Display name" layout="row">
                <TemplateInput
                  value={op.delivery.name}
                  label="Display name"
                  maxLength={200}
                  onChange={(name) => change({ ...op, delivery: { name } })}
                />
              </Field>
            )}
          </>
        )}
      </>
    );
  if (op.type === "audience-query")
    return (
      <>
        {choose(
          "Platform",
          op.platform,
          ["twitch", "youtube", "kick"],
          (platform) => change({ ...op, platform, cursor: "" }),
        )}
        {text(
          "Account ID",
          op.accountId,
          (accountId) => change({ ...op, accountId, cursor: "" }),
          200,
        )}
        {choose(
          "Audience source",
          op.source,
          ["attendance", "observed", "rewards", "stream"],
          (source) => {
            const base = {
              type: op.type,
              platform: op.platform,
              accountId: op.accountId,
              since: op.since,
              limit: op.limit,
              cursor: "",
              excludeRoles: op.excludeRoles,
              excludeGroups: op.excludeGroups,
              subscribedOnly: op.subscribedOnly,
            };
            change(
              source === "stream"
                ? {
                    ...base,
                    source,
                    streamId: "{{streamId}}",
                    minimumMessages: 0,
                    minimumMinutes: 0,
                  }
                : { ...base, source },
            );
          },
        )}
        {op.source === "stream" && (
          <>
            <Field label="Stream ID" layout="row">
              <TemplateInput
                label="Stream ID"
                value={op.streamId}
                onChange={(streamId) => change({ ...op, streamId, cursor: "" })}
              />
            </Field>
            {number(
              "Minimum recorded minutes",
              op.minimumMinutes,
              (minimumMinutes) => change({ ...op, minimumMinutes, cursor: "" }),
            )}
            {number("Minimum messages", op.minimumMessages, (minimumMessages) =>
              change({ ...op, minimumMessages, cursor: "" }),
            )}
          </>
        )}
        {number("Active since (Unix ms)", op.since, (since) =>
          change({ ...op, since, cursor: "" }),
        )}
        {text(
          "Skip groups (comma separated)",
          op.excludeGroups?.join(",") ?? "",
          (names) =>
            change({
              ...op,
              excludeGroups: names
                ? names.split(",").map((name) => name.trim())
                : undefined,
              cursor: "",
            }),
          808,
        )}
        {(["viewer", "vip", "moderator", "broadcaster"] as const).map(
          (role) => (
            <CheckboxField
              key={role}
              label={"Skip " + role}
              checked={!!op.excludeRoles?.includes(role)}
              onCheckedChange={(skip) =>
                change({
                  ...op,
                  excludeRoles: skip
                    ? [...(op.excludeRoles ?? []), role]
                    : op.excludeRoles?.filter((r) => r !== role),
                  cursor: "",
                })
              }
            />
          ),
        )}
        <CheckboxField
          label="Only known subscribers"
          checked={!!op.subscribedOnly}
          onCheckedChange={(subscribedOnly) =>
            change({ ...op, subscribedOnly, cursor: "" })
          }
        />
        {text("Cursor", op.cursor, (cursor) => change({ ...op, cursor }), 3000)}
        {number(
          "Results",
          op.limit,
          (limit) => change({ ...op, limit }),
          1,
          40,
        )}
      </>
    );
  if ("collection" in op || "namespace" in op || "appId" in op)
    return (
      <>
        {"collection" in op &&
          text("Collection", op.collection, (collection) =>
            change({ ...op, collection }),
          )}
        {"namespace" in op &&
          text("Namespace", op.namespace, (namespace) =>
            change({ ...op, namespace }),
          )}
        {op.type !== "viewer-batch" &&
          "key" in op &&
          text("Key", op.key, (key) => change({ ...op, key }))}
        {"cursor" in op &&
          text(
            "Cursor",
            op.cursor,
            (cursor) => change({ ...op, cursor }),
            op.type === "collection-query" || op.type === "view-query"
              ? 3000
              : 100,
          )}
        {op.type === "view-query" &&
          choose("Order", op.order, ["asc", "desc"], (order) =>
            change({ ...op, order, cursor: "" }),
          )}
        {"limit" in op &&
          number("Limit", op.limit, (limit) => change({ ...op, limit }), 1, 20)}
        {op.type !== "viewer-batch" &&
          "expectedRevision" in op &&
          number("Expected revision", op.expectedRevision, (expectedRevision) =>
            change({ ...op, expectedRevision }),
          )}
        {"appId" in op &&
          text("App ID", op.appId, (appId) => change({ ...op, appId }), 80)}
        {(op.type === "community-action" ||
          op.type === "community-timer" ||
          op.type === "view-query") &&
          text(
            "App setting key",
            op.slot,
            (slot) => change({ ...op, slot }),
            80,
          )}
        {op.type === "community-action" && (
          <>
            <Field label="Action arguments">
              <RuntimeValueEditor
                objectOnly
                value={op.parameters}
                change={(parameters) => {
                  if (isObject(parameters)) change({ ...op, parameters });
                }}
              />
            </Field>
            <CheckboxField
              label="Limit selected action"
              checked={!!op.cooldown}
              onCheckedChange={(checked) =>
                change({
                  ...op,
                  cooldown: checked
                    ? {
                        group: "shared",
                        globalSeconds: 10,
                        viewerSeconds: 0,
                        consume: "success",
                        credits: 1,
                      }
                    : undefined,
                })
              }
            />
            {op.cooldown && (
              <>
                {text(
                  "Shared cooldown group",
                  op.cooldown.group,
                  (group) =>
                    change({ ...op, cooldown: { ...op.cooldown!, group } }),
                  64,
                )}
                <Field label="Spend a credit on" layout="row">
                  <Select
                    aria-label="Spend a credit on"
                    value={op.cooldown.consume}
                    options={[
                      { value: "success", label: "Successful completion" },
                      { value: "admission", label: "Queue admission" },
                      { value: "attempt", label: "Dispatch attempt" },
                    ]}
                    onValueChange={(consume) => {
                      if (
                        consume === "success" ||
                        consume === "admission" ||
                        consume === "attempt"
                      )
                        change({
                          ...op,
                          cooldown: { ...op.cooldown!, consume },
                        });
                    }}
                  />
                </Field>
                {number(
                  "Global interval",
                  op.cooldown.globalSeconds,
                  (globalSeconds) =>
                    change({
                      ...op,
                      cooldown: { ...op.cooldown!, globalSeconds },
                    }),
                  0,
                  86400,
                  "s",
                )}
                {number(
                  "Per-viewer interval",
                  op.cooldown.viewerSeconds,
                  (viewerSeconds) =>
                    change({
                      ...op,
                      cooldown: { ...op.cooldown!, viewerSeconds },
                    }),
                  0,
                  86400,
                  "s",
                )}
                {op.cooldown.viewerSeconds > 0 &&
                  text(
                    "Viewer without chat ID",
                    op.cooldown.viewer ?? "",
                    (viewer) =>
                      change({
                        ...op,
                        cooldown: {
                          ...op.cooldown!,
                          viewer: viewer || undefined,
                        },
                      }),
                    128,
                  )}
                {number(
                  "Burst credits",
                  op.cooldown.credits,
                  (credits) =>
                    change({ ...op, cooldown: { ...op.cooldown!, credits } }),
                  1,
                  50,
                )}
                <CheckboxField
                  label="Check only"
                  checked={!!op.cooldown.checkOnly}
                  onCheckedChange={(checkOnly) =>
                    change({ ...op, cooldown: { ...op.cooldown!, checkOnly } })
                  }
                />
              </>
            )}
          </>
        )}
        {op.type === "app-whisper-session" && (
          <>
            <Field label="Lobby action" layout="row">
              <Select
                value={op.state}
                options={[
                  { label: "Open", value: "open" },
                  { label: "Close", value: "close" },
                  { label: "Review seats", value: "status" },
                  { label: "Keep seat", value: "keep" },
                  { label: "Release seat", value: "release" },
                ]}
                onValueChange={(state) => {
                  if (
                    state === "open" ||
                    state === "close" ||
                    state === "status" ||
                    state === "keep" ||
                    state === "release"
                  )
                    change({ ...op, state });
                }}
              />
            </Field>
            {(op.state === "keep" || op.state === "release") &&
              text(
                "Pending viewer ID",
                op.userId ?? "",
                (userId) => change({ ...op, userId }),
                128,
              )}
          </>
        )}
        {op.type === "community-timer" && (
          <Field label="Timer state" layout="row">
            <Select
              value={op.state}
              options={[
                { label: "Enable", value: "enabled" },
                { label: "Disable", value: "disabled" },
                { label: "Toggle", value: "toggle" },
              ]}
              onValueChange={(state) => {
                if (
                  state === "enabled" ||
                  state === "disabled" ||
                  state === "toggle"
                )
                  change({ ...op, state });
              }}
            />
          </Field>
        )}
        {op.type === "app-sound-play" && (
          <>
            {text(
              "Sound source ID",
              op.sound,
              (sound) => change({ ...op, sound }),
              60,
            )}
            {text("Clip name", op.name, (name) => change({ ...op, name }), 160)}
            {number(
              "Volume",
              Math.round(op.volume * 100),
              (v) => change({ ...op, volume: v / 100 }),
              0,
              100,
              "%",
            )}
            <CheckboxField
              label="Stop previous clip from this source"
              checked={op.replace}
              onCheckedChange={(replace) => change({ ...op, replace })}
            />
            <CheckboxField
              label="Wait for playback"
              checked={op.wait}
              onCheckedChange={(wait) => change({ ...op, wait })}
            />
          </>
        )}
        {"media" in op &&
          text(
            "Image source ID",
            op.media,
            (media) => change({ ...op, media }),
            60,
          )}
        {op.type === "app-image-open" && (
          <>
            {text(
              "Filename (blank for default)",
              op.name,
              (name) => change({ ...op, name }),
              160,
            )}
            <Field label="Crop" layout="row">
              <Select
                value={op.style}
                options={[
                  { value: "original", label: "Full image" },
                  { value: "square", label: "Center square" },
                  { value: "print", label: "Framed print" },
                ]}
                onValueChange={(style) => {
                  if (
                    style === "original" ||
                    style === "square" ||
                    style === "print"
                  )
                    change({ ...op, style });
                }}
              />
            </Field>
          </>
        )}
        {op.type === "app-image-discord" && (
          <>
            {text(
              "Image handle",
              op.handle,
              (handle) => change({ ...op, handle }),
              512,
            )}
            {text(
              "Message",
              op.content,
              (content) => change({ ...op, content }),
              2000,
            )}
            {text(
              "Name",
              op.username ?? "",
              (username) => change({ ...op, username }),
              80,
            )}
            {text(
              "Avatar URL",
              op.avatarUrl ?? "",
              (avatarUrl) => change({ ...op, avatarUrl }),
              2000,
            )}
          </>
        )}
        {"directory" in op && (
          <>
            {text(
              "Connected folder ID",
              op.directory,
              (directory) => change({ ...op, directory }),
              60,
            )}
            {"name" in op &&
              text("Filename", op.name, (name) => change({ ...op, name }), 160)}
            {op.type === "app-file-list" &&
              text(
                "After filename",
                op.cursor,
                (cursor) => change({ ...op, cursor }),
                160,
              )}
            {op.type === "app-file-write" &&
              text("Text", op.text, (text) => change({ ...op, text }), 10000)}
            {op.type === "app-image-resize" && (
              <>
                {text(
                  "JPEG filename",
                  op.output,
                  (output) => change({ ...op, output }),
                  160,
                )}
                {number(
                  "Maximum width",
                  op.width,
                  (width) => change({ ...op, width }),
                  160,
                  3840,
                  "px",
                )}
                {number(
                  "JPEG quality",
                  op.quality,
                  (quality) => change({ ...op, quality }),
                  1,
                  100,
                )}
                {number(
                  "Size limit (0 for none)",
                  op.limitKiB,
                  (limitKiB) => change({ ...op, limitKiB }),
                  0,
                  12288,
                  "KiB",
                )}
              </>
            )}
            {"overwrite" in op && (
              <CheckboxField
                label="Replace an existing file if approved"
                checked={op.overwrite}
                onCheckedChange={(overwrite) => change({ ...op, overwrite })}
              />
            )}
          </>
        )}
        {op.type === "collection-query" && (
          <>
            {text(
              "Index or $key",
              op.index,
              (index) => change({ ...op, index, cursor: "" }),
              64,
            )}
            {choose("Order", op.order, ["asc", "desc"], (order) =>
              change({ ...op, order, cursor: "" }),
            )}
            {text("Rank key (optional)", op.rankKey ?? "", (id) =>
              change({ ...op, rankKey: id || undefined, cursor: "" }),
            )}
            <CheckboxField
              label="Match a specific value"
              checked={op.equal !== undefined}
              onCheckedChange={(enabled) =>
                change({ ...op, equal: enabled ? "" : undefined, cursor: "" })
              }
            />
            {op.equal !== undefined && (
              <Field label="Match">
                <RuntimeValueEditor
                  value={op.equal}
                  change={(equal) => {
                    if (
                      typeof equal === "number" ||
                      typeof equal === "boolean" ||
                      typeof equal === "string"
                    )
                      change({ ...op, equal, cursor: "" });
                  }}
                />
              </Field>
            )}
            {(["minimum", "maximum"] as const).map((field) => (
              <Section
                key={field}
                variant="item"
                title={field === "minimum" ? "Lower bound" : "Upper bound"}
              >
                <CheckboxField
                  label={"Set " + field}
                  checked={op[field] !== undefined}
                  onCheckedChange={(enabled) =>
                    change({
                      ...op,
                      [field]: enabled ? 0 : undefined,
                      cursor: "",
                    })
                  }
                />
                {op[field] !== undefined &&
                  number(
                    field,
                    op[field]!,
                    (value) => change({ ...op, [field]: value, cursor: "" }),
                    Number.MIN_SAFE_INTEGER,
                  )}
              </Section>
            ))}
          </>
        )}
        {(op.type === "collection-batch" || op.type === "viewer-batch") && (
          <>
            {text("Batch ID", op.jobId, (jobId) => change({ ...op, jobId }))}
            {op.type === "collection-batch" &&
              choose(
                "Command",
                op.command,
                ["start", "status", "advance", "cancel", "resume", "discard"],
                (command) => change({ ...op, command }),
              )}
            {op.type === "viewer-batch" ? (
              <>
                {choose(
                  "Platform",
                  op.platform,
                  ["twitch", "youtube", "kick", "joysticktv"],
                  (platform) => change({ ...op, platform }),
                )}
                {text(
                  "Account ID",
                  op.accountId,
                  (accountId) => change({ ...op, accountId }),
                  200,
                )}
                <ViewerBatchFields
                  bindings={bindings}
                  op={op}
                  change={change}
                />
              </>
            ) : (
              <>
                {choose(
                  "Batch mode",
                  op.mode,
                  ["import", "export", "delete", "migrate", "rebuild"],
                  (mode) =>
                    change({
                      ...op,
                      mode,
                      migration:
                        mode === "migrate"
                          ? { type: "rename", from: "old", to: "next" }
                          : undefined,
                      rows: undefined,
                      final: undefined,
                    }),
                )}
                {op.mode === "migrate" && op.command === "start" && (
                  <>
                    {choose(
                      "Migration",
                      op.migration?.type ?? "rename",
                      ["rename", "default"],
                      (type) =>
                        change({
                          ...op,
                          migration:
                            type === "rename"
                              ? { type, from: "old", to: "next" }
                              : { type, field: "field", value: "" },
                        }),
                    )}
                    {op.migration?.type === "default" ? (
                      <>
                        {text(
                          "Field",
                          op.migration.field,
                          (field) =>
                            change({
                              ...op,
                              migration: {
                                type: "default",
                                field,
                                value:
                                  op.migration?.type === "default"
                                    ? op.migration.value
                                    : "",
                              },
                            }),
                          64,
                        )}
                        <Field label="Default value">
                          <RuntimeValueEditor
                            value={op.migration.value}
                            change={(value) => {
                              if (
                                op.migration?.type === "default" &&
                                value !== null &&
                                typeof value !== "object"
                              )
                                change({
                                  ...op,
                                  migration: { ...op.migration, value },
                                });
                            }}
                          />
                        </Field>
                      </>
                    ) : (
                      <>
                        {text(
                          "From",
                          op.migration?.from ?? "",
                          (from) =>
                            change({
                              ...op,
                              migration: {
                                type: "rename",
                                from,
                                to:
                                  op.migration?.type === "rename"
                                    ? op.migration.to
                                    : "",
                              },
                            }),
                          64,
                        )}
                        {text(
                          "To",
                          op.migration?.to ?? "",
                          (to) =>
                            change({
                              ...op,
                              migration: {
                                type: "rename",
                                to,
                                from:
                                  op.migration?.type === "rename"
                                    ? op.migration.from
                                    : "",
                              },
                            }),
                          64,
                        )}
                      </>
                    )}
                  </>
                )}
                {op.mode === "import" && op.command === "advance" && (
                  <>
                    {(op.rows ?? []).map((row, index) => {
                      const edit = (patch: Partial<typeof row>) =>
                        change({
                          ...op,
                          rows: op.rows!.map((r, n) =>
                            index === n ? { ...r, ...patch } : r,
                          ),
                        });
                      return (
                        <Section
                          key={index}
                          variant="item"
                          title={"Record " + (index + 1)}
                        >
                          {text("Record key", row.key, (key) => edit({ key }))}
                          {number(
                            "Record revision",
                            row.expectedRevision,
                            (expectedRevision) => edit({ expectedRevision }),
                          )}
                          <Field label="Record value">
                            <RuntimeValueEditor
                              value={row.value}
                              change={(value) => edit({ value })}
                            />
                          </Field>
                          <Button
                            size="small"
                            onClick={() =>
                              change({
                                ...op,
                                rows:
                                  op.rows!.length > 1
                                    ? op.rows!.filter((_, n) => n !== index)
                                    : undefined,
                              })
                            }
                          >
                            Remove record
                          </Button>
                        </Section>
                      );
                    })}
                    <Button
                      size="small"
                      disabled={(op.rows?.length ?? 0) >= 64}
                      onClick={() =>
                        change({
                          ...op,
                          rows: [
                            ...(op.rows ?? []),
                            { key: "record", expectedRevision: 0, value: null },
                          ],
                        })
                      }
                    >
                      Add record
                    </Button>
                    <CheckboxField
                      label="Finish after this page"
                      checked={!!op.final}
                      onCheckedChange={(final) => change({ ...op, final })}
                    />
                  </>
                )}
              </>
            )}
          </>
        )}
        {op.type === "collection-transaction" && (
          <>
            <Section variant="item" title="Reserve points">
              {text("Balance", op.definition, (definition) =>
                change({ ...op, definition }),
              )}
              {choose(
                "Platform",
                op.reservation.platform,
                ["twitch", "youtube", "kick"],
                (platform) =>
                  change({
                    ...op,
                    reservation: { ...op.reservation, platform },
                  }),
              )}
              {text(
                "Viewer ID",
                op.reservation.userId,
                (userId) =>
                  change({ ...op, reservation: { ...op.reservation, userId } }),
                200,
              )}
              {text(
                "Amount",
                op.reservation.amount,
                (amount) =>
                  change({ ...op, reservation: { ...op.reservation, amount } }),
                20,
              )}
              {text(
                "Transaction ID",
                op.reservation.transactionId,
                (transactionId) =>
                  change({
                    ...op,
                    reservation: { ...op.reservation, transactionId },
                  }),
                512,
              )}
            </Section>
            <Section variant="item" title="Schedule dispatch">
              {text("Job key", op.job.key, (key) =>
                change({ ...op, job: { ...op.job, key } }),
              )}
              {number(
                "Job revision",
                op.job.expectedRevision,
                (expectedRevision) =>
                  change({ ...op, job: { ...op.job, expectedRevision } }),
              )}
              {number("Due at (Unix ms)", op.job.dueAt, (dueAt) =>
                change({ ...op, job: { ...op.job, dueAt } }),
              )}
              {text("Event", op.job.event, (event) =>
                change({ ...op, job: { ...op.job, event } }),
              )}
              <Field label="Event fields">
                <RuntimeValueEditor
                  value={op.job.fields}
                  objectOnly
                  change={(fields) => {
                    if (isObject(fields))
                      change({ ...op, job: { ...op.job, fields } });
                  }}
                />
              </Field>
            </Section>
          </>
        )}
        {(op.type === "collection-mutate" ||
          op.type === "collection-transaction") && (
          <>
            {op.changes.map((entry, index) => {
              const update = (next: typeof entry) =>
                change({
                  ...op,
                  changes: op.changes.map((item, at) =>
                    at === index ? next : item,
                  ),
                });
              return (
                <Section
                  key={index}
                  variant="item"
                  title={`Change ${index + 1}`}
                >
                  <Field label="Operation" layout="row">
                    <Select
                      value={entry.type}
                      options={[
                        { value: "set", label: "Set" },
                        { value: "delete", label: "Delete" },
                      ]}
                      onValueChange={(type) =>
                        update(
                          type === "set"
                            ? { ...entry, type, value: null }
                            : {
                                type: "delete",
                                key: entry.key,
                                expectedRevision: entry.expectedRevision,
                              },
                        )
                      }
                    />
                  </Field>
                  {text("Key", entry.key, (key) => update({ ...entry, key }))}
                  {number(
                    "Expected revision",
                    entry.expectedRevision,
                    (expectedRevision) =>
                      update({ ...entry, expectedRevision }),
                  )}
                  {entry.type === "set" && (
                    <Field label="Value">
                      <RuntimeValueEditor
                        value={entry.value}
                        change={(value) => update({ ...entry, value })}
                      />
                    </Field>
                  )}
                  <Button
                    size="small"
                    variant="quiet"
                    disabled={op.changes.length <= 1}
                    onClick={() =>
                      change({
                        ...op,
                        changes: op.changes.filter((_, at) => at !== index),
                      })
                    }
                  >
                    Remove change
                  </Button>
                </Section>
              );
            })}
            <Button
              size="small"
              disabled={op.changes.length >= 20}
              onClick={() =>
                change({
                  ...op,
                  changes: [
                    ...op.changes,
                    { type: "set", key: "", expectedRevision: 0, value: null },
                  ],
                })
              }
            >
              Add change
            </Button>
          </>
        )}
        {op.type === "job-schedule" && (
          <>
            {number(
              "Due at",
              op.dueAt,
              (dueAt) => change({ ...op, dueAt }),
              0,
              Number.MAX_SAFE_INTEGER,
              "ms",
            )}
            {number(
              "Repeat interval",
              op.intervalMs,
              (intervalMs) => change({ ...op, intervalMs }),
              0,
              31536000000,
              "ms",
            )}
            {text("Event name", op.event, (event) => change({ ...op, event }))}
            <Field label="Event fields">
              <RuntimeValueEditor
                objectOnly
                value={op.fields}
                change={(fields) => {
                  if (isObject(fields)) change({ ...op, fields });
                }}
              />
            </Field>
          </>
        )}
        {op.type === "community-request" && (
          <>
            {text(
              "Request ID",
              op.requestId,
              (requestId) => change({ ...op, requestId }),
              60,
            )}
            {Object.entries(op.parameters).map(([key, value], index) => (
              <Section
                key={index}
                variant="item"
                title={`Parameter ${index + 1}`}
              >
                {text(
                  "Name",
                  key,
                  (name) => {
                    if (name !== key && Object.hasOwn(op.parameters, name))
                      return;
                    change({
                      ...op,
                      parameters: Object.fromEntries(
                        Object.entries(op.parameters).map(([old, v]) => [
                          old === key ? name : old,
                          v,
                        ]),
                      ),
                    });
                  },
                  60,
                )}
                {text(
                  "Value",
                  value,
                  (next) =>
                    change({
                      ...op,
                      parameters: { ...op.parameters, [key]: next },
                    }),
                  2000,
                )}
                <Button
                  size="small"
                  variant="quiet"
                  onClick={() =>
                    change({
                      ...op,
                      parameters: Object.fromEntries(
                        Object.entries(op.parameters).filter(
                          ([name]) => name !== key,
                        ),
                      ),
                    })
                  }
                >
                  Remove parameter
                </Button>
              </Section>
            ))}
            <Button
              size="small"
              disabled={Object.keys(op.parameters).length >= 32}
              onClick={() => {
                let n = 1;
                while (Object.hasOwn(op.parameters, `parameter${n}`)) n++;
                change({
                  ...op,
                  parameters: { ...op.parameters, [`parameter${n}`]: "" },
                });
              }}
            >
              Add parameter
            </Button>
            {op.body === undefined ? (
              <Button
                size="small"
                onClick={() => change({ ...op, body: null })}
              >
                Add request body
              </Button>
            ) : (
              <>
                <Field label="Request body">
                  <RuntimeValueEditor
                    value={op.body}
                    change={(body) => change({ ...op, body })}
                  />
                </Field>
                <Button
                  size="small"
                  variant="quiet"
                  onClick={() => {
                    const { body: _body, ...rest } = op;
                    change(rest);
                  }}
                >
                  Remove request body
                </Button>
              </>
            )}
          </>
        )}
      </>
    );
  if (op.type === "user-group-members")
    return (
      <Field label="Group name" layout="row">
        <TemplateInput
          label="Group name"
          value={op.groupName}
          onChange={(groupName) => change({ ...op, groupName })}
        />
      </Field>
    );
  return (
    <>
      {op.type === "clear-temporary" ? (
        <Field label="Scope" layout="row">
          <Select
            value={op.scope}
            options={[
              { value: "global", label: "Global" },
              { value: "viewers", label: "All viewers" },
            ]}
            onValueChange={(scope) =>
              change({
                ...op,
                scope: scope === "global" ? "global" : "viewers",
              })
            }
          />
        </Field>
      ) : (
        <>
          <Field label="Event name" layout="row">
            <TemplateInput
              label="Event name"
              value={op.name}
              onChange={(name) => change({ ...op, name })}
            />
          </Field>
          <Field label="Event fields">
            <RuntimeValueEditor
              objectOnly
              value={op.fields}
              change={(fields) => {
                if (!isObject(fields)) return;
                const { share, contract, ...rest } = op;
                const kept = share?.filter(
                  (key) =>
                    Object.hasOwn(fields, key) &&
                    (isAutomationScalar(fields[key]) ||
                      contract?.[key] === customFieldKind(fields[key])),
                );
                change({
                  ...rest,
                  fields,
                  ...(contract
                    ? {
                        contract: Object.fromEntries(
                          Object.entries(contract).filter(
                            ([key, kind]) =>
                              Object.hasOwn(fields, key) &&
                              kind === customFieldKind(fields[key]),
                          ),
                        ),
                      }
                    : {}),
                  ...(kept?.length ? { share: kept } : {}),
                });
              }}
            />
          </Field>
          {Object.entries(op.fields).map(([key, value]) =>
            key &&
            key !== "name" &&
            key !== "__proto__" &&
            (isAutomationScalar(value) ||
              (/^[a-zA-Z][a-zA-Z0-9_]{0,99}$/.test(key) &&
                !Object.hasOwn(Object.prototype, key))) ? (
              <CheckboxField
                key={key}
                label={
                  (isAutomationScalar(value)
                    ? "Share "
                    : "Share entire " + customFieldKind(value) + " ") +
                  key +
                  " with authorized event subscribers"
                }
                checked={!!op.share?.includes(key)}
                disabled={!op.share?.includes(key) && op.share?.length === 32}
                onCheckedChange={(checked) => {
                  const { share = [], ...rest } = op;
                  const next = checked
                    ? [...share, key]
                    : share.filter((field) => field !== key);
                  if (!isAutomationScalar(value) && checked)
                    rest.contract = {
                      ...op.contract,
                      [key]: customFieldKind(value),
                    };
                  change(next.length ? { ...rest, share: next } : rest);
                }}
              />
            ) : null,
          )}
        </>
      )}
    </>
  );
}
