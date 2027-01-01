import * as Schema from "effect/Schema";

const label = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256),
);

/** A resource is identified within its connection by (kind, id). Names are for display only. */
export function resourceFields<const K extends string>(kind: K) {
  return { kind: Schema.Literal(kind), id: label, name: label };
}
export type IntegrationResource = Readonly<{
  kind: string;
  id: string;
  name: string;
}>;
export const resourceRevision = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{16}$/u),
);

export function resourceSnapshotSchema<S extends Schema.Top>(item: S) {
  return Schema.Struct({
    revision: resourceRevision,
    resources: Schema.Array(item).check(Schema.isMaxLength(2000)),
  });
}

/** A content change marker for ordered, normalized values. Never use for authorization. */
export function snapshotRevision(value: unknown) {
  const json = JSON.stringify(value);
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < json.length; i++) {
    a = Math.imul(a ^ json.charCodeAt(i), 16777619);
    b = Math.imul(b ^ json.charCodeAt(i), 0x5bd1e995);
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}

export function resourceSnapshot<T extends IntegrationResource>(
  resources: readonly T[],
) {
  const keys = new Set<string>();
  for (const item of resources) {
    const key = JSON.stringify([item.kind, item.id]);
    if (keys.has(key))
      throw new Error("Resource IDs must be unique within their kind.");
    keys.add(key);
  }
  return { revision: snapshotRevision(resources), resources };
}

export const resourcePageFields = {
  offset: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1999 })),
  ),
  revision: Schema.optional(resourceRevision),
};
export type ResourcePageInput = { offset?: number; revision?: string };
/** Never join pages from different observations. A missing page requires a fresh read. */
export function resourcePage<T extends IntegrationResource>(
  snapshot: { revision: string; resources: readonly T[] },
  input: ResourcePageInput,
  limit: number,
) {
  const offset = input.offset ?? 0;
  if (
    (offset > 0 || input.revision !== undefined) &&
    input.revision !== snapshot.revision
  )
    return;
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    (offset > 0 && offset >= snapshot.resources.length) ||
    !Number.isSafeInteger(limit) ||
    limit < 1
  )
    return;
  const resources = snapshot.resources.slice(offset, offset + limit);
  const end = offset + resources.length;
  return {
    revision: snapshot.revision,
    resources,
    nextOffset: end < snapshot.resources.length ? end : null,
  };
}
