import type { StreamDeckOwner } from "../integrations/elgato-stream-deck.ts";
import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  canRunManuallyWithoutArguments,
  decodeInput,
  type AutomationFields,
  type AutomationControl,
} from "@stream3/contracts";
import {
  automationControls as controls,
  automationHotkeys as hotkeys,
  automationDeviceGrants as deviceGrants,
} from "./control-schema.ts";
import { devices } from "../remote/schema.ts";
import { automationRuns as runs } from "./schema.ts";
import { readAutomationCatalog } from "./catalog-reader.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
import {
  workflow,
  type Workflow,
  type WorkflowError,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlers } from "../api-router.ts";

type Invoke = (
  input: { id: string; requestId: string; fields: AutomationFields },
  authorize: Workflow<string>,
) => Workflow<{ runId: string | null }>;
export function automationControls(
  store: {
    orm: EffectSQLiteNodeDatabase;
    isAdministrator: (token: string) => boolean;
  },
  invoke: Invoke,
  authorizeRemote: (token: string) => Workflow<unknown> = () =>
    Effect.fail(new RequestError("Remote controls unavailable", 403)),
  streamDeck?: StreamDeckOwner,
) {
  const resolve = (token: string) =>
    workflow(
      Effect.gen(function* () {
        if (!token || token.length > 200)
          throw new RequestError("Invalid control token", 401);
        const grant = yield* store.orm
          .select()
          .from(controls)
          .where(eq(controls.hash, hash(token)))
          .get();
        if (grant) return { ...grant, source: `control:${grant.id}` };
        const device = yield* store.orm
          .select()
          .from(devices)
          .where(eq(devices.hash, hash(token)))
          .get();
        if (!device)
          throw new RequestError(
            "Control access has been revoked or is invalid",
            401,
          );
        yield* authorizeRemote(token);
        const permissions = yield* store.orm
          .select()
          .from(deviceGrants)
          .where(eq(deviceGrants.deviceId, device.id))
          .get();
        return {
          id: device.id,
          actionIds: permissions?.actionIds ?? [],
          source: `device:${device.id}`,
        };
      }),
    );
  const view = ({
    id,
    name,
    actionIds,
    createdAt,
  }: AutomationControl): AutomationControl => ({
    id,
    name,
    actionIds,
    createdAt,
  });
  const handlers = {
    "/api/controls/stream-deck/keys": () =>
      workflow(
        Effect.gen(function* () {
          const grants = yield* store.orm
            .select({
              id: controls.id,
              name: controls.name,
              actionIds: controls.actionIds,
            })
            .from(controls);
          return {
            decks: grants.flatMap((grant) => {
              const deck = streamDeck?.devices(grant.id);
              return deck ? [deck] : [];
            }),
            keys: grants.flatMap((grant) =>
              (streamDeck?.visibleKeys(grant.id) ?? [])
                .filter(
                  (key) =>
                    !key.actionId || grant.actionIds.includes(key.actionId),
                )
                .map((key) => ({
                  controlId: grant.id,
                  name: grant.name,
                  buttonId: key.buttonId,
                  actionId: key.actionId,
                })),
            ),
          };
        }),
      ),
    "/api/controls/eligible-actions": () =>
      workflow(
        Effect.gen(function* () {
          // Devices may also be authorized for Stream Deck triggers and observation.
          const actions = (yield* store.orm.transaction(() =>
            readAutomationCatalog(store.orm),
          )).items.map(({ definition, enabled }) => ({
            id: definition.id,
            name: definition.name,
            enabled,
          }));
          return { actions };
        }),
      ),
    "/api/controls/list": () =>
      workflow(
        Effect.gen(function* () {
          const paired = yield* store.orm.select().from(devices);
          const grants = yield* store.orm.select().from(deviceGrants);
          return {
            controls: (yield* store.orm.select().from(controls)).map(view),
            hotkeys: yield* store.orm.select().from(hotkeys),
            devices: paired.map((device) => ({
              id: device.id,
              name: device.name,
              actionIds:
                grants.find((grant) => grant.deviceId === device.id)
                  ?.actionIds ?? [],
            })),
          };
        }),
      ),
    "/api/controls/device-grant": (input) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const device = yield* store.orm
              .select({ id: devices.id })
              .from(devices)
              .where(eq(devices.id, input.deviceId))
              .get();
            if (!device)
              throw new RequestError("Paired device no longer exists", 404);
            const available = (yield* readAutomationCatalog(store.orm)).rows;
            const actionIds = [...new Set(input.actionIds)];
            if (actionIds.some((id) => !available.some((row) => row.id === id)))
              throw new RequestError("Select deployed actions");
            if (actionIds.length)
              yield* store.orm
                .insert(deviceGrants)
                .values({ deviceId: device.id, actionIds })
                .onConflictDoUpdate({
                  target: deviceGrants.deviceId,
                  set: { actionIds },
                });
            else
              yield* store.orm
                .delete(deviceGrants)
                .where(eq(deviceGrants.deviceId, device.id));
            return { ok: true as const };
          }),
        ),
      ),
    "/api/controls/create": (input) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            if (
              (yield* store.orm.select({ id: controls.id }).from(controls))
                .length >= 32
            )
              throw new RequestError("Use at most 32 control connections");
            const available = (yield* readAutomationCatalog(store.orm)).rows;
            const actionIds = [...new Set(input.actionIds)];
            if (actionIds.some((id) => !available.some((row) => row.id === id)))
              throw new RequestError("Select deployed actions");
            const token = randomBytes(32).toString("base64url");
            const control = {
              id: randomUUID(),
              name: input.name.trim() || "Controller",
              actionIds,
              createdAt: Date.now(),
            };
            yield* store.orm
              .insert(controls)
              .values({ ...control, hash: hash(token) });
            return { control, token };
          }),
        ),
      ),
    "/api/controls/revoke": ({ id }) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            yield* store.orm.delete(controls).where(eq(controls.id, id));
            return { ok: true as const };
          }),
        ),
      ),
    "/api/controls/hotkeys": (input) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const available = (yield* readAutomationCatalog(store.orm)).rows;
            if (
              new Set(input.hotkeys.map((key) => key.automationId)).size !==
                input.hotkeys.length ||
              new Set(input.hotkeys.map((key) => key.accelerator.toLowerCase()))
                .size !== input.hotkeys.length
            )
              throw new RequestError("Each action and shortcut must be unique");
            for (const key of input.hotkeys) {
              if (
                !/^(?:(?:CommandOrControl|Command|Control|Ctrl|Alt|Option|Shift|Super|Meta)\+)*(?:[A-Za-z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space|Enter|Escape|Up|Down|Left|Right)$/i.test(
                  key.accelerator,
                )
              )
                throw new RequestError(
                  "Use a shortcut such as CommandOrControl+Shift+1",
                );
              if (
                !available.some(
                  (row) =>
                    row.id === key.automationId &&
                    canRunManuallyWithoutArguments(row.json.definition),
                )
              )
                throw new RequestError(
                  "Shortcuts require an action with a manual trigger",
                );
            }
            yield* store.orm.delete(hotkeys);
            if (input.hotkeys.length)
              yield* store.orm.insert(hotkeys).values(input.hotkeys);
            return { ok: true as const };
          }),
        ),
      ),
  } satisfies Partial<EffectApiHandlers<WorkflowError>>;
  const request = (path: string, input: unknown, token: string) =>
    workflow(
      Effect.gen(function* () {
        const admin = store.isAdministrator(token);
        if (path === "/api/controls/invoke") {
          const body = decodeInput("/api/controls/invoke", input);
          return yield* invoke(
            body,
            admin
              ? Effect.succeed("local")
              : workflow(
                  Effect.gen(function* () {
                    const grant = yield* resolve(token);
                    if (!grant.actionIds.includes(body.id))
                      throw new RequestError(
                        "This control cannot run that action",
                        403,
                      );
                    return grant.source;
                  }),
                ),
          );
        }
        const grant = admin ? null : yield* resolve(token);
        if (
          path === "/api/controls/stream-deck/poll" ||
          path === "/api/controls/stream-deck/close"
        ) {
          if (!streamDeck || !grant || !grant.source.startsWith("control:"))
            throw new RequestError(
              "Use a scoped Stream Deck control token",
              403,
            );
          if (path === "/api/controls/stream-deck/poll")
            return yield* streamDeck.poll(grant, decodeInput(path, input));
          const body = decodeInput("/api/controls/stream-deck/close", input);
          return yield* streamDeck.close(grant.id, body.sessionId);
        }
        if (path === "/api/controls/actions") {
          decodeInput("/api/controls/actions", input);
          const rows = (yield* store.orm.transaction(() =>
            readAutomationCatalog(store.orm),
          )).rows;
          return {
            actions: rows
              .filter(
                (row) =>
                  (!grant || grant.actionIds.includes(row.id)) &&
                  canRunManuallyWithoutArguments(row.json.definition),
              )
              .map((row) => ({
                id: row.id,
                name: row.json.definition.name,
                enabled: row.json.enabled,
              })),
          };
        }
        if (path === "/api/controls/status") {
          const { id } = decodeInput("/api/controls/status", input);
          const row = yield* store.orm
            .select()
            .from(runs)
            .where(eq(runs.id, id))
            .get();
          if (!row || (grant && row.json.input.source !== grant.source))
            throw new RequestError("Run not found", 404);
          return {
            id: row.id,
            status: row.status,
            error:
              row.progress.error ??
              ("error" in row.json ? row.json.error : null),
          };
        }
        throw new RequestError("Unknown control operation", 404);
      }),
    );
  return { handlers, request };
}
