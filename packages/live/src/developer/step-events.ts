import type { AutomationRun } from "@stream3/contracts";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { developerGrants } from "./schema.ts";
import { automationRuns } from "../automation/schema.ts";
import { appendDeveloperEvent } from "./events.ts";
import * as Effect from "effect/Effect";

type Log = AutomationRun["log"][number];
type Source = {
  actionId: string;
  revision: number;
  stepId?: string;
  owner: string;
};
/** Read only the pinned source, and only when a live grant requests it.
 * A called action is a different authority even if compiled into this plan. */
export const observedSteps = () => sql<number>`exists(
 select 1 from ${developerGrants} as g, json_each(g.events, '$.stepActionIds') as target
 where g.expires_at > ${Date.now()} and target.value=json_extract(${automationRuns.json},'$.automationId')
)`;
export const observedStep = (index: number) =>
  sql<Source | null>`case when ${observedSteps()} and not json_extract(${automationRuns.json},'$.dryRun')
 then json_object('actionId',json_extract(${automationRuns.json},'$.automationId'),
 'revision',json_extract(${automationRuns.json},'$.revision'),
 'stepId',json_extract(${automationRuns.json},${"$.sources[" + index + "].stepId"}),'owner',json_extract(${automationRuns.json},${"$.sources[" + index + "].automationId"})) end`.mapWith(
    (value: unknown) =>
      typeof value === "string" ? (JSON.parse(value) as Source) : null,
  );

export function publishStep(
  orm: Parameters<typeof appendDeveloperEvent>[0],
  runId: string,
  source: Source | null,
  entry: Log,
  previous?: Log["status"],
) {
  if (
    !source?.stepId ||
    source.owner !== source.actionId ||
    entry.status === previous ||
    entry.status === "planned"
  )
    return Effect.void;
  return appendDeveloperEvent(orm, {
    type: "step.lifecycle",
    version: 1,
    id: randomUUID(),
    occurredAt: entry.finishedAt ?? entry.at,
    data: {
      actionId: source.actionId,
      runId,
      revision: source.revision,
      stepId: source.stepId,
      index: entry.index,
      status: entry.status,
    },
  });
}
