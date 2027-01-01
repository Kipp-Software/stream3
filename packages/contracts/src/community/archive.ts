import {
  communityAppLimits,
  communityAssetMime,
  type CommunityAppFile,
  compileCommunityApp,
  type CompiledCommunityAppSource,
  validCommunityAppPath,
} from "./apps";

export const communityAppArchiveBytes = 36 * 1024 * 1024;

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++)
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});
function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

type ZipEntry = {
  name: string;
  directory: boolean;
  method: number;
  crc: number;
  size: number;
  data: Uint8Array;
};

/** Parse ZIP structure without extracting paths or allocating declared output sizes. */
function archiveEntries(bytes: Uint8Array): ZipEntry[] {
  if (bytes.length < 22 || bytes.length > communityAppArchiveBytes)
    throw new Error("Use a community app archive up to 36 MiB.");
  const invalid = () =>
    new Error("Invalid or unsupported community app ZIP archive.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number) => view.getUint16(offset, true);
  const u32 = (offset: number) => view.getUint32(offset, true);
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
  )
    end--;
  if (
    end < Math.max(0, bytes.length - 65557) ||
    u16(end + 4) !== 0 ||
    u16(end + 6) !== 0 ||
    u16(end + 8) !== u16(end + 10)
  )
    throw invalid();
  const count = u16(end + 10);
  // Directory and OS metadata records count toward a separate structural bound.
  if (!count || count > 1024)
    throw new Error("Community app ZIP has too many entries (1024).");
  const centralStart = u32(end + 16);
  if (centralStart + u32(end + 12) !== end) throw invalid();
  const names = new Set<string>();
  const entries: ZipEntry[] = [];
  const ranges: { start: number; end: number }[] = [];
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let central = centralStart;
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (central + 46 > end || u32(central) !== 0x02014b50) throw invalid();
    const flags = u16(central + 8);
    const method = u16(central + 10);
    const compressedSize = u32(central + 20);
    const size = u32(central + 24);
    const crc = u32(central + 16);
    const nameSize = u16(central + 28);
    const extraSize = u16(central + 30);
    const commentSize = u16(central + 32);
    const local = u32(central + 42);
    if (method !== 0 && method !== 8)
      throw new Error("ZIP entries must use stored or deflate compression.");
    const unixType = (u32(central + 38) >>> 16) & 0xf000;
    if (
      (flags & ~(0x800 | 8 | (method === 8 ? 6 : 0))) !== 0 ||
      u16(central + 34) !== 0 ||
      (unixType !== 0 && unixType !== 0x8000 && unixType !== 0x4000) ||
      central + 46 + nameSize + extraSize + commentSize > end ||
      (method === 0 && compressedSize !== size)
    )
      throw invalid();
    total += size;
    if (total > communityAppLimits.packageBytes)
      throw new Error("Community app files exceed 34 MiB.");
    const nameBytes = bytes.subarray(central + 46, central + 46 + nameSize);
    const rawName = decoder.decode(nameBytes);
    const directory = rawName.endsWith("/");
    const name = directory ? rawName.slice(0, -1) : rawName;
    const checkedName = name
      .split("/")
      .map((part, index) => {
        const metadata =
          part === ".DS_Store"
            ? "_DS_Store"
            : name.startsWith("__MACOSX/") && part.startsWith("._")
              ? `_${part.slice(2)}`
              : part;
        return index === 0 || name.startsWith("__MACOSX/")
          ? metadata.replaceAll(" ", "_")
          : metadata;
      })
      .join("/");
    if (!validCommunityAppPath(checkedName))
      throw new Error(`Invalid app file path: ${name}`);
    if ((unixType === 0x4000 && !directory) || (directory && size !== 0))
      throw invalid();
    if (names.has(name.toLowerCase()))
      throw new Error(`Duplicate app file: ${name}`);
    names.add(name.toLowerCase());
    if (
      local + 30 > centralStart ||
      u32(local) !== 0x04034b50 ||
      u16(local + 6) !== flags ||
      u16(local + 8) !== method ||
      u16(local + 26) !== nameSize
    )
      throw invalid();
    const descriptor = (flags & 8) !== 0;
    for (const [offset, expected] of [
      [14, crc],
      [18, compressedSize],
      [22, size],
    ]) {
      const actual = u32(local + offset);
      if (actual !== expected && !(descriptor && actual === 0)) throw invalid();
    }
    const dataStart = local + 30 + nameSize + u16(local + 28);
    let localEnd = dataStart + compressedSize;
    if (
      localEnd > centralStart ||
      !nameBytes.every((byte, offset) => bytes[local + 30 + offset] === byte)
    )
      throw invalid();
    if (descriptor) {
      if (localEnd + 12 > centralStart) throw invalid();
      // A signature is optional. A CRC equal to the signature still permits the unsigned form.
      const signed =
        u32(localEnd) === 0x08074b50 &&
        localEnd + 16 <= centralStart &&
        u32(localEnd + 4) === crc &&
        u32(localEnd + 8) === compressedSize &&
        u32(localEnd + 12) === size;
      const position = localEnd + (signed ? 4 : 0);
      if (
        u32(position) !== crc ||
        u32(position + 4) !== compressedSize ||
        u32(position + 8) !== size
      )
        throw invalid();
      localEnd = position + 12;
    }
    ranges.push({ start: local, end: localEnd });
    entries.push({
      name,
      directory,
      method,
      crc,
      size,
      data: bytes.subarray(dataStart, dataStart + compressedSize),
    });
    central += 46 + nameSize + extraSize + commentSize;
  }
  ranges.sort((a, b) => a.start - b.start);
  let position = 0;
  for (const range of ranges) {
    if (range.start !== position) throw invalid();
    position = range.end;
  }
  if (central !== end || position !== centralStart) throw invalid();
  return entries;
}

