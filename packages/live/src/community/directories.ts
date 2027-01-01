import { fork } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  constants,
  link,
  lstat,
  open,
  opendir,
  realpath,
  rename,
  unlink,
} from "node:fs/promises";
import {
  basename,
  extname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
  sep,
} from "node:path";
import {
  directoryAllows,
  type CommunityDirectory,
  type AppFileOperation,
  type AppFileResult,
  type ApiInput,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { CoreProcess } from "../automation/core-processes.ts";
import type { ImageJob, ImageReply } from "./image-worker.ts";

type Binding = { path: string; dev: string; ino: string };
export type DirectoryBindings = Record<string, Binding>;
type Declarations = readonly CommunityDirectory[] | undefined;
type Changes = ApiInput<"/api/community-settings/save">["directories"];

export function retainedDirectories(
  next: Declarations,
  before: Declarations,
  bindings?: DirectoryBindings,
): DirectoryBindings {
  return Object.fromEntries(
    (next ?? []).flatMap((d) => {
      const bound = bindings?.[d.id];
      const prior = before?.find((item) => item.id === d.id);
      return bound && JSON.stringify(d) === JSON.stringify(prior)
        ? [[d.id, bound]]
        : [];
    }),
  );
}
export function describeDirectories(
  directories: Declarations,
  bindings: DirectoryBindings,
) {
  return directories?.map((d) => ({
    ...d,
    folder: bindings[d.id] ? basename(bindings[d.id].path) : null,
  }));
}

function unavailable() {
  return new RequestError(
    "Select an existing local folder without links and approve its access in app settings.",
    409,
  );
}
async function identity(input: string): Promise<Binding> {
  if (
    !isAbsolute(input) ||
    input.includes("\0") ||
    input.startsWith("//") ||
    input.startsWith("\\\\") ||
    input.split(/[\\/]/u).some((part) => part === ".." || part === ".") ||
    (process.platform === "win32" && !/^[a-z]:[\\/]/iu.test(input))
  )
    throw unavailable();
  const path = resolve(input);
  if (path === parse(path).root || basename(path).length > 256)
    throw unavailable();
  const stat = await lstat(path, { bigint: true });
  if (!stat.isDirectory() || stat.ino === 0n || (await realpath(path)) !== path)
    throw unavailable();
  return { path, dev: String(stat.dev), ino: String(stat.ino) };
}
async function verify(binding: Binding) {
  try {
    const next = await identity(binding.path);
    if (next.dev !== binding.dev || next.ino !== binding.ino)
      throw unavailable();
  } catch {
    throw unavailable();
  }
}
export async function changeDirectories(
  directories: Declarations,
  existing: DirectoryBindings | undefined,
  changes: Changes,
) {
  const next = { ...existing };
  for (const [id, change] of Object.entries(changes ?? {})) {
    if (!directories?.some((d) => d.id === id))
      throw new RequestError("Choose a folder declared by this app.", 422);
    if (change === null) delete next[id];
    else {
      if (change.approved !== true)
        throw new RequestError("Approve folder access first.", 403);
      try {
        next[id] = await identity(change.path);
      } catch {
        throw unavailable();
      }
    }
  }
  return next;
}

function allowedName(directory: CommunityDirectory, name: string) {
  // One ordinary leaf only. No dotfiles, Windows devices, data streams or path syntax.
  return (
    name.length <= 160 &&
    Buffer.byteLength(name) <= 255 &&
    /^[\p{L}\p{N}_-][\p{L}\p{N}\p{M} _().-]*\.[a-z0-9]+$/iu.test(name) &&
    !name.includes("..") &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *\./iu.test(name) &&
    directory.types.some((type) => "." + type === extname(name).toLowerCase())
  );
}
type BigIntStats = NonNullable<Awaited<ReturnType<typeof inspect>>>;
function eligible(stat: BigIntStats, binding: Binding) {
  return stat.isFile() && stat.nlink === 1n && String(stat.dev) === binding.dev;
}
function regular(stat: BigIntStats, binding: Binding) {
  if (!eligible(stat, binding))
    throw new RequestError("Use a regular file with no links.", 403);
}
async function inspect(path: string) {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

// A version names one observed file revision within this approved directory, never a path.
function metadata(binding: Binding, name: string, stat: BigIntStats) {
  const version = createHash("sha256")
    .update(
      JSON.stringify([
        binding.dev,
        binding.ino,
        name,
        String(stat.ino),
        String(stat.size),
        String(stat.mtimeNs),
        String(stat.ctimeNs),
      ]),
    )
    .digest("hex");
  const settled = BigInt(Date.now() - 1500) * 1_000_000n;
  return {
    name,
    bytes: Number(stat.size),
    version,
    ready: stat.size > 0n && stat.ctimeNs <= settled && stat.mtimeNs <= settled,
  };
}

async function list(
  directory: CommunityDirectory,
  binding: Binding,
  cursor: string,
  signal: AbortSignal,
  details = false,
) {
  const names: string[] = [];
  let seen = 0;
  const folder = await opendir(binding.path);
  for await (const entry of folder) {
    signal.throwIfAborted();
    if (++seen > 4096)
      throw new RequestError("Choose a folder with at most 4096 entries.", 422);
    if (
      entry.isFile() &&
      entry.name > cursor &&
      allowedName(directory, entry.name)
    )
      names.push(entry.name);
  }
  names.sort();
  const page: string[] = [];
  const files: ReturnType<typeof metadata>[] = [];
  for (const name of names) {
    signal.throwIfAborted();
    const current = await inspect(join(binding.path, name));
    if (current && eligible(current, binding)) {
      page.push(name);
      if (details && page.length <= 20)
        files.push(metadata(binding, name, current));
    }
    if (page.length > 20) break;
  }
  await verify(binding);
  return {
    names: page.slice(0, 20),
    ...(details ? { files } : {}),
    nextCursor: page.length > 20 ? page[19] : null,
  };
}

const maxImageBytes = 12 * 1024 * 1024;
async function read(
  binding: Binding,
  name: string,
  limit: number,
  signal: AbortSignal,
  version?: string,
) {
  const path = join(binding.path, name);
  const expected = await lstat(path, { bigint: true });
  regular(expected, binding);
  signal.throwIfAborted();
  const file = await open(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  try {
    const stat = await file.stat({ bigint: true });
    regular(stat, binding);
    if (stat.ino !== expected.ino || stat.size > limit)
      throw new RequestError("File changed or exceeds the size limit.", 422);
    await verify(binding);
    if (version !== undefined) {
      const current = metadata(binding, name, stat);
      if (!current.ready || current.version !== version)
        throw new RequestError(
          "File changed or is still being written. Refresh the folder before opening it.",
          409,
        );
    }
    const bytes = Buffer.alloc(Number(stat.size));
    let offset = 0;
    while (offset < bytes.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
      );
      if (!bytesRead) throw new RequestError("File changed during read.", 409);
      offset += bytesRead;
    }
    const final = await file.stat({ bigint: true });
    if (final.nlink !== 1n || final.ctimeNs !== stat.ctimeNs)
      throw new RequestError("File changed during read.", 409);
    return bytes;
  } finally {
    await file.close();
  }
}

async function publish(
  binding: Binding,
  name: string,
  bytes: Buffer,
  overwrite: boolean,
  signal: AbortSignal,
) {
  await verify(binding);
  signal.throwIfAborted();
  const target = join(binding.path, name);
  const temp = join(binding.path, ".stream3-" + randomUUID() + ".tmp");
  const handle = await open(temp, "wx", 0o600);
  let published = false;
  try {
    const initial = await handle.stat({ bigint: true });
    regular(initial, binding);
    await handle.writeFile(bytes, { signal });
    await handle.sync();
    await handle.close();
    await verify(binding);
    const staged = await lstat(temp, { bigint: true });
    regular(staged, binding);
    if (staged.ino !== initial.ino) throw unavailable();
    const current = await inspect(target);
    if (current) regular(current, binding);
    signal.throwIfAborted();
    // Rename replaces an entry itself, never follows its target. Hard-link
    // publication provides atomic no-clobber semantics even with another writer.
    if (overwrite) {
      await rename(temp, target);
      published = true;
    } else await link(temp, target);
  } finally {
    await handle.close();
    if (!published) {
      await verify(binding);
      await unlink(temp);
    }
  }
}

export async function resize(job: ImageJob, signal: AbortSignal) {
  signal.throwIfAborted();
  const entry = new URL(
    import.meta.url.endsWith(".ts")
      ? "./image-worker.ts"
      : "./image-worker.mjs",
    import.meta.url,
  );
  const child = fork(entry, [], {
    env: { ELECTRON_RUN_AS_NODE: "1" },
    serialization: "advanced",
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    execArgv: [
      ...(entry.pathname.endsWith(".ts")
        ? ["--import", import.meta.resolve("tsx")]
        : []),
      "--max-old-space-size=160",
    ],
  });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(7000)]);
  let cleanup = () => {};
  try {
    return await new Promise<ImageReply>((resolve, reject) => {
      const fail = () =>
        reject(
          new RequestError(
            "Use a static 8-bit PNG or JPEG under 9 megapixels and 12 MiB, or increase the output limit.",
            422,
          ),
        );
      deadline.addEventListener("abort", fail, { once: true });
      cleanup = () => deadline.removeEventListener("abort", fail);
      child.once("error", fail);
      child.once("exit", fail);
      child.once("message", (value: ImageReply | null) => {
        if (
          !value ||
          !Buffer.isBuffer(value.data) ||
          value.data.length > maxImageBytes
        )
          fail();
        else resolve(value);
      });
      child.send(job, (error) => {
        if (error) fail();
      });
    });
  } finally {
    cleanup();
    child.kill("SIGKILL");
  }
}

