import {
  sourceRectLimit,
  type SourceGeometry,
  type SourceRect,
} from "@stream3/contracts";

type Size = SourceGeometry["canvas"];
export type Aspect = Size | null;
export type Grip = "move" | "tl" | "tr" | "bl" | "br";
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(value)));

export function centerSource(rect: SourceRect, canvas: Size): SourceRect {
  return {
    ...rect,
    x: Math.round((canvas.width - rect.width) / 2),
    y: Math.round((canvas.height - rect.height) / 2),
  };
}

// Keep the initial ratio across repeated edits to avoid accumulating rounding error.
// A partial numeric edit may leave the canvas until another field is filled.
export function editSourceRect(
  rect: SourceRect,
  key: keyof SourceRect,
  value: number,
  aspect: Aspect,
): SourceRect {
  if (key === "x" || key === "y")
    return { ...rect, [key]: clamp(value, -sourceRectLimit, sourceRectLimit) };
  if (!aspect) return { ...rect, [key]: clamp(value, 1, sourceRectLimit) };
  const other = key === "width" ? "height" : "width";
  const ratio = aspect[other] / aspect[key];
  const primary = clamp(
    value,
    1,
    Math.max(1, Math.min(sourceRectLimit, Math.round(sourceRectLimit / ratio))),
  );
  return {
    ...rect,
    [key]: primary,
    [other]: clamp(primary * ratio, 1, sourceRectLimit),
  };
}

export function dragSourceRect(
  rect: SourceRect,
  canvas: Size,
  grip: Grip,
  dx: number,
  dy: number,
  aspect: Aspect,
): SourceRect {
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return rect;
  let box = rect;
  if (grip === "move") {
    box = { ...rect, x: rect.x + dx, y: rect.y + dy };
  } else {
    const left = grip.endsWith("l");
    const top = grip.startsWith("t");
    const width = rect.width + (left ? -dx : dx);
    const height = rect.height + (top ? -dy : dy);
    // Preserve the opposite corner. Let either axis drive a locked resize.
    const sized = !aspect
      ? {
          ...rect,
          width: clamp(width, 1, sourceRectLimit),
          height: clamp(height, 1, sourceRectLimit),
        }
      : Math.abs(dx) * aspect.height >= Math.abs(dy) * aspect.width
        ? editSourceRect(rect, "width", width, aspect)
        : editSourceRect(rect, "height", height, aspect);
    box = {
      ...sized,
      x: left ? rect.x + rect.width - sized.width : rect.x,
      y: top ? rect.y + rect.height - sized.height : rect.y,
    };
  }
  return {
    ...box,
    x: clamp(box.x, 1 - box.width, canvas.width - 1),
    y: clamp(box.y, 1 - box.height, canvas.height - 1),
  };
}
