import { PluginProperties } from "./PluginProperties";
import { PluginLibrary } from "./PluginLibrary";
import { WidgetProperties } from "./WidgetProperties";
import { PluginUpdate } from "../community/PluginUpdate";
import { SourceFiltersEditor } from "../live/SourceFiltersEditor";
import { useEffect, useId, useRef, useState } from "react";
import type { FieldSession } from "./field-input";
import type { Stream3Client } from "@stream3/client";
import { ObsSourceEditor } from "./ObsSourceEditor";
import {
  type ObsState,
  type LayerPatch,
  assetSource,
  managedAssetId,
  type Asset,
  type Overlay,
  type OverlayLayer,
  type MetricsSnapshot,
  goalProblem,
  defaultChatSettings,
  layerLocked,
  layerLimits,
  chatPlatforms,
  emoteProviders,
  emoteProviderNames,
  type AccountConnection,
} from "@stream3/contracts";
import { SourceFramingMap } from "./SourceFraming";
import type { SourceSize } from "./obs-source-preview";
import { accessibility } from "../ui/accessibility.stylex";
import { Text } from "../ui/Text";
import { Fieldset } from "../ui/Fieldset";
import { Toggle } from "../ui/Toggle";
import { Slider } from "../ui/Slider";
import * as stylex from "@stylexjs/stylex";
import { colors, space, type } from "../ui/tokens.stylex";
import { Checkbox } from "../ui/Checkbox";
import { Section } from "../ui/Section";
import { NumberField } from "../ui/NumberField";
import { ColorField } from "../ui/ColorField";
import { Select } from "../ui/Select";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Field, Input } from "../ui/Field";
import {
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  Copy,
  Maximize2,
  Plus,
  Eye,
  EyeOff,
  LockKeyhole,
  UnlockKeyhole,
  Trash2,
  LayoutGrid,
  Paintbrush,
  Gauge,
  Type,
  Image,
  Monitor,
  Zap,
  Play,
  Layers,
  MessageSquare,
  Smile,
} from "lucide-react";
import { LayerStyleEditor, type LayerStyleProps } from "./MotionEditor";
import { MotionControls } from "./LayerTools";
import { layerAppearance } from "./layer-appearance";
import { presets } from "./model";
import { AlertRuleEditor } from "../alerts/AlertRuleEditor";
import { DraftAlertTest } from "../alerts/DraftAlertTest";
import type { DraftAlertPlayback } from "../alerts/draft-alert";
import { AlertContent } from "./AlertContent";
import { VariableBuilder } from "./VariableBuilder";
import { GoalCaption, GoalEditor, GoalTarget } from "./GoalEditor";

