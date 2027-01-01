type Rectangle = { x: number; y: number; width: number; height: number };
/** Electron work areas and BrowserWindow bounds are both device-independent pixels. */
export function centeredWindowBounds(
  area: Rectangle,
  size: Pick<Rectangle, "width" | "height">,
) {
  const width = Math.min(size.width, area.width);
  const height = Math.min(size.height, area.height);
  return {
    width,
    height,
    x: area.x + Math.floor((area.width - width) / 2),
    y: area.y + Math.floor((area.height - height) / 2),
  };
}

export function initialWindowBounds(area: Rectangle) {
  const bounds = centeredWindowBounds(area, { width: 1480, height: 980 });
  return {
    ...bounds,
    minWidth: Math.min(1000, bounds.width),
    minHeight: Math.min(700, bounds.height),
  };
}

export function fitWindowBounds(bounds: Rectangle, area: Rectangle) {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
    width,
    height,
  };
}