function sourceFiles(
  entries: readonly ZipEntry[],
  contents: readonly Uint8Array[],
): ReadonlyMap<string, CommunityAppFile> {
  const files = new Map<string, CommunityAppFile>();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    const data = contents[index];
    if (data.length !== entry.size || checksum(data) !== entry.crc)
      throw new Error(`Corrupt app file: ${entry.name}`);
    if (
      entry.directory ||
      entry.name.split("/").at(-1) === ".DS_Store" ||
      entry.name.startsWith("__MACOSX/")
    )
      continue;
    if (files.size >= communityAppLimits.files)
      throw new Error("Community app must contain at most 256 files.");
    files.set(
      entry.name,
      communityAssetMime(entry.name) ? data.slice() : decoder.decode(data),
    );
  }
  const manifests = [...files.keys()].filter(
    (name) => name === "stream3.app.json" || name.endsWith("/stream3.app.json"),
  );
  if (manifests.length !== 1 || manifests[0].split("/").length > 2)
    throw new Error(
      "ZIP must contain exactly one stream3.app.json at its root or inside one enclosing folder.",
    );
  if (manifests[0] === "stream3.app.json") return files;
  const prefix = manifests[0].slice(0, -"stream3.app.json".length);
  const normalized = new Map<string, CommunityAppFile>();
  for (const [name, content] of files) {
    if (!name.startsWith(prefix))
      throw new Error("ZIP contains files outside its app folder.");
    normalized.set(name.slice(prefix.length), content);
  }
  return normalized;
}

/** Native streaming decompression stops as soon as the declared, bounded size is exceeded. */
async function inflate(entry: ZipEntry): Promise<Uint8Array> {
  if (entry.method === 0) return entry.data;
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const writing = (async () => {
    // Bound each native transform burst as well as accumulated JS output. Feeding a
    // whole compressed bomb at once can allocate its expansion before read() runs.
    for (let offset = 0; offset < entry.data.length; offset += 1024)
      await writer.write(
        Uint8Array.from(entry.data.subarray(offset, offset + 1024)),
      );
    await writer.close();
  })();
  // Attach immediately: malformed input can reject the writer before the reader observes it.
  void writing.catch(() => {});
  const output = new Uint8Array(entry.size);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > entry.size)
        throw new Error(`ZIP entry exceeds its declared size: ${entry.name}`);
      output.set(value, offset);
      offset += value.length;
    }
    await writing;
    if (offset !== entry.size)
      throw new Error(`Corrupt app file: ${entry.name}`);
    return output;
  } catch (error) {
    await reader.cancel().catch(() => {});
    await writer.abort().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
    writer.releaseLock();
  }
}

export async function readCommunityAppArchive(bytes: Uint8Array) {
  const entries = archiveEntries(bytes);
  const contents: Uint8Array[] = [];
  // Sequential decode keeps native buffers and retained output within archive limits.
  for (const entry of entries) contents.push(await inflate(entry));
  return sourceFiles(entries, contents);
}

export async function compileCommunityAppArchive(bytes: Uint8Array) {
  const files = await readCommunityAppArchive(bytes);
  const source = await compileCommunityApp(files);
  for (const path of files.keys())
    if (!source.files.has(path))
      throw new Error(
        `Undeclared file in ZIP: ${path}. Use stream3 build to include only declared files.`,
      );
  return source;
}

export async function decodeCommunityAppArchive(bytes: Uint8Array) {
  return (await compileCommunityAppArchive(bytes)).app;
}

/** Stable order and timestamps produce identical bytes for identical source files. */
export function encodeCommunityAppArchive({
  files,
}: CompiledCommunityAppSource): Uint8Array {
  const encoder = new TextEncoder();
  const entries = [...files]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, source]) => ({
      name: encoder.encode(name),
      data: typeof source === "string" ? encoder.encode(source) : source,
    }));
  const localSize = entries.reduce(
    (size, entry) => size + 30 + entry.name.length + entry.data.length,
    0,
  );
  const centralSize = entries.reduce(
    (size, entry) => size + 46 + entry.name.length,
    0,
  );
  const size = localSize + centralSize + 22;
  if (size > communityAppArchiveBytes)
    throw new Error("Community app archive exceeds 36 MiB.");
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  const u16 = (offset: number, value: number) =>
    view.setUint16(offset, value, true);
  const u32 = (offset: number, value: number) =>
    view.setUint32(offset, value, true);
  let local = 0;
  let central = localSize;
  for (const entry of entries) {
    const crc = checksum(entry.data);
    u32(local, 0x04034b50);
    u16(local + 4, 20);
    u16(local + 6, 0x800);
    u16(local + 12, 0x2821); // 2000-01-01; fixed DOS date, midnight.
    u32(local + 14, crc);
    u32(local + 18, entry.data.length);
    u32(local + 22, entry.data.length);
    u16(local + 26, entry.name.length);
    bytes.set(entry.name, local + 30);
    bytes.set(entry.data, local + 30 + entry.name.length);
    u32(central, 0x02014b50);
    u16(central + 4, 20);
    u16(central + 6, 20);
    u16(central + 8, 0x800);
    u16(central + 14, 0x2821);
    u32(central + 16, crc);
    u32(central + 20, entry.data.length);
    u32(central + 24, entry.data.length);
    u16(central + 28, entry.name.length);
    u32(central + 42, local);
    bytes.set(entry.name, central + 46);
    local += 30 + entry.name.length + entry.data.length;
    central += 46 + entry.name.length;
  }
  u32(central, 0x06054b50);
  u16(central + 8, entries.length);
  u16(central + 10, entries.length);
  u32(central + 12, centralSize);
  u32(central + 16, localSize);
  return bytes;
}
