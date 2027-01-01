// One job per process. The worker sees only image bytes and output constraints,
// never the approved path, guest code, credential vault or environment.
import jpeg from "jpeg-js";
import { PNG } from "pngjs";

export type ImageJob = {
  style?: "original" | "square" | "print";
  source: Buffer;
  png: boolean;
  width: number;
  quality: number;
  limitKiB: number;
};
export type ImageReply = { data: Buffer; width: number; height: number };

function checkSize(width: number, height: number) {
  if (
    !width ||
    !height ||
    width > 8192 ||
    height > 8192 ||
    width * height > 9_000_000
  )
    throw new Error("Image dimensions");
}
function decode({ source, png }: ImageJob) {
  if (!png) {
    if (source.readUInt16BE() !== 0xffd8) throw new Error("JPEG signature");
    const image = jpeg.decode(source, {
      maxMemoryUsageInMB: 160,
      maxResolutionInMP: 9,
      tolerantDecoding: false,
    });
    checkSize(image.width, image.height);
    return image;
  }
  if (
    source.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    source.readUInt32BE(8) !== 13 ||
    source.toString("ascii", 12, 16) !== "IHDR" ||
    source[24] !== 8 ||
    source[28] !== 0
  )
    throw new Error("Unsupported PNG");
  checkSize(source.readUInt32BE(16), source.readUInt32BE(20));
  // Restrict inflation to one non-interlaced static frame.
  for (let offset = 33; offset < source.length;) {
    const chunk = source.toString("ascii", offset + 4, offset + 8);
    offset += source.readUInt32BE(offset) + 12;
    if (offset > source.length || chunk === "acTL" || chunk === "IHDR")
      throw new Error("Invalid PNG");
  }
  return PNG.sync.read(source, { checkCRC: true });
}

function scaled(image: ImageReply, width: number): ImageReply {
  const height = Math.max(1, Math.round((image.height * width) / image.width));
  const data = Buffer.alloc(width * height * 4);
  const sample = (x: number, y: number, channel: number) => {
    const index = 4 * (y * image.width + x);
    const alpha = image.data[index + 3] / 255;
    return image.data[index + channel] * alpha + 24 * (1 - alpha);
  };
  for (let row = 0; row < height; row++) {
    const y = ((row + 0.5) * image.height) / height - 0.5;
    const top = Math.floor(y),
      bottom = Math.min(image.height - 1, top + 1),
      v = y - top;
    for (let col = 0; col < width; col++) {
      const x = ((col + 0.5) * image.width) / width - 0.5;
      const left = Math.floor(x),
        right = Math.min(image.width - 1, left + 1),
        u = x - left;
      const i = (row * width + col) * 4;
      for (let c = 0; c < 3; c++)
        data[i + c] = Math.round(
          (sample(left, top, c) * (1 - u) + sample(right, top, c) * u) *
            (1 - v) +
            (sample(left, bottom, c) * (1 - u) + sample(right, bottom, c) * u) *
              v,
        );
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}
function crop(image: ImageReply, paper: boolean) {
  const side = Math.min(image.width, image.height);
  const margin = paper ? Math.max(1, Math.round(side * 0.055)) : 0;
  const width = side + 2 * margin,
    height = side + 4 * margin;
  checkSize(width, height);
  const data = Buffer.alloc(width * height * 4, 255);
  const x = Math.floor((image.width - side) / 2),
    y = Math.floor((image.height - side) / 2);
  for (let i = 0; i < side; i++) {
    const offset = 4 * ((i + y) * image.width + x);
    image.data.copy(
      data,
      4 * ((i + margin) * width + margin),
      offset,
      offset + 4 * side,
    );
  }
  return { data, width, height };
}
function convert(job: ImageJob): ImageReply {
  const raw = decode(job);
  if (job.style === "original" && job.png) {
    const data = PNG.sync.write(raw as PNG);
    if (data.length > job.limitKiB * 1024)
      throw new Error("Image exceeds output limit");
    return { data, width: raw.width, height: raw.height };
  }
  const image =
    job.style === "square" || job.style === "print"
      ? crop(raw, job.style === "print")
      : raw;
  let quality = job.quality;
  const limit = (job.limitKiB || 12288) * 1024;
  let output = scaled(image, Math.min(job.width, image.width));
  for (let attempt = 0; attempt < 10; attempt++) {
    const { data } = jpeg.encode(output, quality);
    if (data.length <= limit)
      return { data, width: output.width, height: output.height };
    if (quality > 45) quality = Math.max(45, quality - 20);
    else if (output.width > 160)
      output = scaled(image, Math.max(160, Math.floor(output.width * 0.6)));
    else break;
  }
  throw new Error("Image exceeds output limit");
}
process.once("message", (job: ImageJob) => {
  let result: ImageReply | null = null;
  try {
    result = convert(job);
  } catch {
    /* Decode details must not reach the guest. */
  }
  process.send?.(result, () => process.disconnect?.());
});
