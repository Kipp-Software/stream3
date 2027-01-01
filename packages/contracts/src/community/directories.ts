import * as Schema from "effect/Schema";

export const directoryKey = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_-]{0,59}$/u),
  Schema.makeFilter(
    (key) =>
      !["constructor", "prototype"].includes(key) || "Reserved folder ID",
  ),
);
export const CommunityDirectorySchema = Schema.Struct({
  id: directoryKey,
  label: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  types: Schema.Array(
    Schema.Literals([
      "csv",
      "json",
      "txt",
      "png",
      "jpg",
      "jpeg",
      "mp3",
      "wav",
      "process",
    ]),
  ).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(8),
    Schema.makeFilter(
      (types) =>
        new Set(types).size === types.length || "File types must be unique",
    ),
  ),
  recursiveAudio: Schema.optional(Schema.Boolean),
  read: Schema.Boolean,
  write: Schema.Literals(["none", "create", "replace"]),
}).check(
  Schema.makeFilter((directory) =>
    directory.types.includes("process")
      ? (directory.types.length === 1 &&
          !directory.read &&
          directory.write === "none" &&
          !directory.recursiveAudio) ||
        "Process observation must be approved separately from file access."
      : directory.recursiveAudio &&
          (!directory.read ||
            !directory.types.some((type) => type === "wav" || type === "mp3"))
        ? "Recursive audio needs read access to WAV or MP3"
        : directory.read ||
          directory.write !== "none" ||
          "Choose read or write access",
  ),
);
export type CommunityDirectory = typeof CommunityDirectorySchema.Type;

export const CommunityDirectoriesSchema = Schema.Array(
  CommunityDirectorySchema,
).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(8),
  Schema.makeFilter(
    (values) =>
      new Set(values.map((d) => d.id)).size === values.length ||
      "Folder IDs must be unique",
  ),
);
export const CommunityDirectoryBindingsSchema = Schema.Array(
  Schema.Struct({
    ...CommunityDirectorySchema.fields,
    folder: Schema.NullOr(Schema.String.check(Schema.isMaxLength(256))),
  }),
).check(Schema.isMaxLength(8));

export function directoryAccess(directory: CommunityDirectory) {
  if (directory.types.includes("process"))
    return "Observe running executable names and immediate game folder names only. No file access.";
  return (
    [
      directory.read ? "read" : "",
      directory.recursiveAudio ? "play matching audio in subfolders" : "",
      directory.write === "replace"
        ? "create and replace"
        : directory.write === "create"
          ? "create only"
          : "",
    ]
      .filter(Boolean)
      .join(", ") +
    " · " +
    directory.types.join(", ")
  );
}
export function directoryAllows(
  directory: CommunityDirectory,
  operation: string,
) {
  const text = directory.types.some(
    (t) => t === "csv" || t === "json" || t === "txt",
  );
  switch (operation) {
    case "app-file-processes":
      return (
        directory.types.length === 1 &&
        directory.types[0] === "process" &&
        !directory.read &&
        directory.write === "none"
      );
    case "app-file-list":
      return directory.read;
    case "app-file-read":
      return directory.read && text;
    case "app-file-write":
      return directory.write !== "none" && text;
    case "app-image-resize":
      return (
        directory.read &&
        directory.write !== "none" &&
        directory.types.some((t) => t === "jpg" || t === "jpeg")
      );
    default:
      return false;
  }
}
