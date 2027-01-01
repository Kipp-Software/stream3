import {
  acceptsCustomFields,
  isAutomationScalar,
  isAutomationValue,
  isConnectorOperation,
} from "@stream3/contracts";
import type { ConnectorExecute } from "../integrations/connector-session.ts";
import { currencyBalance, spendCurrency, drainDeliveries } from "../loyalty.ts";
import { getAudienceStats, audienceHistory } from "../audience.ts";
import type { ChatFeed } from "../chat/service.ts";
import type { viewerWorkflows } from "./viewer-work.ts";
import { viewerBatch } from "./collection-batch.ts";
import { queryAudience } from "./audience-query.ts";
import type { Workflow } from "@stream3/workflows";
import type { messageDeletion } from "./delete-message.ts";
import { viewerQueries } from "./viewer-query.ts";
import { automationStorage } from "./storage.ts";
import * as Effect from "effect/Effect";
import { randomUUID } from "node:crypto";
import type {
  AutomationCoreOperation,
  AutomationRuntimeFields,
  OwnerMessageReference,
  CommunityRequestInput,
  AppFileOperation,
  AppFileResult,
  CommunityRequestOutput,
  CommunitySettingValues,
  AutomationInput,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EventResources } from "../event-resources.ts";
import type { AutomationValues } from "./values.ts";
import { makeUserGroups } from "../user-groups.ts";
import { stageAutomationInputs } from "./event-intake.ts";
import { companionPublisher } from "../developer/companion.ts";
import type { ReadProviderSnapshot } from "./provider-snapshots.ts";
export function automationCore(
  store: EventResources,
  values: AutomationValues,
  settings: (appId: string) => Workflow<CommunitySettingValues>,
  request: (input: CommunityRequestInput) => Workflow<CommunityRequestOutput>,
  removeMessage?: ReturnType<typeof messageDeletion>,
  appFile?: (operation: AppFileOperation) => Workflow<AppFileResult>,
  invokeSlot?: (
    operation: Extract<
      AutomationCoreOperation,
      { type: "community-action" | "community-timer" }
    >,
    parentId: string,
    identity: string,
  ) => Workflow<AutomationRuntimeFields>,
  readView?: (
    op: Extract<AutomationCoreOperation, { type: "view-query" }>,
    parentId: string,
  ) => Workflow<AutomationRuntimeFields>,
  ownerMessages?: ChatFeed["ownerMessages"],
  snapshots?: ReadProviderSnapshot,
  connector?: ConnectorExecute,
  viewerWorker?: ReturnType<typeof viewerWorkflows>["submit"],
) {
  const viewers = viewerQueries(store, values);
  const groups = makeUserGroups(store.orm);
  const storage = automationStorage(store);
  return {
    tick: (now: number) =>
      workflow(
        Effect.gen(function* () {
          const jobs = yield* storage.tick(now);
          yield* drainDeliveries(store.orm, now, (work) =>
            values.withDelivery(work),
          );
          return jobs;
        }),
      ),
    execute: (
      operation: AutomationCoreOperation,
      input: AutomationInput,
      automationId: string,
      selectedMessage?: OwnerMessageReference,
      parentId?: string,
      identity?: string,
    ) =>
      workflow(
        Effect.gen(function* () {
          if (isConnectorOperation(operation)) {
            if (!connector)
              throw new RequestError(
                "Integration unavailable in this host.",
                409,
              );
            return yield* connector(operation);
          }
          if (
            operation.type === "community-action" ||
            operation.type === "community-timer"
          ) {
            if (!invokeSlot || !parentId || !identity)
              throw new RequestError("No active app target", 403);
            return yield* invokeSlot(operation, parentId, identity);
          }
          if (
            operation.type === "app-whisper-code" ||
            operation.type === "app-whisper-session"
          )
            throw new RequestError(
              "A lobby operation requires an authenticated app run.",
              403,
            );
          if (
            operation.type === "broadcast-snapshot" ||
            operation.type === "emote-catalog"
          ) {
            if (!snapshots)
              throw new RequestError("Snapshot service unavailable.", 409);
            return yield* snapshots(operation);
          }
          if (operation.type === "chat-retained") {
            if (!ownerMessages)
              throw new RequestError("Chat authority unavailable", 409);
            // Consult only authorized, non-deleted entries. Do not expose message content or identifiers.
            const visible = new Set(
              ownerMessages().map(({ message }) => message.id),
            );
            return { retained: operation.ids.map((id) => visible.has(id)) };
          }
          if (operation.type === "delete-message") {
            if (!removeMessage)
              throw new RequestError("Chat authority unavailable", 409);
            return yield* removeMessage(operation, input, selectedMessage);
          }
          if (operation.type === "view-query") {
            if (!readView || !parentId)
              throw new RequestError(
                "Use an installed app view-query action.",
                403,
              );
            return yield* readView(operation, parentId);
          }
          if (operation.type === "audience-stats")
            return yield* getAudienceStats(store.orm, operation);
          if (operation.type === "audience-history")
            return yield* audienceHistory(store.orm, operation);
          if (operation.type === "currency-get")
            return yield* currencyBalance(store.orm, operation);
          if (operation.type === "currency-spend")
            return yield* values.withDelivery((publish) =>
              spendCurrency(store.orm, operation, publish, Date.now(), {
                input,
                automationId,
              }),
            );
          if (operation.type === "audience-query")
            return yield* queryAudience(store.orm, operation);
          if (operation.type === "viewer-batch")
            return viewerWorker
              ? yield* viewerWorker(operation, input, automationId, parentId)
              : yield* viewerBatch(
                  store.orm,
                  values,
                  operation,
                  input,
                  automationId,
                );
          if (operation.type === "viewer-query")
            return yield* viewers.query(operation);
          if (operation.type === "viewer-delete")
            return yield* viewers.remove(operation, input, automationId);
          if (
            operation.type === "collection-query" ||
            operation.type === "collection-transaction" ||
            operation.type === "collection-batch" ||
            operation.type === "collection-get" ||
            operation.type === "collection-list" ||
            operation.type === "collection-mutate" ||
            operation.type === "job-schedule" ||
            operation.type === "job-cancel" ||
            operation.type === "job-list"
          )
            return yield* storage.execute(operation);
          if (
            "directory" in operation ||
            "media" in operation ||
            operation.type === "app-sound-play"
          ) {
            if (!appFile)
              throw new RequestError("Connected folders unavailable", 409);
            return yield* appFile(operation);
          }
          if (operation.type === "community-request") {
            return yield* request(operation);
          }
          if (operation.type === "community-settings") {
            return { values: yield* settings(operation.appId) };
          }
          if (operation.type === "user-in-group")
            return yield* groups.membership(operation);
          if (operation.type === "user-group-members")
            return yield* groups.membersSnapshot(
              operation.groupName,
              operation.cursor,
            );
          if (operation.type === "clear-temporary")
            return yield* values.clearTemporary(operation.scope, {
              input,
              automationId,
            });
          if (!operation.name.trim())
            throw new RequestError("Enter a custom event name", 422);
          if (
            operation.contract &&
            !acceptsCustomFields(operation.contract, operation.fields)
          )
            throw new RequestError(
              "Event fields must match the declared types.",
              422,
            );
          let shared: AutomationRuntimeFields | undefined;
          if (operation.share) {
            shared = Object.fromEntries(
              operation.share.map((key) => [key, operation.fields[key]]),
            );
            if (
              operation.share.some(
                (key) =>
                  !Object.hasOwn(operation.fields, key) ||
                  key === "name" ||
                  key === "__proto__" ||
                  (!isAutomationScalar(operation.fields[key]) &&
                    !Object.hasOwn(operation.contract ?? {}, key)),
              ) ||
              !isAutomationValue(shared)
            )
              throw new RequestError(
                "Share existing scalar fields or explicitly declared lists and objects up to 64 KiB.",
                422,
              );
          }
          const chain = [
            ...new Set([...(input.valueTriggerChain ?? []), automationId]),
          ];
          if (chain.length >= 64)
            throw new RequestError("Custom event chain limit reached", 409);
          const accepted = yield* store.orm.transaction(() =>
            Effect.gen(function* () {
              const companion = yield* companionPublisher(
                store.orm,
                input,
                automationId,
              );
              return yield* stageAutomationInputs(
                store.orm,
                [
                  {
                    id: randomUUID(),
                    type: "event",
                    source: "core",
                    event: "custom",
                    userId: "",
                    ...(companion ? { companion } : {}),
                    valueTriggerChain: chain,
                    fields: { ...operation.fields, name: operation.name },
                  },
                ],
                store.events.conditionFields(),
                undefined,
                undefined,
                shared,
              );
            }),
          );
          return { accepted };
        }),
      ),
  };
}
