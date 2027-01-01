import {
  type LayerStylePatch,
  type LayerMotion,
  type OverlayLayer,
} from "@stream3/contracts";
import postcss, {
  type Container,
  type Node,
  type Declaration,
  type Rule,
} from "postcss";
import { frame, presets } from "./model";

// This vocabulary drives both the parser and completion/reference UI.
export const motionVocabulary = {
  "animation-name": ["motion", "none"],
  "animation-duration": ["1200ms", "1s"],
  "animation-delay": ["0ms", "1s"],
  "animation-iteration-count": ["1", "2", "infinite"],
  "animation-timing-function": [
    "linear",
    "ease",
    "ease-in",
    "ease-out",
    "ease-in-out",
  ],
  "animation-direction": ["normal", "reverse", "alternate"],
  "animation-fill-mode": ["both"],
} as const;
export const frameVocabulary = {
  transform: ["translate(0px, 0px) rotate(0deg) scale(1)", "none"],
  opacity: ["0", "0.5", "1"],
} as const;
export class MotionCssError extends Error {
  constructor(
    message: string,
    public from = 0,
    public to = 1,
  ) {
    super(message);
  }
}
function fail(message: string, node?: Node): never {
  const start = node?.source?.start?.offset ?? 0;
  const decl = node?.type === "decl" ? (node as Declaration) : undefined;
  const from = decl
    ? start + decl.prop.length + (decl.raws.between ?? ": ").length
    : start;
  const to = decl
    ? from + decl.value.length
    : node?.type === "rule"
      ? start + (node as Rule).selector.length
      : (node?.source?.end?.offset ?? 0) + 1;
  throw new MotionCssError(message, from, to);
}
function declaration(node: Container, property: string) {
  return node.nodes?.find(
    (n): n is Declaration => n.type === "decl" && n.prop === property,
  );
}
function declarations(node: Container, vocabulary: object) {
  const result: Record<string, string> = {};
  for (const n of node.nodes ?? []) {
    if (n.type === "comment") continue;
    if (n.type !== "decl") fail("Only declarations are allowed here", n);
    if (!Object.hasOwn(vocabulary, n.prop))
      throw new MotionCssError(
        `Unsupported property: ${n.prop}`,
        n.source?.start?.offset ?? 0,
        (n.source?.start?.offset ?? 0) + n.prop.length,
      );
    if (n.important) fail("!important is not supported", n);
    if (Object.hasOwn(result, n.prop)) fail(`Duplicate property: ${n.prop}`, n);
    result[n.prop] = n.value;
  }
  return result;
}
const number = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
function numeric(
  value: string,
  min: number,
  max: number,
  label: string,
  node?: Node,
) {
  if (
    !new RegExp(`^${number}$`).test(value) ||
    !Number.isFinite(+value) ||
    +value < min ||
    +value > max
  )
    fail(`${label} must be between ${min} and ${max}`, node);
  return +value;
}
function time(value: string, min: number, node?: Node) {
  const match = value.match(new RegExp(`^(${number})(ms|s)$`));
  if (!match) fail("Time requires ms or s units", node);
  const ms = +match[1] * (match[2] === "s" ? 1000 : 1);
  if (ms < min || ms > 600000) fail(`Time must be ${min}–600000ms`, node);
  return ms;
}
export function parseMotionCss(
  source: string,
  layer?: OverlayLayer,
  parsedRoot?: Container,
): LayerStylePatch {
  if (source.length > 32000)
    fail("Animation CSS is limited to 32,000 characters");
  const root = parsedRoot ?? postcss.parse(source);
  let rule: Container | undefined, frames: Container | undefined;
  for (const node of root.nodes ?? []) {
    if (node.type === "comment") continue;
    if (node.type === "rule" && node.selector === ".layer" && !rule)
      rule = node;
    else if (
      node.type === "atrule" &&
      node.name === "keyframes" &&
      node.params === "motion" &&
      !frames
    )
      frames = node;
    else fail("Use one .layer rule and one @keyframes motion block only", node);
  }
  if (!rule) fail("Add a .layer rule");
  const d = declarations(rule, motionVocabulary);
  if (d["animation-name"] === "none") {
    if (Object.keys(d).length !== 1 || frames)
      fail("For no animation use only .layer { animation-name: none; }");
    return { animation: "none", motion: undefined };
  }
  for (const name of Object.keys(motionVocabulary))
    if (!d[name]) fail(`Missing ${name}`, rule);
  for (const name of [
    "animation-name",
    "animation-timing-function",
    "animation-direction",
    "animation-fill-mode",
  ] as const)
    if (!(motionVocabulary[name] as readonly string[]).includes(d[name]))
      fail(`Unsupported ${name}: ${d[name]}`, declaration(rule, name));
  if (!frames) fail("Add @keyframes motion");
  const iterations =
    d["animation-iteration-count"] === "infinite"
      ? 0
      : numeric(
          d["animation-iteration-count"],
          1,
          1000,
          "Iterations",
          declaration(rule, "animation-iteration-count"),
        );
  if (!Number.isInteger(iterations))
    fail(
      "Iterations must be a whole number or infinite",
      declaration(rule, "animation-iteration-count"),
    );
  const keyframes: LayerMotion["keyframes"][number][] = [];
  for (const node of frames.nodes ?? []) {
    if (node.type === "comment") continue;
    if (node.type !== "rule") fail("Only keyframe rules are allowed", node);
    const offset =
      node.selector === "from"
        ? 0
        : node.selector === "to"
          ? 1
          : node.selector.endsWith("%")
            ? numeric(node.selector.slice(0, -1), 0, 100, "Offset", node) / 100
            : fail("Use from, to, or a percentage", node);
    const values = declarations(node, frameVocabulary);
    // Explicit values avoid CSS inheritance/interpolation semantics that the visual model cannot represent.
    if (!values.transform || values.opacity === undefined)
      fail("Each frame needs transform and opacity", node);
    const f = frame(offset, {
      opacity: numeric(
        values.opacity,
        0,
        1,
        "Opacity",
        declaration(node, "opacity"),
      ),
    });
    const transform = declaration(node, "transform");
    if (values.transform !== "none") {
      const match = values.transform.match(
        new RegExp(
          `^translate\\(\\s*(${number})px\\s*,\\s*(${number})px\\s*\\)\\s+rotate\\(\\s*(${number})deg\\s*\\)\\s+scale\\(\\s*(${number})\\s*\\)$`,
        ),
      );
      if (!match)
        fail(
          "Use translate(Xpx, Ypx) rotate(Ndeg) scale(N), in that order, or none",
          transform,
        );
      f.x = numeric(match[1], -3840, 3840, "X", transform);
      f.y = numeric(match[2], -2160, 2160, "Y", transform);
      f.rotate = numeric(match[3], -36000, 36000, "Rotation", transform);
      f.scale = numeric(match[4], 0, 10, "Scale", transform);
    }
    keyframes.push(f);
  }
  keyframes.sort((a, b) => a.offset - b.offset);
  if (
    keyframes.length < 2 ||
    keyframes.length > 32 ||
    keyframes[0].offset !== 0 ||
    keyframes.at(-1)?.offset !== 1
  )
    fail("Use 2–32 frames, including 0% and 100%", frames);
  if (keyframes.some((f, i) => i > 0 && f.offset === keyframes[i - 1].offset))
    fail("Keyframe offsets must be unique", frames);
  const motion: LayerMotion = {
    duration: time(
      d["animation-duration"],
      16,
      declaration(rule, "animation-duration"),
    ),
    delay: time(d["animation-delay"], 0, declaration(rule, "animation-delay")),
    iterations,
    easing: d["animation-timing-function"] as LayerMotion["easing"],
    direction: d["animation-direction"] as LayerMotion["direction"],
    keyframes,
  };
  if (
    layer?.alert?.confetti &&
    (layer.opacity !== 1 ||
      iterations !== 1 ||
      motion.direction !== "normal" ||
      keyframes.at(-1)?.opacity !== 1)
  )
    fail(
      "Confetti requires one normal iteration, layer opacity 1, and final frame opacity 1",
    );
  return { animation: "custom", motion };
}
export function motionToCss(layer: OverlayLayer): string {
  const m = layer.motion ?? presets[layer.animation];
  if (layer.animation === "none" || !m)
    return ".layer {\n  animation-name: none;\n}";
  return `.layer {\n  animation-name: motion;\n  animation-duration: ${m.duration}ms;\n  animation-delay: ${m.delay}ms;\n  animation-iteration-count: ${m.iterations || "infinite"};\n  animation-timing-function: ${m.easing};\n  animation-direction: ${m.direction};\n  animation-fill-mode: both;\n}\n\n@keyframes motion {\n${m.keyframes.map((f) => `  ${f.offset * 100}% {\n    transform: translate(${f.x}px, ${f.y}px) rotate(${f.rotate}deg) scale(${f.scale});\n    opacity: ${f.opacity};\n  }`).join("\n")}\n}`;
}

export function cssSuggestions(
  before: string,
  layerVocabulary: Record<string, readonly string[]> = motionVocabulary,
) {
  const clean = before.replace(/\/\*[\s\S]*?\*\//g, "");
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === "{") {
      stack.push(clean.slice(start, i).trim());
      start = i + 1;
    }
    if (clean[i] === "}") {
      stack.pop();
      start = i + 1;
    }
    if (clean[i] === ";") start = i + 1;
  }
  if (!stack.length) return [".layer", "@keyframes motion"];
  if (stack.length === 1 && stack[0].startsWith("@keyframes"))
    return ["from", "to", "0%", "25%", "50%", "75%", "100%"];
  const vocabulary: Record<string, readonly string[]> =
    stack.length > 1 ? frameVocabulary : layerVocabulary;
  const statement = clean.slice(start);
  const colon = statement.indexOf(":");
  return colon < 0
    ? Object.keys(vocabulary).map((k) => `${k}: `)
    : [...(vocabulary[statement.slice(0, colon).trim()] ?? [])];
}
