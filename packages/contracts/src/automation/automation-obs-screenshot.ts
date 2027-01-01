import * as Schema from "effect/Schema";

const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const integer = (minimum: number, maximum: number) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
// Destination paths must reject control characters before an OBS write.
// eslint-disable-next-line no-control-regex
const controls = /[\u0000-\u001f\u007f]/;
// Win32 also reserves superscript 1, 2, and 3 in COM/LPT device names.
const reservedDevice = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
export function obsScreenshotDirectoryFamily(
  directory: string,
): "posix" | "windows" {
  if (
    !directory ||
    directory.length > 2000 ||
    controls.test(directory) ||
    /[{}]/.test(directory)
  )
    throw new Error(
      "Use a literal absolute directory on the selected production computer.",
    );
  let parts: string[];
  let family: "posix" | "windows";
  if (/^[A-Za-z]:\\/.test(directory)) {
    family = "windows";
    parts = directory.slice(3).split("\\");
  } else if (directory.startsWith("\\\\") && !/^\\\\[?.]\\/.test(directory)) {
    family = "windows";
    parts = directory.slice(2).split("\\");
    if (!parts[0] || !parts[1])
      throw new Error("Use a fully qualified UNC directory.");
  } else if (directory.startsWith("/") && !directory.startsWith("//")) {
    family = "posix";
    parts = directory.slice(1).split("/");
  } else
    throw new Error("Use a rooted POSIX, Windows drive, or UNC directory.");
  if (
    parts.some(
      (part, index) =>
        part === "." || part === ".." || (!part && index !== parts.length - 1),
    )
  )
    throw new Error("Directory components cannot be empty or dot segments.");
  if (
    family === "windows" &&
    parts.some(
      (part) =>
        /[/:*?"<>|]/.test(part) ||
        /[. ]$/.test(part) ||
        reservedDevice.test(part),
    )
  )
    throw new Error("Use valid Windows directory components.");
  if (family === "posix" && directory.includes("\\"))
    throw new Error("Use unambiguous POSIX directory separators.");
  return family;
}
function filenameError(filename: string, format: string): string | undefined {
  if (
    !filename ||
    filename.length > 255 ||
    new TextEncoder().encode(filename).length > 255 ||
    controls.test(filename) ||
    /[\\/:*?"<>|{}]/.test(filename) ||
    /[. ]$/.test(filename) ||
    filename === "." ||
    filename === ".." ||
    reservedDevice.test(filename)
  )
    return "Use a single filename without separators, control characters, or reserved names.";
  if (!filename.toLowerCase().endsWith(`.${format}`))
    return `Use the .${format} filename extension.`;
}
export function automationObsScreenshotSchema(draft: boolean) {
  const name = draft ? text(200) : text(200).check(Schema.isMinLength(1));
  return Schema.Struct({
    type: Schema.Literal("screenshot"),
    target: Schema.Union([
      Schema.Struct({ type: Schema.Literal("scene"), scene: name }),
      Schema.Struct({ type: Schema.Literal("source"), scene: name, name }),
    ]),
    directory: text(2000),
    filename: text(2000),
    format: draft
      ? text(32)
      : Schema.String.check(Schema.isPattern(/^[a-z0-9]{1,32}$/)),
    size: Schema.optional(
      Schema.Literals(["exact", "original", "fit-width", "fit-height"]),
    ),
    quality: integer(-1, 100),
    width: integer(8, 4096),
    height: integer(8, 4096),
  }).check(
    Schema.makeFilter((operation) => {
      if (draft) return true;
      try {
        obsScreenshotDirectoryFamily(operation.directory);
      } catch {
        return "Use a literal absolute directory on the selected production computer.";
      }
      if (/\{\{[^{}]+\}\}/.test(operation.filename)) {
        const probe = operation.filename.replace(/\{\{[^{}]+\}\}/g, "value");
        return (
          filenameError(
            probe.endsWith(`.${operation.format}`)
              ? probe
              : `${probe}.${operation.format}`,
            operation.format,
          ) ?? true
        );
      }
      const error = filenameError(operation.filename, operation.format);
      if (error) return error;
      try {
        obsScreenshotPath(operation);
      } catch {
        return "Screenshot path exceeds 2000 characters.";
      }
      return true;
    }),
  );
}
export type AutomationObsScreenshot = Schema.Schema.Type<
  ReturnType<typeof automationObsScreenshotSchema>
>;
export function obsScreenshotPath(operation: AutomationObsScreenshot): string {
  const family = obsScreenshotDirectoryFamily(operation.directory);
  const error = filenameError(operation.filename, operation.format);
  if (error) throw new Error(error);
  const separator = family === "windows" ? "\\" : "/";
  const path =
    operation.directory +
    (operation.directory.endsWith(separator) ? "" : separator) +
    operation.filename;
  if (path.length > 2000)
    throw new Error("Screenshot path exceeds 2000 characters.");
  return path;
}
export function resolveObsScreenshot(
  operation: AutomationObsScreenshot,
): AutomationObsScreenshot {
  obsScreenshotPath(operation);
  return operation;
}
