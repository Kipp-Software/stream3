import { verticalSizes, type VerticalLayout } from "@stream3/contracts";

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
export function verticalDimensions(layout: VerticalLayout) {
  return verticalSizes[layout.size];
}
/** Only validated numeric regions enter the filter graph; no user filter text or
 * shell interpolation is accepted. All vertical destinations share this encode.
 */
export function verticalFilter(layout: VerticalLayout) {
  const { width, height } = verticalDimensions(layout);
  const filters = [
    `[0:v]split=${layout.regions.length + 1}[backgroundSource]${layout.regions.map((_, i) => `[region${i}]`).join("")}`,
    `[backgroundSource]scale=${width}:${height},setsar=1,drawbox=c=0x${layout.background.slice(1)}:t=fill[background]`,
  ];
  layout.regions.forEach((region, i) => {
    const w = even(region.target.width * width),
      h = even(region.target.height * height);
    const crop = `crop=w='max(2,trunc(iw*${region.source.width}/2)*2)':h='max(2,trunc(ih*${region.source.height}/2)*2)':x='trunc(iw*${region.source.x}/2)*2':y='trunc(ih*${region.source.y}/2)*2'`;
    const scale =
      region.fit === "cover"
        ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
        : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x${layout.background.slice(1)}`;
    filters.push(`[region${i}]${crop},${scale},setsar=1[crop${i}]`);
    filters.push(
      `[${i ? `composed${i - 1}` : "background"}][crop${i}]overlay=x=${Math.round(region.target.x * width)}:y=${Math.round(region.target.y * height)}:shortest=1[composed${i}]`,
    );
  });
  filters.push(
    `[composed${layout.regions.length - 1}]fps=${layout.fps},format=yuv420p[vertical]`,
  );
  return filters.join(";");
}
export function verticalArguments(
  layout: VerticalLayout,
  input: string,
  output: string,
) {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    // Shift the entire input by one common origin, preserving A/V offsets.
    "-copyts",
    "-start_at_zero",
    "-rtsp_transport",
    "tcp",
    "-thread_queue_size",
    "128",
    "-i",
    input,
    "-filter_complex_threads",
    "2",
    "-filter_complex",
    verticalFilter(layout),
    "-map",
    "[vertical]",
    "-map",
    "0:a:0?",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-tune",
    "zerolatency",
    "-threads",
    "2",
    "-b:v",
    `${layout.bitrate}k`,
    "-maxrate",
    `${layout.bitrate}k`,
    "-bufsize",
    `${layout.bitrate * 2}k`,
    "-g",
    String(layout.fps * 2),
    "-keyint_min",
    String(layout.fps * 2),
    "-sc_threshold",
    "0",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ar",
    "48000",
    "-progress",
    "pipe:1",
    "-stats_period",
    "1",
    "-f",
    "flv",
    output,
  ];
}