export async function imageFromFolder(
  directory: CommunityDirectory,
  binding: Binding,
  name: string,
  signal: AbortSignal,
  version?: string,
) {
  if (
    !directory.read ||
    !allowedName(directory, name) ||
    !/\.(?:png|jpe?g)$/iu.test(name)
  )
    throw new RequestError("Choose an approved PNG or JPEG file.", 403);
  try {
    await verify(binding);
    return await read(binding, name, maxImageBytes, signal, version);
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(
      "Image unavailable. Check the connected folder and filename.",
      409,
    );
  }
}
async function observedProcesses(
  binding: Binding,
  rows: readonly CoreProcess[],
  signal: AbortSignal,
) {
  const items: { folder: string; executable: string }[] = [];
  const checked = new Set<string>();
  const emitted = new Set<string>();
  let truncated = false;
  for (const { fullPath: path } of rows) {
    signal.throwIfAborted();
    if (
      !path ||
      !isAbsolute(path) ||
      checked.has(path) ||
      resolve(path) !== path
    )
      continue;
    const name = relative(binding.path, path);
    if (
      !name ||
      isAbsolute(name) ||
      name === ".." ||
      name.startsWith(".." + sep)
    )
      continue;
    const pieces = name.split(sep);
    if (
      pieces.some(
        (part) =>
          !part ||
          part.startsWith(".") ||
          part.length > 200 ||
          /[\p{Cc}/\\]/u.test(part),
      )
    )
      continue;
    const folder = pieces.length > 1 ? pieces[0]! : "";
    const executable = basename(path);
    const key = JSON.stringify([folder, executable]);
    if (emitted.has(key)) continue;
    if (checked.size >= 128) {
      truncated = true;
      break;
    }
    checked.add(path);
    // Restricted, exited and linked executables must not reveal anything.
    if ((await realpath(path).catch(() => null)) !== path) continue;
    if (items.length >= 40) {
      truncated = true;
      break;
    }
    items.push({ folder, executable });
    emitted.add(key);
  }
  await verify(binding);
  return { items, truncated };
}
export async function executeFile(
  directory: CommunityDirectory,
  binding: Binding,
  op: Extract<AppFileOperation, { directory: string }>,
  signal: AbortSignal,
  processes?: readonly CoreProcess[],
): Promise<AppFileResult> {
  if (
    !directoryAllows(directory, op.type) ||
    ("overwrite" in op && op.overwrite && directory.write !== "replace")
  )
    throw new RequestError(
      "The connected folder does not allow this operation.",
      403,
    );
  if ("name" in op && !allowedName(directory, op.name))
    throw new RequestError(
      "Choose a single filename with a permitted extension.",
      422,
    );
  try {
    await verify(binding);
    if (op.type === "app-file-processes") {
      if (!processes)
        throw new RequestError("Desktop process observation unavailable.", 503);
      return await observedProcesses(binding, processes, signal);
    }
    if (op.type === "app-file-list")
      return await list(directory, binding, op.cursor, signal, op.inspect);
    if (op.type === "app-image-resize") {
      if (
        !/\.(png|jpe?g)$/iu.test(op.name) ||
        !allowedName(directory, op.output) ||
        !/\.jpe?g$/iu.test(op.output) ||
        op.output.normalize().toLowerCase() ===
          op.name.normalize().toLowerCase()
      )
        throw new RequestError(
          "Choose a separate permitted JPEG filename for the resized image.",
          422,
        );
      const source = await read(binding, op.name, maxImageBytes, signal);
      const image = await resize(
        {
          source,
          png: /\.png$/iu.test(op.name),
          width: op.width,
          quality: op.quality,
          limitKiB: op.limitKiB,
        },
        signal,
      );
      await publish(binding, op.output, image.data, op.overwrite, signal);
      return {
        bytes: image.data.length,
        width: image.width,
        height: image.height,
      };
    }
    if (!/\.(csv|txt|json)$/iu.test(op.name))
      throw new RequestError(
        "Text operations support CSV, JSON and TXT only.",
        422,
      );
    if (op.type === "app-file-read") {
      const bytes = await read(binding, op.name, 65536, signal);
      const text = new TextDecoder("utf8", { fatal: true }).decode(bytes);
      if (text.length > 10000 || text.includes("\0"))
        throw new RequestError(
          "Use a UTF-8 text file with at most 10000 characters.",
          422,
        );
      return { text, bytes: bytes.length };
    }
    if (op.text.length > 10000 || op.text.includes("\0"))
      throw new RequestError("Enter at most 10000 characters of text.", 422);
    if (/\.json$/iu.test(op.name)) {
      try {
        JSON.parse(op.text);
      } catch {
        throw new RequestError("Enter valid JSON.", 422);
      }
    }
    const bytes = Buffer.from(op.text);
    await publish(binding, op.name, bytes, op.overwrite, signal);
    return { bytes: bytes.length };
  } catch (error) {
    // Node filesystem errors include absolute paths. They never reach a script.
    if (error instanceof RequestError) throw error;
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new RequestError(
        "File already exists. Choose another filename.",
        409,
      );
    throw new RequestError(
      "Could not access the file. Check the connected folder and file permissions.",
      409,
    );
  }
}

