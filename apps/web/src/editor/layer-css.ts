import { layerAppearance } from "./layer-appearance";
import {
  layerLimits,
  type LayerStylePatch,
  type OverlayLayer,
} from "@stream3/contracts";
import postcss, { type Declaration } from "postcss";
import {
  cssSuggestions,
  MotionCssError,
  motionToCss,
  motionVocabulary,
  parseMotionCss,
} from "./motion-css";

export const styleVocabulary = {
  left: ["0px", "100px"],
  top: ["0px", "100px"],
  width: ["200px", "400px"],
  height: ["100px", "200px"],
  color: ["#ffffff", "#000000", "transparent"],
  "border-color": ["#ffffff", "#000000", "transparent"],
  "background-color": ["#18181b", "#ffffff", "transparent"],
  "font-size": ["24px", "32px", "48px"],
  "border-radius": ["0px", "8px", "16px"],
  opacity: ["0", "0.5", "1"],
  "object-fit": ["contain", "cover", "fill"],
} as const;

export const styleNumbers = {
  left: { field: "x", ...layerLimits.x, unit: "px" },
  top: { field: "y", ...layerLimits.y, unit: "px" },
  width: { field: "width", ...layerLimits.width, unit: "px" },
  height: { field: "height", ...layerLimits.height, unit: "px" },
  "font-size": { field: "fontSize", ...layerLimits.fontSize, unit: "px" },
  "border-radius": { field: "radius", ...layerLimits.radius, unit: "px" },
  opacity: { field: "opacity", ...layerLimits.opacity, unit: "" },
} as const;

export function layerVocabulary(
  layer: OverlayLayer,
): Record<string, readonly string[]> {
  const vocabulary: Record<string, readonly string[]> = {
    ...styleVocabulary,
    ...motionVocabulary,
  };
  if (layer.kind === "obs-source") return {};
  const appearance = layerAppearance[layer.kind];
  if (!appearance.media) delete vocabulary["object-fit"];
  if (!appearance.font) delete vocabulary["font-size"];
  if (appearance.color !== "color") delete vocabulary.color;
  if (appearance.color !== "border-color") delete vocabulary["border-color"];
  if (!appearance.fill) delete vocabulary["background-color"];
  if (!appearance.radius) delete vocabulary["border-radius"];
  return vocabulary;
}

function fail(
  message: string,
  declaration: Declaration,
  property = false,
): never {
  const start = declaration.source?.start?.offset ?? 0;
  const from = property
    ? start
    : start +
      declaration.prop.length +
      (declaration.raws.between ?? ": ").length;
  throw new MotionCssError(
    message,
    from,
    from + (property ? declaration.prop.length : declaration.value.length),
  );
}

