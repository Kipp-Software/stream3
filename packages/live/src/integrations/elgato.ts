import { mockServer } from "@stream3/providers/testing-transport";
import { eq } from "drizzle-orm";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { elgatoDeckSettings } from "./elgato-settings-schema.ts";
import type { ElgatoIntegrations, ElgatoSetup } from "@stream3/contracts";
import { makeElgatoStudio } from "./elgato-studio.ts";
import { makeCameraHub } from "./elgato-camera-hub.ts";
import {
  isElgatoStudioOperation,
  isCameraHubOperation,
  isWaveLinkOperation,
  isControlCenterOperation,
  isWaveLink3Operation,
  isStreamDeckOperation,
  isElgatoMcpOperation,
  type ElgatoOperation,
  type AutomationInput,
} from "@stream3/contracts";
import { makeWaveLink } from "./elgato-wave-link.ts";

import * as Effect from "effect/Effect";

import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { Workflow } from "@stream3/workflows";
import { makeControlCenter } from "./elgato-control-center.ts";
import { makeWaveLink3 } from "./elgato-wave-link-3.ts";
import { makeStreamDeck } from "./elgato-stream-deck.ts";
import { makeElgatoMcp } from "./elgato-mcp.ts";
export const makeElgato = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
}) {
  const studio = yield* makeElgatoStudio(options);
  const cameraHub = yield* makeCameraHub(options);
  const controlCenter = yield* makeControlCenter(options);
  const waveLink = yield* makeWaveLink(options);
  const waveLink3 = yield* makeWaveLink3(options);
  const streamDeck = yield* makeStreamDeck(options);
  const mcp = yield* makeElgatoMcp(
    mockServer() && process.env.STREAM3_MOCK_MCP
      ? { path: process.env.STREAM3_MOCK_MCP }
      : {},
  );
  const settings = workflow(
    Effect.gen(function* () {
      const deck = yield* options.orm
        .select()
        .from(elgatoDeckSettings)
        .where(eq(elgatoDeckSettings.id, 1))
        .get();
      return {
        studio: studio.settings(),
        camera: cameraHub.settings(),
        wave: waveLink.settings(),
        wave3: waveLink3.settings(),
        lights: controlCenter.settings(),
        deck: {
          revision: deck?.revision ?? 0,
          configuration: {
            enabled: deck?.enabled ?? false,
            mcp: deck?.mcp ?? false,
          },
        },
      } satisfies ElgatoIntegrations;
    }),
  );
  const configure = (input: ElgatoSetup) =>
    workflow(
      Effect.gen(function* () {
        switch (input.type) {
          case "studio-configure":
            yield* studio.execute(input);
            break;
          case "camera-hub-configure":
            yield* cameraHub.execute(input);
            break;
          case "wave-link-configure":
            yield* waveLink.execute(input);
            break;
          case "wave-link-3-configure":
            yield* waveLink3.execute(input);
            break;
          case "control-center-configure":
          case "control-center-remove":
            yield* controlCenter.execute(input);
            break;
          case "stream-deck-configure":
            yield* options.orm.transaction((tx) =>
              workflow(
                Effect.gen(function* () {
                  const row = yield* tx
                    .select()
                    .from(elgatoDeckSettings)
                    .where(eq(elgatoDeckSettings.id, 1))
                    .get();
                  if ((row?.revision ?? 0) !== input.expectedRevision)
                    return yield* Effect.fail(
                      new RequestError(
                        "Stream Deck settings changed. Reload settings and try again.",
                        409,
                      ),
                    );
                  const value = {
                    id: 1,
                    revision: input.expectedRevision + 1,
                    ...input.configuration,
                  };
                  yield* tx
                    .insert(elgatoDeckSettings)
                    .values(value)
                    .onConflictDoUpdate({
                      target: elgatoDeckSettings.id,
                      set: value,
                    });
                }),
              ),
            );
            break;
        }
        return yield* settings;
      }),
    );
  return {
    settings,
    configure,
    streamDeck,
    execute: (
      operation: ElgatoOperation,
      automationId: string,
      requestId: string,
    ) => {
      if (isElgatoStudioOperation(operation)) return studio.execute(operation);
      if (isCameraHubOperation(operation)) return cameraHub.execute(operation);
      if (isWaveLinkOperation(operation)) return waveLink.execute(operation);
      if (isControlCenterOperation(operation))
        return controlCenter.execute(operation);
      if (isWaveLink3Operation(operation)) return waveLink3.execute(operation);
      if (isStreamDeckOperation(operation))
        return streamDeck.execute(operation, automationId, requestId);
      if (isElgatoMcpOperation(operation)) return mcp.execute(operation);
      return Effect.die(new Error("Unknown Elgato operation"));
    },
  };
});
