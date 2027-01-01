import { createPublicKey, verify } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import { workflow, type Workflow } from "@stream3/workflows";
export type AccessOwner = {
  readonly state: {
    hostId: string;
    remoteEnabled: boolean;
    testEntitlement: boolean;
  };
  role: (token: string) => Workflow<"admin" | "remote" | null>;
  isAdministrator: (token: string) => boolean;
};

const decodeLicense = Schema.decodeUnknownSync(
  Schema.Struct({
    hostId: Schema.String,
    product: Schema.Literal("remote"),
    expiresAt: Schema.Number,
  }),
);

export function entitled(store: AccessOwner) {
  if (process.env.STREAM3_DEMO_BILLING === "1" && store.state.testEntitlement)
    return true;
  try {
    const [payload, sig] = (process.env.STREAM3_REMOTE_LICENSE || "").split(
      ".",
    );
    const key = process.env.STREAM3_LICENSE_PUBLIC_KEY;
    if (!key || !payload || !sig) return false;
    const claims = decodeLicense(
      JSON.parse(Buffer.from(payload, "base64url").toString()),
    );
    return (
      claims.hostId === store.state.hostId &&
      claims.product === "remote" &&
      claims.expiresAt > Date.now() &&
      verify(
        null,
        Buffer.from(payload),
        createPublicKey(key),
        Buffer.from(sig, "base64url"),
      )
    );
  } catch {
    return false;
  }
}
export function authorizeHost(
  store: AccessOwner,
  token: string,
  viaRemote = false,
) {
  return workflow(
    Effect.gen(function* () {
      const role = yield* store.role(token);
      if (!role)
        return yield* Effect.fail(
          new RequestError("Authentication required", 401),
        );
      if (viaRemote && role === "admin")
        return yield* Effect.fail(
          new RequestError("Desktop administration is local only", 403),
        );
      if (role === "remote" && (!store.state.remoteEnabled || !entitled(store)))
        return yield* Effect.fail(
          new RequestError(
            "Remote add-on is inactive. The local show continues.",
            403,
          ),
        );
      return role;
    }),
  );
}
/** Local administration shares one role lookup and rejects remote transport. */
export function authorizeLocalAdmin(
  store: AccessOwner,
  token: string,
  viaRemote: boolean,
  area: string,
) {
  return authorizeHost(store, token, viaRemote).pipe(
    Effect.flatMap((role) =>
      role === "admin"
        ? Effect.void
        : Effect.fail(new RequestError(`${area} is local only`, 403)),
    ),
  );
}

/** Scoped grants have their own token owner; host transport restrictions still apply. */
export function authorizeControlTransport(
  store: AccessOwner,
  token: string,
  viaRemote: boolean,
) {
  return Effect.suspend(() => {
    if (!viaRemote) return Effect.void;
    if (store.isAdministrator(token))
      return Effect.fail(
        new RequestError("Desktop administration is local only", 403),
      );
    if (!store.state.remoteEnabled || !entitled(store))
      return Effect.fail(new RequestError("Remote add-on is inactive", 403));
    return Effect.void;
  });
}
