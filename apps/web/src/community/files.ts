import {
  communityAppLimits,
  communityAppArchiveBytes,
  decodeCommunityAppArchive,
  pluginAssetHash,
  communityAssetMime,
  communitySourceText,
  type CommunityAppFile,
  communityAppSourceReferences,
  compileCommunityApp,
  parseCommunityAppManifest,
  validCommunityAppPath,
} from "@stream3/contracts";

/** Read only declared sources from a browser directory selection. */
export async function readCommunityAppFolder(
  selected: readonly Pick<
    File,
    "webkitRelativePath" | "size" | "arrayBuffer"
  >[],
) {
  const entries = new Map<string, (typeof selected)[number]>();
  let root: string | undefined;
  for (const file of selected) {
    const [directory, ...segments] = file.webkitRelativePath.split("/");
    if (!directory || !segments.length || (root && directory !== root))
      throw new Error("Choose one folder containing stream3.app.json.");
    root = directory;
    const path = segments.join("/");
    if (entries.has(path)) throw new Error(`Duplicate app file: ${path}`);
    entries.set(path, file);
  }
  const files = new Map<string, CommunityAppFile>();
  let bytes = 0;
  async function read(path: string) {
    if (files.has(path)) return;
    if (!validCommunityAppPath(path))
      throw new Error(`Invalid app path: ${path}`);
    const file = entries.get(path);
    if (!file) throw new Error(`Missing app file: ${path}`);
    bytes += file.size;
    if (
      bytes > communityAppLimits.packageBytes ||
      files.size >= communityAppLimits.files
    )
      throw new Error("Community app source limit exceeded.");
    const data = await file.arrayBuffer();
    if (data.byteLength !== file.size)
      throw new Error(`App file changed: ${path}`);
    files.set(
      path,
      communityAssetMime(path)
        ? new Uint8Array(data)
        : new TextDecoder("utf-8", { fatal: true }).decode(data),
    );
  }
  await read("stream3.app.json");
  const manifest = parseCommunityAppManifest(
    JSON.parse(communitySourceText(files.get("stream3.app.json")!)),
  );
  for (const path of Object.values(manifest.actions ?? {})) await read(path);
  for (const path of communityAppSourceReferences(manifest, files))
    await read(path);
  return (await compileCommunityApp(files)).app;
}

/** Hash the original bytes for comparison with the author's published checksum. */
export async function readCommunityArchive(
  file: Pick<File, "size" | "arrayBuffer">,
) {
  if (file.size > communityAppArchiveBytes)
    throw new Error("Choose an app archive up to 36 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== file.size)
    throw new Error("This ZIP changed while being read. Choose it again.");
  const [app, digest] = await Promise.all([
    decodeCommunityAppArchive(bytes),
    pluginAssetHash(bytes),
  ]);
  return { app, digest };
}
