import * as stylex from "@stylexjs/stylex";
import { useId, type ReactElement } from "react";
import { verticalSizes, type VerticalLayout } from "@stream3/contracts";

/** Shared picture only. Selection handles and draft state belong to the crop editor. */
export function PortraitComposition({
  layout,
  frame,
  sourceSize,
}: {
  layout: VerticalLayout;
  frame: string | ReactElement | null;
  sourceSize: { width: number; height: number };
}) {
  const { width, height } = verticalSizes[layout.size];
  const prefix = useId();
  return (
    <g {...stylex.props(styles.content)}>
      <rect width="100%" height="100%" fill={layout.background} />
      {layout.regions.map(({ id, target, source, fit }) => {
        const x = source.x * sourceSize.width;
        const y = source.y * sourceSize.height;
        const w = source.width * sourceSize.width;
        const h = source.height * sourceSize.height;
        const clip = `${prefix}-${id}`;
        return (
          <g key={id}>
            <rect
              x={target.x * width}
              y={target.y * height}
              width={target.width * width}
              height={target.height * height}
              fill={layout.background}
            />
            <svg
              x={target.x * width}
              y={target.y * height}
              width={target.width * width}
              height={target.height * height}
              viewBox={`${x} ${y} ${w} ${h}`}
              preserveAspectRatio={`xMidYMid ${fit === "cover" ? "slice" : "meet"}`}
            >
              <clipPath id={clip}>
                <rect x={x} y={y} width={w} height={h} />
              </clipPath>
              {typeof frame === "string" && frame ? (
                <image
                  clipPath={`url(#${clip})`}
                  href={frame}
                  width={sourceSize.width}
                  height={sourceSize.height}
                />
              ) : frame ? (
                <foreignObject
                  clipPath={`url(#${clip})`}
                  width={sourceSize.width}
                  height={sourceSize.height}
                >
                  {frame}
                </foreignObject>
              ) : null}
            </svg>
          </g>
        );
      })}
    </g>
  );
}
const styles = stylex.create({ content: { pointerEvents: "none" } });
