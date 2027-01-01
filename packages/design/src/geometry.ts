import { layerVisible, type Overlay, type LayerBox } from "@stream3/contracts";
export type Box = LayerBox;
export type Guide = { axis: "x" | "y"; value: number };
export function snapBox(
  box: Box,
  overlay: Overlay,
  id: string | readonly string[],
  threshold: number,
  grid = 0,
) {
  const result = { ...box };
  const guides: Guide[] = [];
  for (const axis of ["x", "y"] as const) {
    const dimension = axis === "x" ? "width" : "height";
    const targets = [0, overlay[dimension] / 2, overlay[dimension]];
    for (const l of overlay.layers)
      if (
        !(typeof id === "string" ? l.id === id : id.includes(l.id)) &&
        layerVisible(overlay, l)
      )
        targets.push(
          l[axis],
          l[axis] + l[dimension] / 2,
          l[axis] + l[dimension],
        );
    let best = threshold + 0.0001;
    let delta = 0;
    let target: number | undefined;
    for (const anchor of [
      box[axis],
      box[axis] + box[dimension] / 2,
      box[axis] + box[dimension],
    ]) {
      const candidates = grid
        ? [...targets, Math.round(anchor / grid) * grid]
        : targets;
      for (const t of candidates)
        if (Math.abs(t - anchor) < best) {
          best = Math.abs(t - anchor);
          delta = t - anchor;
          target = t;
        }
    }
    result[axis] += delta;
    if (target !== undefined) guides.push({ axis, value: target });
  }
  return { box: result, guides };
}
export function resizeBox(
  box: Box,
  corner: string,
  dx: number,
  dy: number,
  ratio: boolean,
): Box {
  const left = corner.includes("l"),
    top = corner.includes("t");
  const horizontal = left || corner.includes("r");
  const vertical = top || corner.includes("b");
  let width = horizontal
    ? Math.max(1, Math.min(3840, box.width + (left ? -dx : dx)))
    : box.width;
  let height = vertical
    ? Math.max(1, Math.min(2160, box.height + (top ? -dy : dy)))
    : box.height;
  if (ratio) {
    if (horizontal) {
      width = Math.min(width, (2160 * box.width) / box.height);
      height = (width * box.height) / box.width;
    } else {
      height = Math.min(height, (3840 * box.height) / box.width);
      width = (height * box.width) / box.height;
    }
  }
  return {
    x: left
      ? box.x + box.width - width
      : !horizontal && ratio
        ? box.x + (box.width - width) / 2
        : box.x,
    y: top
      ? box.y + box.height - height
      : !vertical && ratio
        ? box.y + (box.height - height) / 2
        : box.y,
    width,
    height,
  };
}
/** Snap only the moving resize edges; inactive edges stay fixed. */
export function snapResize(
  box: Box,
  overlay: Overlay,
  id: string | readonly string[],
  corner: string,
  threshold: number,
  grid = 0,
) {
  const point = {
    x: corner.includes("l") ? box.x : box.x + box.width,
    y: corner.includes("t") ? box.y : box.y + box.height,
    width: 0,
    height: 0,
  };
  const snap = snapBox(point, overlay, id, threshold, grid);
  const horizontal = corner.includes("l") || corner.includes("r");
  const vertical = corner.includes("t") || corner.includes("b");
  const dx = horizontal ? snap.box.x - point.x : 0,
    dy = vertical ? snap.box.y - point.y : 0;
  const resized = resizeBox(box, corner, dx, dy, false);
  return {
    box: resized,
    guides: snap.guides.filter((g) =>
      g.axis === "x"
        ? horizontal && resized.width > 1 && resized.width < 3840
        : vertical && resized.height > 1 && resized.height < 2160,
    ),
  };
}
