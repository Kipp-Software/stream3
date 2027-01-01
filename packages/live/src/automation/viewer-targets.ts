import * as Effect from "effect/Effect";
import { sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import {
  viewerPopulation,
  type ViewerQuery,
  type ViewerEntry,
  type AutomationValue,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { AutomationValues } from "./values.ts";

type Selection = Pick<
  ViewerQuery,
  "population" | "userIds" | "platform" | "accountId" | "key"
>;
export function viewerScope(op: Selection) {
  return (
    (viewerPopulation(op.population).temporary ? "temporary:" : "") +
    "viewer:" +
    op.platform +
    ":"
  );
}

// Freeze the same identities for the page reader and the batch writer. Only
// revision metadata crosses into SQLite for temporary variables.
export const viewerTargets = Effect.fn(function* (
  db: Db,
  owner: AutomationValues,
  op: Selection,
  readValues = false,
  includeAliases = false,
) {
  const { temporary, selected, roster, includeMissing } = viewerPopulation(
    op.population,
  );
  const prefix = viewerScope(op);
  const transient = temporary
    ? owner.temporaryViewers(op.platform, op.key)
    : undefined;
  const values = transient
    ? sql`select key as user_id, value as revision, null as data from json_each(${JSON.stringify(Object.fromEntries(Array.from(transient, ([id, row]) => [id, row.mutationId])))})`
    : sql`select substr(v.scope,${prefix.length + 1}) as user_id,r.mutation_id as revision,${readValues ? sql`v.value` : sql`null`} as data
           from automation_values v join automation_value_versions r on r.scope=v.scope and r.key=v.key
           where v.key=${op.key} and substr(v.scope,1,${prefix.length})=${prefix}`;
  const targets = selected
    ? sql`select value as user_id from json_each(${JSON.stringify(op.userIds)})`
    : includeMissing
      ? sql`select user_id from roster`
      : sql`select user_id from holders`;
  const aliases = includeAliases
    ? sql`(select json_group_array(json_object('name',substr(coalesce(a.name,''),1,256),'login',substr(coalesce(a.login,''),1,256),'observedAt',a.observed_at) order by a.observed_at desc) from observed_viewer_aliases a where a.platform=u.platform and a.account_id=u.account_id and a.user_id=u.user_id)`
    : sql`null`;
  const rows = yield* db.all<{
    userId: string;
    login: string | null;
    name: string | null;
    revision: string | null;
    data: string | null;
    aliases: string | null;
  }>(sql`
    with holders as materialized (${values}),
    roster as (select * from observed_known_users where platform=${op.platform} and account_id=${op.accountId}),
    targets as (${targets})
    select t.user_id as userId,u.login,u.name,h.revision,h.data,${aliases} as aliases from targets t
    left join holders h on h.user_id=t.user_id
    ${roster ? sql`join` : sql`left join`} roster u on u.user_id=t.user_id
    order by t.user_id limit 50001`);
  if (rows.length > 50000)
    throw new RequestError(
      "More than 50,000 viewers. Narrow the selection.",
      409,
    );
  return rows.map((row) => ({
    userId: row.userId,
    login: row.login,
    name: row.name,
    aliases: row.aliases
      ? (JSON.parse(row.aliases) as ViewerEntry["aliases"])
      : undefined,
    revision: row.revision ?? "",
    value: !readValues
      ? null
      : transient
        ? (transient.get(row.userId)?.value ?? null)
        : row.data === null
          ? null
          : (JSON.parse(row.data) as AutomationValue),
  }));
});