export function LayerProperties({
  layer,
  fields,
  reviewField,
  client,
  overlay,
  metrics,
  obs,
  accounts = [],
  assets = [],
  disabled,
  focus,
  sourceSize,
  onGestureStart,
  onGestureEnd,
  onTestAlert,
  edit,
  duplicate,
  remove,
  reorder,
  ...styleProps
}: {
  layer: OverlayLayer;
  fields?: FieldSession;
  reviewField?: boolean;
  client?: Stream3Client;
  overlay: Overlay;
  metrics?: MetricsSnapshot;
  obs?: ObsState;
  accounts?: AccountConnection[];
  assets?: readonly Asset[];
  disabled: boolean;
  focus?: { open: () => void; active: boolean; unavailable?: string };
  sourceSize?: SourceSize;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  onTestAlert?: (playback: DraftAlertPlayback) => void;
  edit: (patch: LayerPatch) => void;
  duplicate?: () => void;
  remove?: () => void;
  reorder: (direction: "back" | "front") => void;
} & LayerStyleProps) {
  const imageUrl = useRef<HTMLInputElement>(null);
  const urlErrorId = useId();
  const sourceInput =
    fields?.input?.path === "source" ? fields.input : undefined;
  useEffect(() => {
    if (reviewField) imageUrl.current?.focus();
  }, [reviewField]);
  const [sourceSelecting, setSourceSelecting] = useState(false);
  const [sourceError, setSourceError] = useState("");
  const [creatingSource, setCreatingSource] = useState(false);
  const [configuringSource, setConfiguringSource] = useState(false);
  const [filteringSource, setFilteringSource] = useState(false);
  const appearance = layerAppearance[layer.kind];
  const hasText = appearance.font;
  const reviewCaption =
    reviewField && !fields?.input && goalProblem(layer)?.field === "caption";
  const locked = layerLocked(overlay, layer);
  const groupLocked = !!overlay.groups?.find((g) => g.id === layer.groupId)
    ?.locked;
  const chatSettings = { ...defaultChatSettings(), ...layer.chat };
  const editChat = (patch: Partial<typeof chatSettings>) =>
    edit({ chat: { ...chatSettings, ...patch } });
  const hasMedia = appearance.media;
  const alertSettings = layer.alert ?? {
    event: "all" as const,
    confetti: false,
    holdMs: 4000,
  };
  const alignments = [
    { name: "Align left", icon: AlignHorizontalJustifyStart, patch: { x: 0 } },
    {
      name: "Center horizontally",
      icon: AlignHorizontalJustifyCenter,
      patch: { x: (overlay.width - layer.width) / 2 },
    },
    {
      name: "Align right",
      icon: AlignHorizontalJustifyEnd,
      patch: { x: overlay.width - layer.width },
    },
    { name: "Align top", icon: AlignVerticalJustifyStart, patch: { y: 0 } },
    {
      name: "Center vertically",
      icon: AlignVerticalJustifyCenter,
      patch: { y: (overlay.height - layer.height) / 2 },
    },
    {
      name: "Align bottom",
      icon: AlignVerticalJustifyEnd,
      patch: { y: overlay.height - layer.height },
    },
  ];
  return (
    <Fieldset compact xstyle={styles.root} disabled={disabled}>
      <div {...stylex.props(styles.identity)}>
        <div {...stylex.props(styles.nameRow)}>
          <label {...stylex.props(styles.name)}>
            <span {...stylex.props(accessibility.visuallyHidden)}>
              Layer name
            </span>
            <Input
              xstyle={styles.title}
              aria-label="Layer name"
              value={layer.name}
              maxLength={120}
              onChange={(e) => edit({ name: e.target.value })}
            />
          </label>
          {focus && (
            <Button
              type="button"
              size="small"
              title={focus.unavailable ?? "Edit this layer in a larger preview"}
              disabled={!!focus.unavailable || sourceSelecting}
              onClick={focus.open}
            >
              <Maximize2 size={13} aria-hidden="true" /> Focus layer
            </Button>
          )}
        </div>
        <div {...stylex.props(styles.identityMeta)}>
          <span {...stylex.props(styles.kind)}>
            {layer.kind === "obs-source" ? "Capture source" : layer.kind}
          </span>
          <div>
            <Toggle
              type="button"
              variant="quiet"
              size="icon"
              title={layer.visible ? "Hide layer" : "Show layer"}
              aria-label={layer.visible ? "Hide layer" : "Show layer"}
              pressed={!layer.visible}
              onPressedChange={(hidden) => edit({ visible: !hidden })}
            >
              {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
            </Toggle>
            <Toggle
              type="button"
              variant="quiet"
              size="icon"
              title={layer.locked ? "Unlock position" : "Lock position"}
              aria-label={layer.locked ? "Unlock position" : "Lock position"}
              pressed={!!layer.locked}
              disabled={groupLocked}
              onPressedChange={(locked) => edit({ locked })}
            >
              {layer.locked ? (
                <LockKeyhole size={14} />
              ) : (
                <UnlockKeyhole size={14} />
              )}
            </Toggle>
          </div>
        </div>
      </div>
      <LayerStyleEditor
        previewOpen={focus?.active}
        layer={locked ? { ...layer, locked: true } : layer}
        {...styleProps}
      >
        {(layer.kind === "timer" ||
          layer.kind === "supporters" ||
          layer.kind === "counter") && (
          <WidgetProperties layer={layer} accounts={accounts} edit={edit} />
        )}
        {layer.kind === "obs-source" && (
          <Section
            title="Capture source"
            icon={<Monitor size={13} aria-hidden="true" />}
          >
            <Field label="Source" layout="row">
              <Select
                aria-label="Capture source"
                filterLabel={
                  (obs?.sources?.length ?? 0) > 8 ? "Filter sources" : undefined
                }
                disabled={locked || !obs?.connected || sourceSelecting}
                value={layer.obsSource.inputUuid}
                options={[
                  { value: "", label: "Choose source…" },
                  ...(obs?.sources ?? []).map((source) => ({
                    value: source.inputUuid,
                    label: source.inputName,
                  })),
                  ...(layer.obsSource.inputUuid &&
                  !obs?.sources?.some(
                    (source) => source.inputUuid === layer.obsSource.inputUuid,
                  )
                    ? [
                        {
                          value: layer.obsSource.inputUuid,
                          label: `${layer.obsSource.inputName} (unavailable)`,
                        },
                      ]
                    : []),
                ]}
                onValueChange={(inputUuid) => {
                  const source = obs?.sources?.find(
                    (source) => source.inputUuid === inputUuid,
                  );
                  setSourceError("");
                  if (client && inputUuid) {
                    setSourceSelecting(true);
                    void client
                      .request("/api/obs/source-claim", {
                        inputUuid,
                        overlayId: overlay.id,
                        layerId: layer.id,
                      })
                      .then((selected) =>
                        edit({
                          obsSource: {
                            ...layer.obsSource,
                            createdPlacement: undefined,
                            ...selected,
                          },
                        }),
                      )
                      .catch((error: Error) => setSourceError(error.message))
                      .finally(() => setSourceSelecting(false));
                  } else
                    edit({
                      obsSource: {
                        ...layer.obsSource,
                        createdPlacement: undefined,
                        inputUuid,
                        inputName: source?.inputName ?? "",
                      },
                    });
                }}
              />
            </Field>
            {sourceError && (
              <Text as="p" role="alert">
                {sourceError}
              </Text>
            )}
            {(!obs?.connected || styleProps.previewCss) && (
              <Text as="p" tone="muted" size="small">
                {!obs?.connected
                  ? "Retry the production engine to create or choose a source."
                  : "Use Properties outside the preview to create sources or edit shared settings and filters."}
              </Text>
            )}
            {client && (
              <ActionGroup compact>
                <Button
                  size="small"
                  disabled={locked || !obs?.connected || sourceSelecting}
                  onClick={() => {
                    setSourceError("");
                    setCreatingSource(true);
                  }}
                >
                  <Plus size={13} /> Create source…
                </Button>
                {layer.obsSource.inputUuid && (
                  <Button
                    size="small"
                    disabled={locked || !obs?.connected || sourceSelecting}
                    onClick={() => setFilteringSource(true)}
                  >
                    Source filters
                  </Button>
                )}
              </ActionGroup>
            )}
            {client && layer.obsSource.inputUuid && (
              <>
                <Button
                  size="small"
                  disabled={locked || !obs?.connected || sourceSelecting}
                  onClick={() => setConfiguringSource(true)}
                >
                  Configure shared source
                </Button>
                {configuringSource && (
                  <ObsSourceEditor
                    client={client}
                    sourceToEdit={layer.obsSource}
                    disabled={disabled || locked || !obs?.connected}
                    onClose={() => setConfiguringSource(false)}
                  />
                )}
                {filteringSource && (
                  <SourceFiltersEditor
                    client={client}
                    source={layer.obsSource}
                    disabled={disabled || locked || !obs?.connected}
                    onClose={() => setFilteringSource(false)}
                  />
                )}
              </>
            )}
            {creatingSource && client && (
              <ObsSourceEditor
                client={client}
                overlayId={overlay.id}
                layerId={layer.id}
                disabled={disabled || locked || !obs?.connected}
                onClose={() => setCreatingSource(false)}
                onCreated={(source) =>
                  edit({ obsSource: { ...layer.obsSource, ...source } })
                }
              />
            )}
            <Field label="Fit" layout="row">
              <Select
                aria-label="Source fit"
                value={layer.fit ?? "fill"}
                disabled={locked}
                options={[
                  { value: "contain", label: "Fit (keep aspect)" },
                  { value: "cover", label: "Fill (crop to fit)" },
                  { value: "fill", label: "Stretch" },
                ]}
                onValueChange={(value) =>
                  edit({ fit: value as OverlayLayer["fit"] })
                }
              />
            </Field>
            <SourceFramingMap
              layer={layer}
              frame={sourceSize}
              disabled={disabled || locked}
              begin={onGestureStart}
              end={onGestureEnd}
              change={(framing) =>
                edit({ obsSource: { ...layer.obsSource, framing } })
              }
            />
            <Button
              disabled={locked || !layer.obsSource.framing}
              onClick={() =>
                edit({ obsSource: { ...layer.obsSource, framing: undefined } })
              }
            >
              Reset framing
            </Button>
            <div {...stylex.props(styles.numbers)}>
              {(["left", "top", "right", "bottom"] as const).map((edge) => (
                <NumberField
                  key={edge}
                  label={edge[0].toUpperCase() + edge.slice(1)}
                  name={`Crop ${edge} (source pixels)`}
                  value={layer.obsSource.crop[edge]}
                  min={0}
                  max={16384}
                  disabled={locked}
                  change={(value) =>
                    edit({
                      obsSource: {
                        ...layer.obsSource,
                        crop: {
                          ...layer.obsSource.crop,
                          [edge]: Math.round(value),
                        },
                      },
                    })
                  }
                />
              ))}
            </div>
          </Section>
        )}
        {layer.kind === "chat" && (
          <>
            <Section
              title="Live chat"
              icon={<MessageSquare size={13} aria-hidden="true" />}
            >
              <div {...stylex.props(styles.chat)}>
                {chatPlatforms.map((platform) => {
                  const account = accounts.find(
                    (item) => item.provider === platform,
                  );
                  const enabled = chatSettings.platforms.includes(platform);
                  const status =
                    !account || account.status !== "connected"
                      ? "Connect in Connections"
                      : platform === "twitch" &&
                          !account.scopes.includes("user:read:chat")
                        ? "Reconnect to allow chat"
                        : account.events === "waiting"
                          ? "Waiting for a live broadcast"
                          : account.events === "listening"
                            ? "Listening"
                            : (account.eventError ?? "Connecting…");
                  return (
                    <Field
                      layout="row"
                      xstyle={styles.chatSource}
                      label={
                        <>
                          {platform === "youtube"
                            ? "YouTube"
                            : platform === "twitch"
                              ? "Twitch"
                              : "Kick"}
                          <small {...stylex.props(styles.sourceStatus)}>
                            {status}
                          </small>
                        </>
                      }
                      key={platform}
                    >
                      <Checkbox
                        aria-label={`Show ${platform} chat`}
                        checked={enabled}
                        disabled={
                          enabled &&
                          chatSettings.platforms.length === 1 &&
                          !chatSettings.externalSources?.length
                        }
                        onCheckedChange={(nextChecked) =>
                          editChat({
                            platforms: nextChecked
                              ? [...chatSettings.platforms, platform]
                              : chatSettings.platforms.filter(
                                  (item) => item !== platform,
                                ),
                          })
                        }
                      />
                    </Field>
                  );
                })}
                {[
                  ...new Set([
                    ...(chatSettings.externalSources ?? []),
                    ...(metrics?.sources
                      .filter(
                        (source) =>
                          source.enabled &&
                          source.eventDefinitions?.some((d) => d.chatDisplay),
                      )
                      .map((s) => s.id) ?? []),
                  ]),
                ].map((id) => {
                  const selected = chatSettings.externalSources ?? [];
                  return (
                    <Field
                      key={id}
                      layout="row"
                      xstyle={styles.chatSource}
                      label={
                        metrics?.sources.find((s) => s.id === id)?.accountId ||
                        id
                      }
                    >
                      <Checkbox
                        aria-label={`Show external chat from ${id}`}
                        checked={selected.includes(id)}
                        disabled={
                          !chatSettings.platforms.length &&
                          selected.length === 1 &&
                          selected[0] === id
                        }
                        onCheckedChange={(enabled) =>
                          editChat({
                            externalSources: enabled
                              ? [...selected, id]
                              : selected.filter((item) => item !== id),
                          })
                        }
                      />
                    </Field>
                  );
                })}
                <NumberField
                  label="Message limit"
                  value={chatSettings.maxMessages}
                  min={1}
                  max={100}
                  unit=""
                  change={(maxMessages) => editChat({ maxMessages })}
                />
                <NumberField
                  label="Hide after"
                  value={chatSettings.lifetimeSeconds}
                  min={0}
                  max={3600}
                  unit="s"
                  change={(lifetimeSeconds) => editChat({ lifetimeSeconds })}
                />
                <p {...stylex.props(styles.hint)}>
                  0 keeps messages until the limit is reached. Samples appear
                  only in the editor.
                </p>
                <Field layout="row" label={<>Layout</>}>
                  <Select
                    aria-label="Chat layout"
                    value={chatSettings.layout}
                    onValueChange={(selectedValue) =>
                      editChat({
                        layout: selectedValue as typeof chatSettings.layout,
                      })
                    }
                    options={[
                      { value: "inline", label: "Name beside message" },
                      { value: "stacked", label: "Name above message" },
                    ]}
                  />
                </Field>
                <Field layout="row" label={<>Newest messages</>}>
                  <Select
                    aria-label="Newest messages"
                    value={chatSettings.direction}
                    onValueChange={(selectedValue) =>
                      editChat({
                        direction:
                          selectedValue as typeof chatSettings.direction,
                      })
                    }
                    options={[
                      { value: "bottom", label: "At the bottom" },
                      { value: "top", label: "At the top" },
                    ]}
                  />
                </Field>
                <NumberField
                  label="Message gap"
                  value={chatSettings.gap}
                  min={0}
                  max={80}
                  change={(gap) => editChat({ gap })}
                />
                <NumberField
                  label="Frame padding"
                  value={chatSettings.padding}
                  min={0}
                  max={100}
                  change={(padding) => editChat({ padding })}
                />
                <ColorField
                  live={!!styleProps.previewCss}
                  label="Message fill"
                  value={chatSettings.messageBackground}
                  change={(messageBackground) =>
                    editChat({ messageBackground })
                  }
                />
                {(
                  [
                    ["showPlatform", "Platform icons"],
                    ["showBadges", "Author badges"],
                    ["showTimestamp", "Timestamps"],
                    ["useNameColors", "Platform name colors"],
                  ] as const
                ).map(([key, label]) => (
                  <Field key={key} layout="row" label={<>{label}</>}>
                    <Checkbox
                      aria-label={label}

                      checked={chatSettings[key]}
                      onCheckedChange={(nextChecked) =>
                        editChat({ [key]: nextChecked })
                      }
                    />
                  </Field>
                ))}
                <Field layout="row" label={<>New messages</>}>
                  <Select
                    aria-label="Chat scrolling"
                    value={chatSettings.scrollBehavior}
                    onValueChange={(selectedValue) =>
                      editChat({
                        scrollBehavior:
                          selectedValue as typeof chatSettings.scrollBehavior,
                      })
                    }
                    options={[
                      { value: "jump", label: "Jump" },
                      { value: "smooth", label: "Smooth scroll" },
                    ]}
                  />
                </Field>
                {chatSettings.scrollBehavior === "smooth" && (
                  <NumberField
                    label="Scroll duration"
                    value={chatSettings.scrollDurationMs}
                    min={50}
                    max={500}
                    unit="ms"
                    change={(scrollDurationMs) =>
                      editChat({ scrollDurationMs })
                    }
                  />
                )}
                <Field layout="row" label={<>Message entrance</>}>
                  <Select
                    aria-label="Chat message entrance"
                    value={chatSettings.entryAnimation}
                    onValueChange={(selectedValue) =>
                      editChat({
                        entryAnimation:
                          selectedValue as typeof chatSettings.entryAnimation,
                      })
                    }
                    options={[
                      { value: "none", label: "None" },
                      { value: "fade", label: "Fade" },
                      { value: "slide", label: "Slide" },
                    ]}
                  />
                </Field>
              </div>
            </Section>
            <Section
              title="Emotes"
              icon={<Smile size={13} aria-hidden="true" />}
              open={false}
            >
              <div {...stylex.props(styles.chat)}>
                <Field layout="row" label={<>Animated emotes</>}>
                  <Checkbox
                    aria-label="Animated emotes"

                    checked={chatSettings.animatedEmotes}
                    onCheckedChange={(nextChecked) =>
                      editChat({ animatedEmotes: nextChecked })
                    }
                  />
                </Field>
                <NumberField
                  label="Emote size"
                  value={chatSettings.emoteSize}
                  min={12}
                  max={128}
                  change={(emoteSize) => editChat({ emoteSize })}
                />
                {emoteProviders.map((provider) => (
                  <Field
                    layout="row"
                    label={<>{emoteProviderNames[provider]}</>}
                    key={provider}
                  >
                    <Checkbox
                      aria-label={emoteProviderNames[provider]}
                      checked={chatSettings.emoteProviders.includes(provider)}
                      onCheckedChange={(nextChecked) =>
                        editChat({
                          emoteProviders: nextChecked
                            ? [...chatSettings.emoteProviders, provider]
                            : chatSettings.emoteProviders.filter(
                                (item) => item !== provider,
                              ),
                        })
                      }
                    />
                  </Field>
                ))}
                <p {...stylex.props(styles.hint)}>
                  Uses global emotes and the emotes enabled for your channel.
                </p>
              </div>
            </Section>
          </>
        )}
        {layer.kind === "alert" && (
          <Section title="Alert" icon={<Zap size={13} aria-hidden="true" />}>
            {onTestAlert && (
              <DraftAlertTest
                layerId={layer.id}
                key={JSON.stringify([
                  layer.id,
                  alertSettings.event,
                  alertSettings.platform,
                  alertSettings.sourceId,
                  alertSettings.eventType,
                ])}
                overlay={
                  styleProps.previewCss
                    ? { ...overlay, layers: [layer] }
                    : overlay
                }
                settings={alertSettings}
                metrics={metrics}
                onPlay={onTestAlert}
              />
            )}
            <AlertRuleEditor
              accounts={accounts}
              settings={alertSettings}
              metrics={metrics}
              disabled={disabled}
              onChange={(alert) => edit({ alert })}
            />
            <AlertContent
              layer={layer}
              edit={edit}
              metrics={metrics}
              disabled={disabled}
            />
            <NumberField
              label="Hold"
              name="Hold after entrance"
              unit="ms"
              min={500}
              max={20000}
              value={layer.alert?.holdMs ?? 4000}
              change={(holdMs) =>
                edit({
                  alert: {
                    event: layer.alert?.event ?? "all",
                    confetti: layer.alert?.confetti ?? false,
                    ...layer.alert,
                    holdMs,
                  },
                })
              }
            />
            <label {...stylex.props(styles.toggle)}>
              <span>Confetti</span>
              <Checkbox
                aria-label="Confetti after entrance"

                checked={layer.alert?.confetti ?? false}
                onCheckedChange={(nextChecked) => {
                  const motion = layer.motion ?? presets[layer.animation];
                  edit({
                    alert: {
                      event: layer.alert?.event ?? "all",
                      holdMs: layer.alert?.holdMs ?? 4000,
                      ...layer.alert,
                      confetti: nextChecked,
                    },
                    ...(nextChecked
                      ? {
                          opacity: 1,
                          ...(motion
                            ? {
                                animation: "custom",
                                motion: {
                                  ...motion,
                                  iterations: 1,
                                  direction: "normal",
                                  keyframes: motion.keyframes.map((f, i) =>
                                    i === motion.keyframes.length - 1
                                      ? { ...f, opacity: 1 }
                                      : f,
                                  ),
                                },
                              }
                            : {}),
                        }
                      : {}),
                  });
                }}
              />
            </label>
          </Section>
        )}
        {layer.kind === "plugin" && layer.plugin && (
          <Section title="Plugin component">
            <span>
              {layer.plugin.manifest.name} ({layer.plugin.manifest.version})
            </span>
            <span>
              {
                layer.plugin.manifest.components.find(
                  (item) => item.id === layer.plugin?.componentId,
                )?.name
              }
            </span>
            <span>
              Package snapshot saved with this layer. Publish to update your
              output.
            </span>
            {client && (
              <PluginLibrary
                key={layer.id + "-media"}
                client={client}
                overlayId={overlay.id}
                manifest={layer.plugin.manifest}
                componentId={layer.plugin.componentId}
                disabled={disabled || locked}
                apply={(manifest) =>
                  edit({ plugin: { ...layer.plugin!, manifest } })
                }
              />
            )}
            <PluginProperties
              key={layer.id}
              manifest={layer.plugin.manifest}
              componentId={layer.plugin.componentId}
              disabled={disabled || locked}
              apply={(manifest) =>
                edit({ plugin: { ...layer.plugin!, manifest } })
              }
            />
            {client && (
              <PluginUpdate
                key={layer.id}
                client={client}
                manifest={layer.plugin.manifest}
                componentId={layer.plugin.componentId}
                disabled={disabled || locked}
                apply={(manifest) =>
                  edit({ plugin: { ...layer.plugin!, manifest } })
                }
              />
            )}
          </Section>
        )}
        {(layer.kind === "text" || hasMedia) && (
          <Section
            title="Content"
            icon={
              hasMedia ? (
                <Image size={13} aria-hidden="true" />
              ) : (
                <Type size={13} aria-hidden="true" />
              )
            }
          >
            {layer.kind === "text" && (
              <GoalCaption
                layer={layer}
                edit={edit}
                metrics={metrics}
                reviewField={reviewCaption}
              />
            )}
            {hasMedia && (
              <>
                {assets.some((asset) => asset.kind === "image") && (
                  <Field layout="row" label={<>Design asset</>}>
                    <Select
                      aria-label="Image design asset"
                      filterLabel="Filter images"
                      value={managedAssetId(layer.source) ?? ""}
                      onValueChange={(selectedValue) => {
                        fields?.discard();
                        edit({
                          source: selectedValue
                            ? assetSource(selectedValue)
                            : "",
                        });
                      }}
                      options={[
                        { value: "", label: "External URL" },
                        ...(assets
                          .filter((asset) => asset.kind === "image")
                          .map((asset) => ({
                            value: asset.id,
                            label: asset.name,
                          })) ?? []),
                      ]}
                    />
                  </Field>
                )}
                <Field layout="row" label={<>Source</>}>
                  <Input
                    ref={imageUrl}
                    readOnly={!fields}
                    aria-label="Image or GIF URL"
                    aria-invalid={!!sourceInput?.diagnostic}
                    aria-describedby={
                      sourceInput?.diagnostic ? urlErrorId : undefined
                    }
                    type="url"
                    value={
                      sourceInput?.raw ??
                      (managedAssetId(layer.source) ? "" : (layer.source ?? ""))
                    }
                    maxLength={4096}
                    placeholder={
                      managedAssetId(layer.source)
                        ? "Using a design asset"
                        : "https://…"
                    }
                    onChange={(e) => fields?.change("source", e.target.value)}
                    onBlur={() => fields?.finish()}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        fields?.finish();
                      }
                    }}
                  />
                </Field>
                {sourceInput?.diagnostic && (
                  <>
                    <Text
                      id={urlErrorId}
                      role="alert"
                      as="p"
                      tone="danger"
                      size="caption"
                    >
                      {sourceInput.diagnostic}
                    </Text>
                    <Button
                      type="button"
                      variant="quiet"
                      size="small"
                      onClick={fields?.discard}
                    >
                      Discard URL edit
                    </Button>
                  </>
                )}
                <Field layout="row" label={<>Image fit</>}>
                  <Select
                    aria-label="Image fit"
                    value={layer.fit ?? "contain"}
                    onValueChange={(selectedValue) =>
                      edit({ fit: selectedValue as OverlayLayer["fit"] })
                    }
                    options={[
                      ...(["contain", "cover", "fill"].map((v) => ({
                        value: v,
                        label: v[0].toUpperCase() + v.slice(1),
                      })) ?? []),
                    ]}
                  />
                </Field>
              </>
            )}
          </Section>
        )}
        {layer.kind === "progress" && (
          <Section
            title="Goal"
            hint={styleProps.dirty && !disabled ? "Draft only" : undefined}
            icon={<Gauge size={13} aria-hidden="true" />}
          >
            <GoalEditor
              layer={layer}
              edit={edit}
              fields={fields}
              metrics={metrics}
              reviewField={reviewField}
            />
          </Section>
        )}
        {layer.kind === "text" && (
          <Section
            title="Variables & goal"
            icon={<Zap size={13} aria-hidden="true" />}
          >
            <VariableBuilder
              fields={fields}
              reviewField={reviewField && !reviewCaption}
              layer={layer}
              snapshot={metrics}

              disabled={disabled}
            />
            <GoalTarget layer={layer} fields={fields} edit={edit} />
          </Section>
        )}
        <Section
          title="Layout"
          icon={<LayoutGrid size={13} aria-hidden="true" />}
        >
          <div {...stylex.props(styles.numbers)}>
            <NumberField
              label="X"
              name="Position X"
              value={layer.x}
              {...layerLimits.x}
              disabled={locked}
              change={(x) => edit({ x })}
            />
            <NumberField
              label="Y"
              name="Position Y"
              value={layer.y}
              {...layerLimits.y}
              disabled={locked}
              change={(y) => edit({ y })}
            />
            <NumberField
              label="W"
              name="Width"
              value={layer.width}
              {...layerLimits.width}
              disabled={locked}
              change={(width) => edit({ width })}
            />
            <NumberField
              label="H"
              name="Height"
              value={layer.height}
              {...layerLimits.height}
              disabled={locked}
              change={(height) => edit({ height })}
            />
          </div>
          <Fieldset
            xstyle={styles.alignments}

            aria-label="Align layer"
          >
            {alignments.map(({ name, icon: Icon, patch }) => (
              <Button
                key={name}
                type="button"
                size="small"
                variant="quiet"
                aria-label={name}
                title={name}
                disabled={locked}
                onClick={() => edit(patch)}
              >
                <Icon size={14} />
              </Button>
            ))}
          </Fieldset>
        </Section>
        {layer.kind !== "obs-source" && (
          <>
            <Section
              title="Appearance"
              icon={<Paintbrush size={13} aria-hidden="true" />}
            >
              {appearance.color && (
                <ColorField
                  live={!!styleProps.previewCss}
                  label={
                    appearance.color === "border-color" ? "Border" : "Color"
                  }
                  value={layer.color}
                  change={(color) => edit({ color })}
                />
              )}
              {layer.kind === "alert" && (
                <Field layout="row" label={<>Hard shadow</>}>
                  <Checkbox
                    aria-label="Hard shadow"
                    checked={layer.captionShadow ?? false}
                    onCheckedChange={(captionShadow) => edit({ captionShadow })}
                  />
                </Field>
              )}
              {layer.kind === "alert" && (
                <Field layout="row" label={<>Background</>}>
                  <Select
                    aria-label="Alert background"
                    value={
                      layer.fill === "transparent" ? "transparent" : "color"
                    }
                    onValueChange={(selectedValue) =>
                      edit({
                        fill:
                          selectedValue === "transparent"
                            ? "transparent"
                            : "#18181b",
                      })
                    }
                    options={[
                      { value: "transparent", label: "Transparent" },
                      { value: "color", label: "Solid color" },
                    ]}
                  />
                </Field>
              )}
              {appearance.fill &&
                (layer.kind !== "alert" || layer.fill !== "transparent") && (
                  <ColorField
                    live={!!styleProps.previewCss}
                    label="Fill"
                    value={layer.fill}
                    change={(fill) => edit({ fill })}
                  />
                )}
              {hasText && (
                <>
                  {assets.some((asset) => asset.kind === "font") && (
                    <Field layout="row" label={<>Font</>}>
                      <Select
                        aria-label="Design font"
                        filterLabel="Filter fonts"
                        value={layer.fontAsset ?? ""}
                        onValueChange={(selectedValue) =>
                          edit({ fontAsset: selectedValue || undefined })
                        }
                        options={[
                          { value: "", label: "Default" },
                          ...(assets
                            .filter((asset) => asset.kind === "font")
                            .map((asset) => ({
                              value: asset.id,
                              label: asset.name,
                            })) ?? []),
                        ]}
                      />
                    </Field>
                  )}
                  <NumberField
                    label="Font size"
                    value={layer.fontSize}
                    {...layerLimits.fontSize}
                    change={(fontSize) => edit({ fontSize })}
                  />
                </>
              )}
              {appearance.radius && (
                <NumberField
                  label="Radius"
                  value={layer.radius}
                  {...layerLimits.radius}
                  change={(radius) => edit({ radius })}
                />
              )}
              <div {...stylex.props(styles.row)}>
                <span>Opacity</span>
                <div {...stylex.props(styles.opacity)}>
                  <Slider
                    aria-label="Opacity"
                    min={0}
                    max={1}
                    step={0.01}
                    value={layer.opacity}
                    disabled={layer.alert?.confetti}
                    onValueChange={(opacity) => edit({ opacity })}
                  />
                  <Input
                    xstyle={styles.percent}
                    aria-label="Opacity percent"
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(layer.opacity * 100)}
                    disabled={layer.alert?.confetti}
                    onChange={(e) => {
                      if (Number.isFinite(e.target.valueAsNumber))
                        edit({
                          opacity:
                            Math.max(0, Math.min(100, e.target.valueAsNumber)) /
                            100,
                        });
                    }}
                  />
                  <small>%</small>
                </div>
              </div>
            </Section>
            <Section
              title="Animation"
              icon={<Play size={13} aria-hidden="true" />}
              hint={
                layer.animation === "none"
                  ? "None"
                  : layer.animation === "custom"
                    ? "Custom"
                    : layer.animation
              }
              open={false}
            >
              <MotionControls layer={layer} edit={edit} />
            </Section>
          </>
        )}
      </LayerStyleEditor>
      <Section
        title="Arrange"
        icon={<Layers size={13} aria-hidden="true" />}
        open={false}
      >
        <div {...stylex.props(styles.order)}>
          <Button type="button" onClick={() => reorder("back")}>
            Send to back
          </Button>
          <Button type="button" onClick={() => reorder("front")}>
            Bring to front
          </Button>
        </div>
      </Section>
      {duplicate && remove && (
        <div {...stylex.props(styles.actions)}>
          <Button
            type="button"
            disabled={overlay.layers.length >= layerLimits.count}
            onClick={duplicate}
          >
            <Copy size={13} />
            Duplicate
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={locked}
            onClick={remove}
          >
            <Trash2 size={13} />
            Delete
          </Button>
        </div>
      )}
    </Fieldset>
  );
}

