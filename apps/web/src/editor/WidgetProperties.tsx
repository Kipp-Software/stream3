import {
  type AccountConnection,
  type LayerOf,
  type LayerPatch,
  platformNames,
  widgetLimits,
} from "@stream3/contracts";
import { Heart, Hash, Timer } from "lucide-react";
import { Field, Input } from "../ui/Field";
import { NumberField } from "../ui/NumberField";
import { Section } from "../ui/Section";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";

export function WidgetProperties({
  layer,
  accounts,
  edit,
}: {
  layer: LayerOf<"supporters" | "timer" | "counter">;
  accounts: readonly AccountConnection[];
  edit: (patch: LayerPatch) => void;
}) {
  if (layer.kind === "supporters") {
    const { account, display } = layer.supporters;
    const selected = account ? `${account.provider}:${account.id}` : "";
    const available = accounts.flatMap((a) =>
      a.accountId
        ? [
            {
              value: `${a.provider}:${a.accountId}`,
              label: `${platformNames[a.provider]} / ${a.displayName || a.accountId}`,
              account: { provider: a.provider, id: a.accountId },
            },
          ]
        : [],
    );
    return (
      <Section title="Supporters" icon={<Heart size={13} aria-hidden="true" />}>
        <Field label="Show" layout="row">
          <Select
            aria-label="Supporter display"
            value={display}
            options={[
              { value: "latest", label: "Latest supporter" },
              { value: "recent", label: "Last 5 events" },
            ]}
            onValueChange={(value) =>
              edit({
                supporters: {
                  ...layer.supporters,
                  display: value === "latest" ? "latest" : "recent",
                },
              })
            }
          />
        </Field>
        <Field label="Account" layout="row">
          <Select
            aria-label="Supporter account"
            value={selected}
            options={[
              { value: "", label: "All accounts" },
              ...available,
              ...(account && !available.some((a) => a.value === selected)
                ? [
                    {
                      value: selected,
                      label: `${platformNames[account.provider]} (unavailable)`,
                      disabled: true,
                    },
                  ]
                : []),
            ]}
            onValueChange={(value) =>
              edit({
                supporters: {
                  display,
                  account: available.find((a) => a.value === value)?.account,
                },
              })
            }
          />
        </Field>
        <Field label="When empty">
          <Input
            aria-label="When empty"
            maxLength={120}
            placeholder="Leave blank to hide"
            value={layer.text}
            onChange={(e) => edit({ text: e.target.value })}
          />
        </Field>
        <Text tone="muted" size="small">
          The canvas shows sample data. Published overlays show public support
          events only.
        </Text>
      </Section>
    );
  }
  if (layer.kind === "counter") {
    const { initial, step } = layer.counter;
    return (
      <Section title="Counter" icon={<Hash size={13} aria-hidden="true" />}>
        <Field label="Label" layout="row">
          <Input
            aria-label="Counter label"
            value={layer.text}
            maxLength={120}
            onChange={(e) => edit({ text: e.target.value })}
          />
        </Field>
        <NumberField
          label="Start at"
          value={initial}
          min={-widgetLimits.count}
          max={widgetLimits.count}
          step={1}
          unit=""
          change={(initial) =>
            edit({ counter: { initial: Math.round(initial), step } })
          }
        />
        <NumberField
          label="Step"
          value={step}
          min={1}
          max={widgetLimits.step}
          step={1}
          unit=""
          change={(step) =>
            edit({ counter: { initial, step: Math.round(step) } })
          }
        />
        <Text tone="muted" size="small">
          Use Live → Overlay controls to change the published count across
          scenes. Reset applies a new starting value.
        </Text>
      </Section>
    );
  }
  const { minutes, perSubscription } = layer.timer;
  return (
    <Section title="Countdown" icon={<Timer size={13} aria-hidden="true" />}>
      <Field label="Label" layout="row">
        <Input
          aria-label="Countdown label"
          value={layer.text}
          maxLength={120}
          onChange={(e) => edit({ text: e.target.value })}
        />
      </Field>
      <NumberField
        label="Duration"
        min={1}
        max={widgetLimits.minutes}
        step={1}
        value={minutes}
        unit="min"
        change={(minutes) =>
          edit({ timer: { minutes: Math.round(minutes), perSubscription } })
        }
      />
      <NumberField
        label="Per subscription"
        min={0}
        max={widgetLimits.bonus}
        step={1}
        unit="sec"
        value={perSubscription}
        change={(perSubscription) =>
          edit({
            timer: { minutes, perSubscription: Math.round(perSubscription) },
          })
        }
      />
      <Text tone="muted" size="small">
        {perSubscription
          ? `Each new, renewed or gifted subscription adds ${perSubscription} s while the clock runs.`
          : "Set a bonus above zero for a subathon."}
      </Text>
      <Text tone="muted" size="small">
        Start and pause in Live → Overlay controls. Reset applies a new duration
        across scenes.
      </Text>
    </Section>
  );
}
