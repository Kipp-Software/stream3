import * as Schema from "effect/Schema";
import { directoryKey } from "../community/directories";

const str = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const range = (minimum: number, maximum: number) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const binding = {
  appId: str(80).check(Schema.isMinLength(1)),
  directory: directoryKey,
};
const filename = str(160).check(Schema.isMinLength(1));
const text = str(10000);
const image = { appId: binding.appId, media: directoryKey };
export const appFileOperations = {
  "app-sound-play": Schema.Struct({
    type: Schema.Literal("app-sound-play"),
    appId: binding.appId,
    sound: directoryKey,
    name: str(160),
    volume: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    replace: Schema.Boolean,
    wait: Schema.Boolean,
  }),
  "app-image-open": Schema.Struct({
    type: Schema.Literal("app-image-open"),
    ...image,
    name: str(160),
    style: Schema.Literals(["original", "square", "print"]),
    version: Schema.optional(
      str(64).check(Schema.isPattern(/^[a-f0-9]{64}$/u)),
    ),
    presentation: Schema.optional(str(200).check(Schema.isMinLength(1))),
  }),
  "app-image-discord": Schema.Struct({
    type: Schema.Literal("app-image-discord"),
    ...image,
    handle: str(512).check(Schema.isMinLength(1)),
    content: str(2000).check(Schema.isMinLength(1)),
    confirmPreview: Schema.optional(Schema.Boolean),
    username: Schema.optional(str(80)),
    avatarUrl: Schema.optional(str(2000)),
  }),
  "app-file-processes": Schema.Struct({
    type: Schema.Literal("app-file-processes"),
    ...binding,
  }),
  "app-file-list": Schema.Struct({
    type: Schema.Literal("app-file-list"),
    ...binding,
    cursor: str(160),
    inspect: Schema.optional(Schema.Boolean),
  }),
  "app-file-read": Schema.Struct({
    type: Schema.Literal("app-file-read"),
    ...binding,
    name: filename,
  }),
  "app-file-write": Schema.Struct({
    type: Schema.Literal("app-file-write"),
    ...binding,
    name: filename,
    text,
    overwrite: Schema.Boolean,
  }),
  "app-image-resize": Schema.Struct({
    type: Schema.Literal("app-image-resize"),
    ...binding,
    name: filename,
    output: filename,
    width: range(160, 3840),
    quality: range(1, 100),
    limitKiB: range(0, 12288),
    overwrite: Schema.Boolean,
  }),
};
export type AppFileOperation =
  (typeof appFileOperations)[keyof typeof appFileOperations]["Type"];
const policy = { effect: "write", retry: "never" } as const;
const read = { effect: "read", retry: "safe" } as const;
const bytes = Schema.Number;
export const appFileCatalog = {
  "app-sound-play": {
    output: Schema.Struct({ found: Schema.Boolean, completed: Schema.Boolean }),
    policy,
  },
  "app-image-open": {
    output: Schema.Struct({
      handle: str(36),
      bytes,
      width: Schema.Number,
      height: Schema.Number,
      expiresAt: Schema.Number,
      display: Schema.Boolean,
      canUpload: Schema.Boolean,
      mime: Schema.Literals(["image/jpeg", "image/png"]),
    }),
    policy: read,
  },
  "app-image-discord": {
    output: Schema.Struct({ message_id: str(20), confirmed: Schema.Boolean }),
    policy,
  },
  "app-file-processes": {
    output: Schema.Struct({
      items: Schema.mutable(
        Schema.Array(Schema.Struct({ executable: str(200), folder: str(200) })),
      ).check(Schema.isMaxLength(40)),
      truncated: Schema.Boolean,
    }),
    policy: read,
  },
  "app-file-list": {
    output: Schema.Struct({
      names: Schema.mutable(Schema.Array(filename)).check(
        Schema.isMaxLength(20),
      ),
      nextCursor: Schema.NullOr(filename),
      files: Schema.optional(
        Schema.mutable(
          Schema.Array(
            Schema.Struct({
              name: filename,
              bytes,
              version: str(64),
              ready: Schema.Boolean,
            }),
          ),
        ).check(Schema.isMaxLength(20)),
      ),
    }),
    policy: read,
  },
  "app-file-read": { output: Schema.Struct({ text, bytes }), policy: read },
  "app-file-write": { output: Schema.Struct({ bytes }), policy },
  "app-image-resize": {
    output: Schema.Struct({
      bytes,
      width: Schema.Number,
      height: Schema.Number,
    }),
    policy,
  },
};
export type AppFileResult =
  (typeof appFileCatalog)[keyof typeof appFileCatalog]["output"]["Type"];
