import * as stylex from "@stylexjs/stylex";
import { useState } from "react";
import { Bell, CircleCheck, CircleMinus, Eye, Play } from "lucide-react";
import {
  alertCatalog,
  alertEventLabel,
  alertFields,
  alertPlatforms,
  alertsForPlatform,
  alertTestActivity,
  sampleAlertActivity,
  type Activity,
  type AlertFilter,
  type AlertSettings,
  type MetricsSnapshot,
  type MetricValue,
  type Overlay,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { Fieldset } from "../ui/Fieldset";
import {
  Popover,
  PopoverTrigger,
  PopoverPanel,
  PopoverFooter,
} from "../ui/Popover";
import { Section } from "../ui/Section";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";
import { AlertPicker } from "./AlertPicker";
import { AlertSampleValues } from "./AlertSampleValues";
import { draftAlertResults, type DraftAlertPlayback } from "./draft-alert";

export function DraftAlertTest({
  overlay,
  layerId,
  settings,
  metrics,
  onPlay,
}: {
  overlay: Overlay;
  layerId: string;
  settings: AlertSettings;
  metrics?: MetricsSnapshot;
  onPlay: (playback: DraftAlertPlayback) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [trigger, setTrigger] = useState<AlertFilter | null>(null);
  const [values, setValues] = useState<Record<string, MetricValue>>({});
  const rule = trigger ?? settings;
  const platform =
    rule.platform ??
    metrics?.sources.find((source) => source.id === rule.sourceId)?.kind;
  const event = rule.event === "all" ? "subscription" : rule.event;
  const selection = { ...rule, event, platform };
  const defaults = sampleAlertActivity(selection);
  const concrete = { ...selection, platform: defaults.platform };
  const isBits = event === "cheer" && concrete.platform === "twitch";
  const amount = values.quantity ?? defaults.quantity;
  const amountError =
    isBits &&
    (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0)
      ? "Enter a whole number of Bits, zero or more."
      : undefined;
  let sample: Activity | undefined;
  let error = "";
  try {
    if (open && !amountError) {
      if (
        concrete.platform &&
        event !== "custom" &&
        !alertsForPlatform(concrete.platform).includes(event)
      ) {
        throw new Error("Choose a source that supports this event.");
      }
      sample = alertTestActivity(concrete, values, metrics);
      if (event === "threshold") {
        sample = {
          ...sample,
          targetOverlayId: overlay.id,
          targetLayerId: layerId,
        };
      }
    }
  } catch (reason) {
    error = (reason as Error).message;
  }
  const result = sample && draftAlertResults(overlay, sample);
  const count = result?.playback.layerIds.size ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button type="button" size="small" />}>
        <Bell size={13} /> Test in draft
      </PopoverTrigger>
      <PopoverPanel title="Test in draft" width={400}>
        <Fieldset compact xstyle={styles.body}>
          <div {...stylex.props(styles.row)}>
            <strong>{alertEventLabel(event, concrete.platform)}</strong>
            {concrete.platform && (
              <Text size="small" tone="muted">
                {alertPlatforms[concrete.platform]}
                {concrete.sourceId && ` / ${concrete.sourceId}`}
              </Text>
            )}
            <Text
              size="small"
              title="This test stays in Studio."
              xstyle={styles.offAir}
            >
              <Eye size={13} /> Off air
            </Text>
          </div>
          {isBits && (
            <Field label="Amount" layout="row" error={amountError}>
              <Input
                type="number"
                min={0}
                step={1}
                value={String(amount ?? "")}
                onChange={({ target }) =>
                  setValues({
                    ...values,
                    quantity: target.value === "" ? "" : target.valueAsNumber,
                  })
                }
              />
            </Field>
          )}
          <Section
            title="Sample values"
            expanded={expanded}
            onExpandedChange={setExpanded}
          >
            {open && expanded && (
              <>
                {settings.event !== "threshold" && (
                  <AlertPicker
                    label="Sample trigger"
                    settings={concrete}
                    catalog={alertCatalog(metrics).filter(
                      (item) => item.platform && item.event !== "all",
                    )}
                    onChange={(definition) => {
                      setTrigger({
                        event: definition.event,
                        platform: definition.platform,
                        sourceId: definition.sourceId,
                        eventType: definition.eventType,
                      });
                      setValues({});
                    }}
                  />
                )}
                <AlertSampleValues
                  settings={concrete}
                  metrics={metrics}
                  fields={alertFields(concrete, metrics).filter(
                    (field) => !isBits || field.name !== "quantity",
                  )}
                  sample={sample ?? defaults}
                  values={values}
                  onChange={setValues}
                  includeTier
                />
              </>
            )}
          </Section>
          {error && (
            <Text role="alert" tone="danger">
              {error}
            </Text>
          )}
          {result && (
            <ul
              aria-label="Draft alert layers"
              {...stylex.props(styles.results)}
            >
              {result.rows.map(({ id, name, reason }) => (
                <li key={id} {...stylex.props(styles.result)}>
                  {reason ? (
                    <CircleMinus size={14} {...stylex.props(styles.warning)} />
                  ) : (
                    <CircleCheck size={14} {...stylex.props(styles.success)} />
                  )}
                  <strong>{name}</strong>
                  <Text
                    size="small"
                    tone={reason ? "warning" : "default"}
                    xstyle={[styles.reason, !reason && styles.success]}
                  >
                    {reason ?? "Plays"}
                  </Text>
                </li>
              ))}
            </ul>
          )}
        </Fieldset>
        <PopoverFooter spread>
          <Text as="output" size="small" tone="muted" xstyle={styles.status}>
            {result
              ? `${count} of ${result.rows.length} ${result.rows.length === 1 ? "layer" : "layers"} will play`
              : "Check sample values"}
          </Text>
          <Button
            type="button"
            size="small"
            variant="primary"
            disabled={!count}
            onClick={() => {
              if (!result || !count) return;
              onPlay(result.playback);
              setOpen(false);
            }}
          >
            <Play size={13} /> {count > 1 ? "Play matches" : "Play match"}
          </Button>
        </PopoverFooter>
      </PopoverPanel>
    </Popover>
  );
}

const styles = stylex.create({
  body: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: space.md,
    overflowY: "auto",
    overscrollBehavior: "contain",
    minHeight: 0,
    minWidth: 0,
    paddingBlock: space.lg,
    paddingInline: space.lg,
    borderWidth: 0,
    marginInline: 0,
    overflowWrap: "anywhere",
  },
  row: {
    display: "flex",
    gap: space.sm,
    alignItems: "center",
    flexWrap: "wrap",
  },
  offAir: {
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    marginLeft: "auto",
    color: colors["--accent"],
  },
  results: {
    display: "grid",
    gap: space.md,
    paddingInline: 0,
    paddingBlock: 0,
    marginBlock: 0,
    marginInline: 0,
    listStyleType: "none",
  },
  result: {
    display: "grid",
    gridTemplateColumns: "14px minmax(0, 1fr) minmax(0, 1.3fr)",
    alignItems: "center",
    gap: space.sm,
  },
  reason: { textAlign: "right" },
  success: { color: colors["--success"] },
  warning: { color: colors["--warning"] },
  status: { alignSelf: "center" },
});