const styles = stylex.create({
  root: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    marginBlock: 0,
    marginInline: 0,
    paddingBlock: 0,
    paddingInline: 0,
    borderWidth: 0,
    fontSize: type.label,
  },
  identity: { paddingBottom: space.md },
  nameRow: { display: "flex", alignItems: "center", gap: space.sm },
  name: { flex: 1, minWidth: 0 },
  identityMeta: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 26,
  },
  kind: {
    color: colors["--muted"],
    fontSize: type.caption,
    textTransform: "capitalize",
  },
  title: {
    position: "relative",
    left: -6,
    width: "calc(100% + 6px)",
    paddingLeft: space.sm,
    fontSize: type.title,
    fontWeight: 600,
  },
  numbers: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "4px 8px",
  },
  alignments: {
    display: "grid",
    gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
    gap: 3,
  },
  row: {
    display: "grid",
    gridTemplateColumns: "66px minmax(0, 1fr)",
    alignItems: "center",
    gap: 8,
    minHeight: 28,
    color: colors["--muted"],
  },
  percent: { width: 42, flexShrink: 0, paddingInline: 0, textAlign: "right" },
  opacity: { display: "flex", alignItems: "center", gap: 3, minWidth: 0 },
  toggle: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 28,
  },
  order: { display: "flex", alignItems: "center", gap: space.sm },
  actions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  chat: { display: "flex", flexDirection: "column", gap: space.sm },
  chatSource: { gridTemplateColumns: "minmax(0, 1fr) auto" },
  sourceStatus: { display: "block", lineHeight: 1.4, color: colors["--muted"] },
  hint: {
    color: colors["--muted"],
    fontSize: type.label,
    marginBlock: 0,
    marginInline: 0,
    lineHeight: 1.5,
  },
});