// Only the stem is caller supplied. Traverse an explicitly approved tree with
// bounded depth and entries and reject ambiguous stems instead of guessing.
export async function namedSound(
  directory: CommunityDirectory,
  root: Binding,
  stem: string,
  signal: AbortSignal,
) {
  if (
    !directory.read ||
    !directory.types.some((t) => t === "mp3" || t === "wav") ||
    !/^[\p{L}\p{N}_-][\p{L}\p{N}\p{M} _().-]{0,154}$/u.test(stem) ||
    stem.includes("..")
  )
    throw new RequestError(
      "Choose one clip name without folders or an extension.",
      422,
    );
  const wanted = stem.normalize().toLowerCase();
  let seen = 0;
  const queue = [{ binding: root, depth: 0 }];
  let selected: { binding: Binding; name: string } | undefined;
  try {
    while (queue.length) {
      const { binding, depth } = queue.pop()!;
      await verify(binding);
      const folder = await opendir(binding.path);
      for await (const entry of folder) {
        signal.throwIfAborted();
        if (++seen > 4096)
          throw new RequestError(
            "Use a sound library with at most 4096 entries.",
            422,
          );
        if (entry.name.startsWith(".")) continue;
        if (directory.recursiveAudio && entry.isDirectory()) {
          if (depth >= 8)
            throw new RequestError(
              "Use at most eight nested sound folders.",
              422,
            );
          const nested = await identity(join(binding.path, entry.name));
          if (nested.dev === root.dev)
            queue.push({ binding: nested, depth: depth + 1 });
          continue;
        }
        const suffix = extname(entry.name);
        if (
          !entry.isFile() ||
          !/\.(mp3|wav)$/iu.test(suffix) ||
          !allowedName(directory, entry.name) ||
          entry.name.slice(0, -suffix.length).normalize().toLowerCase() !==
            wanted
        )
          continue;
        if (selected)
          throw new RequestError(
            "More than one clip matches. Give each sound a unique name.",
            409,
          );
        selected = { binding, name: entry.name };
      }
    }
    await verify(root);
    if (!selected) return undefined;
    await verify(selected.binding);
    const result = await read(
      selected.binding,
      selected.name,
      10 * 1024 * 1024,
      signal,
    );
    await verify(root);
    return result;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(
      "Sound unavailable. Check the approved library.",
      409,
    );
  }
}
