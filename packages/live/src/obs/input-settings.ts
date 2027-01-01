import {
  validObsBrowserUrl,
  type AutomationObsOperation,
  type AutomationFields,
  type ObsInputSettingsPlan,
} from "@stream3/contracts";
import { isBrowserWidget } from "./common-source-kinds.ts";
import {
  acknowledgedObsCommand,
  ObsAutomationError,
} from "./automation-command.ts";
import { obsSourceTarget } from "./source-target.ts";
import type { ObsRequests } from "./client.ts";
import { downloadObsImage } from "./image-download.ts";
import { ObsImageStoreError, type ObsImageStore } from "./image-store.ts";
export type ObsImagePreparation = { phase: "none" | "importing" | "imported" };
export function isObsImageUrl(operation: AutomationObsOperation) {
  return (
    operation.type === "input-file" && /^https?:/i.test(operation.path.trim())
  );
}

type Operation = Extract<
  AutomationObsOperation,
  { type: "input-text" | "input-url" | "input-file" }
>;
function fail(message: string): never {
  throw new ObsAutomationError("failure", message);
}
function patch(
  operation: Operation,
  kind: string,
): Record<string, string | boolean> {
  switch (operation.type) {
    case "input-text":
      if (kind === "text_gdiplus" || kind === "text_gdiplus_v2")
        return { text: operation.text, read_from_file: false };
      if (kind === "text_ft2_source" || kind === "text_ft2_source_v2")
        return { text: operation.text, from_file: false };
      return fail("Select a GDI or FreeType text input.");
    case "input-url": {
      if (kind !== "browser_source") fail("Select a browser input.");
      if (!operation.url || !validObsBrowserUrl(operation.url))
        fail(
          "Browser inputs require an HTTP(S) URL without embedded credentials.",
        );
      return { url: new URL(operation.url).href, is_local_file: false };
    }
    case "input-file":
      if (kind === "image_source") {
        if (/^https?:/i.test(operation.path.trim()))
          fail(
            "Image URLs are not supported. Download the image separately and provide a file path accessible to stream3.",
          );
        return { file: operation.path };
      }
      if (kind === "ffmpeg_source")
        return { local_file: operation.path, is_local_file: true };
      return fail("Select an image or media input.");
  }
}
/** The authored value already belongs to the resolved command; only selected identity is prepared. */
export async function applyObsInputSettings(
  client: ObsRequests,
  production: "native" | "external",
  operation: Operation,
  check: () => void,
  onAttempt: () => void,
  complete: (result: AutomationFields) => void,
  onRejected: (error: ObsAutomationError) => void,
  prepare?: (plan: ObsInputSettingsPlan) => Promise<void>,
  image?: {
    store: ObsImageStore;
    fetcher?: typeof fetch;
    signal: AbortSignal;
    state: ObsImagePreparation;
    extendBudget: () => void;
  },
): Promise<AutomationFields> {
  if (!prepare)
    fail("Input settings require a persisted preparation boundary.");
  const target = await obsSourceTarget(client, operation, check);
  target.requireRequest("SetInputSettings");
  const identity = async () => {
    const input = await target.input();
    if (!input.input_kind)
      fail("The production engine did not return a valid input kind.");
    if (
      operation.type === "input-url" &&
      input.input_kind === "browser_source"
    ) {
      target.requireRequest("GetInputSettings");
      const current = await client.call("GetInputSettings", {
        inputUuid: input.source_uuid,
      });
      check();
      if (
        current.inputKind !== input.input_kind ||
        !isBrowserWidget(current.inputSettings, production)
      )
        fail(
          production === "external"
            ? "Select an HTTP or HTTPS browser source in OBS Studio. Published overlays cannot be redirected."
            : "Select a Browser widget in the source library. Published overlays cannot be redirected.",
        );
    }
    const selected =
      operation.scene === undefined ? undefined : await target.identity();
    if (selected && selected.source_uuid !== input.source_uuid)
      fail("The selected placement does not match the input identity.");
    return {
      source_uuid: input.source_uuid,
      source_name: input.source_name,
      input_kind: input.input_kind,
      ...(selected?.placement ? { placement: selected.placement } : {}),
    };
  };
  const selected = await identity();
  const imageUrl =
    isObsImageUrl(operation) && selected.input_kind === "image_source";
  let settings: Record<string, string | boolean>;
  if (imageUrl) {
    if (!image) fail("Managed image imports are unavailable.");
    target.requireRequest("imageStoreStatus");
    image.extendBudget();
    try {
      await image.store.status(image.signal, "settled");
    } catch (error) {
      check();
      fail(
        error instanceof ObsImageStoreError && error.code === "busy"
          ? error.message
          : "Managed image storage is unavailable. Update stream3 and refresh the image store.",
      );
    }
    check();
    settings = {};
  } else settings = patch(operation, selected.input_kind);
  const downloaded =
    imageUrl && operation.type === "input-file"
      ? await downloadObsImage(operation.path, image!.signal, image!.fetcher)
      : undefined;
  check();
  const plan: ObsInputSettingsPlan = {
    kind: "input-settings",
    operation: operation.type,
    ...selected,
    ...(downloaded
      ? {
          image: {
            digest: downloaded.digest,
            format: downloaded.format,
            size: downloaded.size,
          },
        }
      : {}),
  };
  await prepare(structuredClone(plan));
  check();
  if (JSON.stringify(await identity()) !== JSON.stringify(selected))
    fail(
      "The selected input identity or kind changed after preparation. No settings were sent.",
    );
  if (downloaded && image) {
    image.state.phase = "importing";
    const asset = await image.store.import(
      downloaded.bytes,
      image.signal,
      "settled",
      () => {
        image.state.phase = "imported";
      },
    );
    image.state.phase = "imported";
    check();
    if (
      asset.digest !== downloaded.digest ||
      asset.format !== downloaded.format ||
      asset.size !== downloaded.size
    )
      fail(
        "The production engine returned a different managed image identity. No source settings were sent.",
      );
    if (JSON.stringify(await identity()) !== JSON.stringify(selected))
      fail(
        "The selected image input changed during import. No source settings were sent.",
      );
    check();
    settings = { file: asset.path };
  }
  const result = { confirmed: true, acknowledged: true };
  await acknowledgedObsCommand(
    (attempt) =>
      client.call(
        "SetInputSettings",
        {
          inputUuid: selected.source_uuid,
          inputSettings: settings,
          overlay: true,
        },
        attempt,
      ),
    check,
    "The production engine rejected the input settings. Check the selected source kind and value.",
    onAttempt,
    () => complete(result),
    onRejected,
  );
  return result;
}