export function parseLayerCss(
  source: string,
  layer: OverlayLayer,
): LayerStylePatch {
  if (layer.kind === "obs-source")
    throw new MotionCssError(
      "Capture sources use framing controls instead of layer CSS",
    );
  if (source.length > 32000)
    throw new MotionCssError("Layer CSS is limited to 32,000 characters");
  const root = postcss.parse(source);
  const rules = root.nodes.filter(
    (n) => n.type === "rule" && n.selector === ".layer",
  );
  if (rules.length !== 1) throw new MotionCssError("Use one .layer rule");
  const rule = rules[0];
  if (rule.type !== "rule") throw new MotionCssError("Add a .layer rule");
  const patch: { -readonly [K in keyof LayerStylePatch]: LayerStylePatch[K] } =
    {};
  const seen = new Set<string>();
  const vocabulary = layerVocabulary(layer);
  const styleDeclarations = rule.nodes.filter(
    (n): n is Declaration =>
      n.type === "decl" && Object.hasOwn(styleVocabulary, n.prop),
  );
  for (const declaration of styleDeclarations) {
    const { prop, value } = declaration;
    if (!Object.hasOwn(vocabulary, prop))
      fail(
        `${prop} is not available for ${layer.kind} layers`,
        declaration,
        true,
      );
    if (seen.has(prop)) fail(`Duplicate property: ${prop}`, declaration, true);
    seen.add(prop);
    if (declaration.important) fail("!important is not supported", declaration);
    if (Object.hasOwn(styleNumbers, prop)) {
      const spec = styleNumbers[prop as keyof typeof styleNumbers];
      const pattern = spec.unit
        ? /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)px$/
        : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
      const match = value.match(pattern);
      if (!match)
        fail(
          `${prop} requires ${spec.unit || "a number between 0 and 1"}${spec.unit ? " units" : ""}`,
          declaration,
        );
      const number = Number(spec.unit ? match[1] : value);
      if (!Number.isFinite(number) || number < spec.min || number > spec.max)
        fail(
          `${prop} must be between ${spec.min} and ${spec.max}${spec.unit}`,
          declaration,
        );
      if (
        layer.locked &&
        ["x", "y", "width", "height"].includes(spec.field) &&
        number !== layer[spec.field]
      )
        fail("Unlock the layer to change its position or size", declaration);
      patch[spec.field] = number;
    } else if (
      prop === "color" ||
      prop === "border-color" ||
      prop === "background-color"
    ) {
      if (!/^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|transparent)$/.test(value))
        fail(
          "Use a six- or eight-digit hex color, or transparent",
          declaration,
        );
      patch[prop === "background-color" ? "fill" : "color"] = value;
    } else if (prop === "object-fit") {
      if (!(styleVocabulary["object-fit"] as readonly string[]).includes(value))
        fail("Use contain, cover, or fill", declaration);
      patch.fit = value as OverlayLayer["fit"];
    }
    declaration.remove();
  }
  const combined = { ...layer, ...patch };
  if (combined.alert?.confetti && combined.opacity !== 1) {
    const opacity = styleDeclarations.find((n) => n.prop === "opacity");
    if (opacity) fail("Confetti requires layer opacity 1", opacity);
    throw new MotionCssError("Confetti requires layer opacity 1");
  }
  const hasAnimation =
    rule.nodes.some(
      (n) => n.type === "decl" && n.prop.startsWith("animation-"),
    ) || root.nodes.some((n) => n.type === "atrule");
  if (hasAnimation)
    return { ...patch, ...parseMotionCss(source, combined, root) };
  // Keep source positions while reusing the animation parser to reject unsupported syntax.
  rule.append({ prop: "animation-name", value: "none" });
  parseMotionCss(source, combined, root);
  return patch;
}

/** Reapply only properties edited since the scratchpad's original layer. */
export function reconcileLayerCss(
  source: string,
  base: string,
  current: OverlayLayer,
): LayerStylePatch {
  if (current.kind === "obs-source") return parseLayerCss(source, current);
  // Historical declarations describe a different layer state. Enforce current
  // geometry and confetti constraints only after isolating the user's edits.
  const historical = { ...current, locked: false, alert: undefined };
  const edited = parseLayerCss(source, historical);
  const original = parseLayerCss(base, historical);
  const edits: LayerStylePatch = Object.fromEntries(
    Object.entries(edited).filter(
      ([field, value]) =>
        JSON.stringify(value) !==
        JSON.stringify(original[field as keyof LayerStylePatch]),
    ),
  );
  const changes =
    "motion" in edits || "animation" in edits
      ? { ...edits, animation: edited.animation, motion: edited.motion }
      : edits;
  const merged = { ...current, ...changes };
  parseLayerCss(layerToCss(merged), current);
  return changes;
}

function layerDeclarations(layer: OverlayLayer): string[] {
  const declarations = [
    `left: ${layer.x}px`,
    `top: ${layer.y}px`,
    `width: ${layer.width}px`,
    `height: ${layer.height}px`,
    `${layer.kind === "frame" ? "border-color" : "color"}: ${layer.color}`,
    `background-color: ${layer.fill}`,
    `font-size: ${layer.fontSize}px`,
    `border-radius: ${layer.radius}px`,
    `opacity: ${layer.opacity}`,
  ];
  if (layerAppearance[layer.kind].media)
    declarations.push(`object-fit: ${layer.fit ?? "contain"}`);
  const vocabulary = layerVocabulary(layer);
  return declarations.filter((d) =>
    Object.hasOwn(vocabulary, d.slice(0, d.indexOf(":"))),
  );
}

export function layerToCss(layer: OverlayLayer): string {
  return withLayerDeclarations(motionToCss(layer), layer);
}

function withLayerDeclarations(source: string, layer: OverlayLayer): string {
  const masked = source.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (comment) =>
    " ".repeat(comment.length),
  );
  const match = masked.match(/\.layer\s*\{/);
  if (!match || match.index === undefined) return source;
  const position = match.index + match[0].length;
  return `${source.slice(0, position)}\n${layerDeclarations(layer)
    .map((d) => `  ${d};`)
    .join("\n")}\n${source.slice(position)}`;
}

export function layerCssSuggestions(before: string, layer: OverlayLayer) {
  return cssSuggestions(before, layerVocabulary(layer));
}
