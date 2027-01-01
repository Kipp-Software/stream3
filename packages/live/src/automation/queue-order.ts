import { asc, sql } from "drizzle-orm";
import { automationRuns } from "./schema.ts";
import { coreQueueOrder } from "./core-control-schema.ts";

// The priority is pinned at admission. Limit overtaking to five minutes of
// arrivals so a sustained burst cannot indefinitely postpone an older run.
// Explicit force and shuffle ranks take precedence over ordinary scheduling.
export const nextAutomationRunOrder = () => [
  sql`coalesce(
    (SELECT ${coreQueueOrder.rank} FROM ${coreQueueOrder} WHERE ${coreQueueOrder.runId} = ${automationRuns.id}),
    ${automationRuns.created} - CASE WHEN json_extract(${automationRuns.json}, '$.queuePriority') = 'high' THEN 300000 ELSE 0 END
  )`,
  asc(automationRuns.created),
  sql`rowid`,
];
