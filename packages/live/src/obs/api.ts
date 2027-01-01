import {
  pressSourceButton,
  sourceCatalog,
  createSource,
  createLibrarySource,
  claimLibrarySource,
  sourceConfiguration,
  configureSource,
} from "./source-creation.ts";
import * as Effect from "effect/Effect";
import {
  workflow,
  external,
  type Workflow,
  type WorkflowError,
} from "@stream3/workflows";
import type { Overlay } from "@stream3/contracts";
import { obsSecretFailure } from "@stream3/contracts/credential-guidance";
import type { ObsRequests } from "./client.ts";
import type { ObsController } from "./controller.ts";
import {
  createScene,
  renameScene,
  removeScene,
  removeSource,
  renameSource,
  setPlacement,
  unplaceSource,
  frameSource,
  sourceGeometry,
  resizeSource,
} from "./production-edit.ts";
import { captureAccess } from "./mac-capture.ts";
import type { ObsRequestSecrets } from "./request-secrets.ts";
import type { EffectApiHandlers, EffectApiHandlersFor } from "../api-router.ts";
import { RequestError } from "@stream3/workflows/errors";
import { credentialMessage } from "../credential-error.ts";
export function obsHandlers(
  obs: ObsController,
  engine: {
    reconnect: () => Promise<void>;
    ensureProduction: () => Promise<void>;
  },
  hostId: string,
  output: (id?: string) => Workflow<{ url: string; overlay: Overlay | null }>,
  requestSecrets?: ObsRequestSecrets,
) {
  // Only actual engine operations are demand. Credential storage, intake
  // status and published URLs stay available without a production session.
  const production = <T>(request: (signal: AbortSignal) => Promise<T>) =>
    external(engine.ensureProduction).pipe(Effect.andThen(external(request)));
  const edit = <T>(change: (client: ObsRequests) => Promise<T>) =>
    production(() =>
      obs.production.mutate(async (client) => {
        const result = await change(client);
        await obs.refresh();
        return result;
      }),
    );
  const update = (change: (client: ObsRequests) => Promise<void>) =>
    edit(async (client) => {
      await change(client);
      return { ok: true as const };
    });
  return {
    "/api/obs/request-secret/save": ({ name, value }) =>
      external(async () => {
        try {
          if (!requestSecrets) throw new Error();
          await requestSecrets.write(name, value);
        } catch (error) {
          throw new RequestError(
            credentialMessage(
              error,
              obsSecretFailure.store,
              "Check your system credential store.",
            ),
            503,
          );
        }
        return { ok: true as const };
      }),
    "/api/obs/request-secret/remove": ({ name }) =>
      external(async () => {
        try {
          if (!requestSecrets) throw new Error();
          await requestSecrets.remove(name);
        } catch (error) {
          throw new RequestError(
            credentialMessage(
              error,
              obsSecretFailure.forget,
              "Check your system credential store.",
            ),
            503,
          );
        }
        return { ok: true as const };
      }),
    "/api/obs/images": () =>
      production((signal) => obs.imageStoreSnapshot(signal)),
    "/api/obs/images/delete": (input) =>
      production((signal) => obs.deleteImage(input, signal)),
    "/api/obs/images/abort": (input) =>
      production((signal) => obs.abortImageTransfer(input, signal)),
    "/api/obs/overlay-references": ({ overlayId }) =>
      workflow(
        Effect.gen(function* () {
          if (!obs.state.connected)
            yield* external(engine.ensureProduction).pipe(
              // Keep the archive alternative available when startup fails.
              Effect.catch(() => Effect.void),
            );
          if (!obs.state.connected)
            return yield* Effect.fail(
              new RequestError(
                "Reconnect the production engine to check source references. You can archive this overlay while the engine is offline.",
                409,
              ),
            );
          return {
            sources: yield* external(() =>
              obs.overlayReferences(overlayId, hostId),
            ),
          };
        }),
      ),
    "/api/obs/source-scene": (request) =>
      production(() => obs.production.sourceScene(request)),
    "/api/obs/source-placement": (request) =>
      update((client) => setPlacement(client, request)),
    "/api/obs/source-claim": (request) =>
      edit((client) => claimLibrarySource(client, request)),
    "/api/obs/library": () => production(() => obs.production.library()),
    "/api/obs/library-create": (request) =>
      edit((client) => createLibrarySource(client, request)),
    "/api/obs/scene-create": (request) =>
      update((client) => createScene(client, request)),
    "/api/obs/scene-rename": (request) =>
      update((client) => renameScene(client, request)),
    "/api/obs/scene-remove": (request) =>
      update((client) => removeScene(client, request)),
    "/api/obs/source-remove": (request) =>
      update((client) => removeSource(client, request)),
    "/api/obs/source-geometry": (request) =>
      production(() =>
        sourceGeometry(
          obs.production.client,
          request,
          obs.state.connectionToken,
        ),
      ),
    "/api/obs/source-resize": (request) =>
      edit((client) =>
        resizeSource(client, request, obs.state.connectionToken),
      ),
    "/api/obs/source-frame": (request) =>
      update((client) => frameSource(client, request)),
    "/api/obs/source-unplace": (request) =>
      update((client) => unplaceSource(client, request)),
    "/api/obs/source-rename": (request) =>
      update((client) => renameSource(client, request)),
    "/api/obs/source-filters": ({ inputUuid }) =>
      production(() => obs.production.sourceFilters(inputUuid)),
    "/api/obs/filter-command": (request) =>
      production(() => obs.production.filterCommand(request)),
    "/api/obs/audio-update": (request) =>
      production(() => obs.production.audioUpdate(request)),
    "/api/obs/audio-output": () =>
      production(() => obs.production.audioOutput()),
    "/api/obs/audio-output-save": (request) =>
      production(() => obs.production.audioOutputSave(request)),
    "/api/obs/audio-levels": () => production(() => obs.audioLevels()),
    "/api/obs/segments": () => production(() => obs.production.segments()),
    "/api/obs/segments-save": (request) =>
      production(() => obs.production.saveSegments(request)),
    "/api/obs/segment-preview": (request) =>
      production(() => obs.production.previewSegment(request)),
    "/api/obs/segment-run": (request) =>
      production(() => obs.production.runSegment(request)),
    "/api/obs/segment-return": (request) =>
      production(() => obs.production.returnSegment(request)),
    "/api/obs/source-press": ({ inputUuid, propertyName }) =>
      edit((client) => pressSourceButton(client, inputUuid, propertyName)),
    "/api/obs/source-access": ({ kind }) =>
      production(() => captureAccess(obs.production.client, kind)),
    "/api/obs/source-catalog": () =>
      production(() => sourceCatalog(obs.production.client)),
    "/api/obs/source-create": (request) =>
      edit((client) => createSource(client, request)),
    "/api/obs/source-configuration": ({ inputUuid }) =>
      production(() => sourceConfiguration(obs.production.client, inputUuid)),
    "/api/obs/source-configure": ({ inputUuid, settings }) =>
      edit((client) => configureSource(client, inputUuid, settings)),
    "/api/obs/source-preview": ({ inputUuid }) =>
      production(() => obs.sourcePreview(inputUuid)),
    "/api/live/preview": () => production(() => obs.preview()),
    "/api/obs/reconnect": () =>
      external(async () => {
        await engine.reconnect();
        return { ok: true as const };
      }),
    "/api/obs/refresh": () =>
      workflow(
        Effect.gen(function* () {
          yield* external(() => engine.reconnect());
          if (!obs.state.connected || obs.state.error)
            return yield* Effect.fail(
              new RequestError(
                obs.state.error ?? "The production engine is offline",
              ),
            );
          return {
            ok: true as const,
          };
        }),
      ),
    "/api/obs/remove-placement": (request) =>
      workflow(
        Effect.gen(function* () {
          yield* output(request.overlayId);
          yield* production(() => obs.removePlacement(request, hostId));
          return {
            ok: true as const,
          };
        }),
      ),
    "/api/obs/detach": (request) =>
      workflow(
        Effect.gen(function* () {
          yield* output(request.overlayId);
          yield* production(() => obs.detachOverlay(request, hostId));
          return {
            ok: true as const,
          };
        }),
      ),
    "/api/obs/install": (body) =>
      workflow(
        Effect.gen(function* () {
          const id = body.overlayId;
          const publication = yield* output(id);
          if (!publication.overlay)
            return yield* Effect.fail(
              new RequestError(
                "Publish this overlay before adding it to a scene",
              ),
            );
          if (
            body.sceneName !== undefined &&
            (!body.sceneName.trim() || body.sceneName.length > 200)
          )
            return yield* Effect.fail(
              new RequestError("Enter a scene name up to 200 characters"),
            );
          return yield* production(() =>
            obs.installOverlay({
              url: publication.url,
              overlay: publication.overlay!,
              sceneName:
                body.sceneName?.trim() ??
                `stream3 | ${publication.overlay!.name}`,
              createScene: body.createScene ?? body.sceneName === undefined,
            }),
          );
        }),
      ),
    "/api/overlay/url": (body) =>
      output(body.id).pipe(
        Effect.map(({ url }) => {
          // Only explicit browser links opt in. Older graphics-only native
          // sources can share the same URL without a composition band.
          const browser = new URL(url);
          browser.searchParams.set("browser", "1");
          return { url: browser.href };
        }),
      ),
  } satisfies Omit<
    EffectApiHandlersFor<"/api/obs/">,
    | `/api/obs/connections${string}`
    | "/api/obs/media"
    | "/api/obs/automation-intake"
    | "/api/obs/automation-intake/resume"
  > &
    Pick<
      EffectApiHandlers<WorkflowError>,
      "/api/live/preview" | "/api/overlay/url"
    >;
}
