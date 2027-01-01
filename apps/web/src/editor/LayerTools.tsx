import {
  type LayerPatch,
  type OverlayLayer,
  type LayerMotion,
} from "@stream3/contracts";
import { Fieldset } from "../ui/Fieldset";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { NumberField } from "../ui/NumberField";
import { Section } from "../ui/Section";
import * as stylex from "@stylexjs/stylex";
import { colors, space, type } from "../ui/tokens.stylex";
import { presets, frame } from "./model";
export function MotionControls({
  layer,
  edit,
}: {
  layer: OverlayLayer;
  edit: (patch: LayerPatch) => void;
}) {
  const motion = layer.motion ?? presets[layer.animation];
  const update = (patch: Partial<LayerMotion>) =>
    edit({ motion: { ...motion, ...patch } });
  return (
    <>
      <Field layout="row" label="Preset">
        <Select
          value={layer.animation}
          aria-label="Animation preset"
          onValueChange={(selectedValue) => {
            const preset = presets[selectedValue];
            edit({
              animation: selectedValue as OverlayLayer["animation"],
              motion:
                layer.alert?.confetti && preset
                  ? {
                      ...preset,
                      iterations: 1,
                      direction: "normal",
                      keyframes: preset.keyframes.map((f, i) =>
                        i === preset.keyframes.length - 1
                          ? { ...f, opacity: 1 }
                          : f,
                      ),
                    }
                  : preset,
            });
          }}
          options={[
            { value: "none", label: "None" },
            ...(Object.keys(presets).map((p) => ({
              value: p,
              label:
                p === "custom"
                  ? "Custom keyframes"
                  : p[0].toUpperCase() + p.slice(1),
            })) ?? []),
          ]}
        />
      </Field>
      {motion && layer.animation !== "none" && (
        <>
          <div {...stylex.props(styles.grid)}>
            {(["duration", "delay", "iterations"] as const).map((k) => (
              <NumberField
                key={k}
                label={
                  k === "iterations"
                    ? "Repeats"
                    : k === "duration"
                      ? "Duration"
                      : "Delay"
                }
                unit={k === "iterations" ? "" : "ms"}
                min={k === "duration" ? 16 : 0}
                max={k === "iterations" ? 1000 : 600000}
                step={1}
                value={motion[k]}
                disabled={k === "iterations" && layer.alert?.confetti}
                title={k === "iterations" ? "0 repeats forever" : undefined}
                change={(value) => update({ [k]: Math.round(value) })}
              />
            ))}
          </div>
          <Field layout="row" label="Easing">
            <Select
              value={motion.easing}
              onValueChange={(selectedValue) =>
                update({ easing: selectedValue as LayerMotion["easing"] })
              }
              options={[
                ...([
                  "linear",
                  "ease",
                  "ease-in",
                  "ease-out",
                  "ease-in-out",
                ].map((v) => ({ value: v, label: v })) ?? []),
              ]}
            />
          </Field>
          <Field layout="row" label="Direction">
            <Select
              value={motion.direction}
              disabled={layer.alert?.confetti}
              onValueChange={(selectedValue) =>
                update({
                  direction: selectedValue as LayerMotion["direction"],
                })
              }
              options={[
                ...(["normal", "reverse", "alternate"].map((v) => ({
                  value: v,
                  label: v,
                })) ?? []),
              ]}
            />
          </Field>
          <Section
            title="Keyframes"
            hint={String(motion.keyframes.length)}
            open={false}
          >
            <Text as="p" tone="muted" size="small">
              Offsets run from 0 to 1. Transforms are relative to the layer.
            </Text>
            {motion.keyframes.map((f, index) => (
              <Fieldset xstyle={styles.frame} key={index}>
                <legend {...stylex.props(styles.legend)}>
                  Frame {index + 1}
                </legend>
                <div {...stylex.props(styles.grid)}>
                  {(
                    ["offset", "x", "y", "scale", "rotate", "opacity"] as const
                  ).map((k) => (
                    <NumberField
                      key={k}
                      label={k}
                      unit={
                        ["x", "y"].includes(k)
                          ? "px"
                          : k === "rotate"
                            ? "°"
                            : ""
                      }
                      min={
                        {
                          offset: 0,
                          x: -3840,
                          y: -2160,
                          scale: 0,
                          rotate: -36000,
                          opacity: 0,
                        }[k]
                      }
                      max={
                        {
                          offset: 1,
                          x: 3840,
                          y: 2160,
                          scale: 10,
                          rotate: 36000,
                          opacity: 1,
                        }[k]
                      }
                      name={`Frame ${index + 1} ${k}`}
                      step={
                        ["offset", "scale", "opacity"].includes(k) ? 0.05 : 1
                      }
                      value={f[k]}
                      disabled={
                        (k === "offset" &&
                          (index === 0 ||
                            index === motion.keyframes.length - 1)) ||
                        (k === "opacity" &&
                          !!layer.alert?.confetti &&
                          index === motion.keyframes.length - 1)
                      }
                      change={(value) => {
                        const limits = {
                          offset: [0, 1],
                          x: [-3840, 3840],
                          y: [-2160, 2160],
                          scale: [0, 10],
                          rotate: [-36000, 36000],
                          opacity: [0, 1],
                        }[k];
                        if (
                          value < limits[0] ||
                          value > limits[1] ||
                          (k === "offset" &&
                            (value <= motion.keyframes[index - 1].offset ||
                              value >= motion.keyframes[index + 1].offset))
                        )
                          return;
                        edit({
                          animation: "custom",
                          motion: {
                            ...motion,
                            keyframes: motion.keyframes.map((v, i) =>
                              i === index ? { ...v, [k]: value } : v,
                            ),
                          },
                        });
                      }}
                    />
                  ))}
                </div>
                {index > 0 && index < motion.keyframes.length - 1 && (
                  <Button
                    type="button"
                    onClick={() =>
                      update({
                        keyframes: motion.keyframes.filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                  >
                    Remove frame
                  </Button>
                )}
              </Fieldset>
            ))}
            <Button
              type="button"
              disabled={motion.keyframes.length >= 32}
              onClick={() => {
                let at = 0;
                for (let i = 0; i < motion.keyframes.length - 1; i++)
                  if (
                    motion.keyframes[i + 1].offset -
                      motion.keyframes[i].offset >
                    motion.keyframes[at + 1].offset -
                      motion.keyframes[at].offset
                  )
                    at = i;
                const frames = [...motion.keyframes];
                frames.splice(
                  at + 1,
                  0,
                  frame((frames[at].offset + frames[at + 1].offset) / 2),
                );
                edit({
                  animation: "custom",
                  motion: { ...motion, keyframes: frames },
                });
              }}
            >
              Add keyframe
            </Button>
          </Section>
        </>
      )}
    </>
  );
}

const styles = stylex.create({
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: space.xs,
  },
  frame: {
    minWidth: 0,
    paddingBlock: space.sm,
    paddingInline: space.sm,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 6,
  },
  legend: {
    paddingInline: space.xs,
    fontSize: type.caption,
    color: colors["--muted"],
  },
});
