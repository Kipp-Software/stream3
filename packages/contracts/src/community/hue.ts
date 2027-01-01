import * as Schema from "effect/Schema";
import {
  resourceFields,
  resourceSnapshotSchema,
} from "../integrations/resources";
import type { CommunitySetting } from "./settings";
import type { CommunityRequest } from "./requests";

/** Device addresses are owner input only. Do not pass them through URL parsing or DNS. */
export function privateBridgeAddress(address: string) {
  const parts = address.split(".");
  if (
    parts.length !== 4 ||
    parts.some(
      (part) => !/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255,
    )
  )
    return false;
  const [first, second] = parts.map(Number);
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}
export const HueAddressSchema = Schema.String.check(
  Schema.makeFilter(
    (value) =>
      privateBridgeAddress(value) ||
      "Enter a private IPv4 address without a port.",
  ),
);
export const HueCertificateSchema = Schema.Struct({
  address: HueAddressSchema,
  fingerprint: Schema.String.check(Schema.isPattern(/^[A-F0-9]{64}$/u)),
  identity: Schema.String.check(Schema.isMaxLength(120)),
});
export const HueDeclarationSchema = Schema.Struct({
  requestId: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_-]{0,59}$/u)),
  credential: Schema.String.check(
    Schema.isPattern(/^[a-z][a-z0-9_.-]{0,79}$/u),
  ),
});
const name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80));
const id = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
);
export const HueResourceSchema = Schema.Union([
  Schema.Struct({
    ...resourceFields("light"),
    id,
    name,
    color: Schema.Boolean,
    dimming: Schema.Boolean,
  }),
  Schema.Struct({
    ...resourceFields("switch"),
    id,
    name,
    button: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 255 })),
  }),
]);
export type HueResource = typeof HueResourceSchema.Type;
export const HueResourcesSchema = resourceSnapshotSchema(HueResourceSchema);
export const HueApprovalSchema = Schema.Struct({
  ...HueCertificateSchema.fields,
  resources: Schema.Array(HueResourceSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(64),
  ),
  approved: Schema.Literal(true),
});
export const HueSelectionSchema = Schema.Struct({
  ticket: Schema.String.check(Schema.isUUID()),
  selected: Schema.Array(id).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(64),
  ),
});
export const HueConnectSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("pair"),
    certificate: HueCertificateSchema,
  }),
  Schema.Struct({ type: Schema.Literal("refresh") }),
]);
export const HueCommandSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("resources") }),
  Schema.Struct({
    type: Schema.Literal("set"),
    light: id,
    on: Schema.Literal(false),
  }),
  Schema.Struct({
    type: Schema.Literal("set"),
    light: id,
    on: Schema.Literal(true),
    hue: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65535 })),
    ),
    sat: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 254 })),
    ),
    bri: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 254 })),
    ),
  }),
]);
export function readHueCommand(input: { parameters: object; body?: unknown }) {
  const command = Schema.decodeUnknownSync(HueCommandSchema)(input.body, {
    onExcessProperty: "error",
  });
  if (
    Object.keys(input.parameters).length ||
    (command.type === "set" &&
      command.on &&
      (command.hue === undefined) !== (command.sat === undefined))
  )
    throw Error(
      "Choose Hue light settings. Supply hue and saturation together.",
    );
  return command;
}
export const HueSwitchSchema = Schema.Struct({
  switchId: id,
  action: Schema.Literals([
    "initial_press",
    "repeat",
    "short_release",
    "long_press",
    "long_release",
    "double_short_release",
  ]),
});
export type HueSwitch = typeof HueSwitchSchema.Type;
export type HueCommand = typeof HueCommandSchema.Type;
export type HueCertificate = typeof HueCertificateSchema.Type;
export type HueDeclaration = typeof HueDeclarationSchema.Type;
export type HueApproval = typeof HueApprovalSchema.Type;

export function hueDeclarationError(
  hue: HueDeclaration | undefined,
  fields: readonly CommunitySetting[],
  requests: readonly CommunityRequest[],
) {
  if (!hue) return;
  if (
    !fields.some(
      (f) => f.type === "secret" && f.key === hue.credential && f.required,
    )
  )
    return "Declare a required, always visible Hue credential.";
  if (
    requests.some(
      (r) => r.id === hue.requestId || r.secret?.settingKey === hue.credential,
    )
  )
    return "Reserve both the Hue request ID and credential for that device.";
}
