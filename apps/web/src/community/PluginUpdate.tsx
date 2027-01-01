import { useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  equalPluginManifest,
  pluginSnapshot,
  type PluginManifest,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";

type Review =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "current" }
  | { status: "ready"; manifest: PluginManifest }
  | { status: "error"; message: string };
/** Only replaces the draft snapshot through the editor's existing history owner. */
export function PluginUpdate({
  client,
  manifest,
  componentId,
  disabled,
  apply,
}: {
  client: Stream3Client;
  manifest: PluginManifest;
  componentId: string;
  disabled: boolean;
  apply: (manifest: PluginManifest) => void;
}) {
  const [review, setReview] = useState<Review>({ status: "idle" });
  const request = useRef<AbortController | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], manifest) ||
    !Object.is(previousInputs[1], componentId) ||
    !Object.is(previousInputs[2], disabled)
  ) {
    setPreviousInputs([manifest, componentId, disabled]);
    setReview({ status: "idle" });
  }
  useEffect(() => {
    return () => request.current?.abort();
  }, [manifest, componentId, disabled]);
  return (
    <>
      <Button
        size="small"
        disabled={disabled || review.status === "loading"}
        onClick={() => {
          request.current?.abort();
          const controller = new AbortController();
          request.current = controller;
          setReview({ status: "loading" });
          void client
            .request("/api/plugins/list", {}, { signal: controller.signal })
            .then(({ plugins }) => {
              if (controller.signal.aborted) return;
              const installed = plugins.find(
                (plugin) => plugin.manifest.id === manifest.id,
              )?.manifest;
              if (!installed)
                throw new Error(
                  "Install this app before updating its component.",
                );
              if (
                !installed.components.some(
                  (component) => component.id === componentId,
                )
              )
                throw new Error(
                  "The installed version removed this component. Your draft is retained.",
                );
              const snapshot = pluginSnapshot(
                installed,
                componentId,
                manifest.components.find((c) => c.id === componentId),
              );
              setReview(
                equalPluginManifest(snapshot, manifest)
                  ? { status: "current" }
                  : { status: "ready", manifest: snapshot },
              );
            })
            .catch((cause: unknown) => {
              if (!controller.signal.aborted)
                setReview({
                  status: "error",
                  message:
                    cause instanceof Error
                      ? cause.message
                      : "Could not check installed component",
                });
            });
        }}
      >
        Check installed version
      </Button>
      {review.status === "current" && (
        <Text size="small">This draft uses the installed version.</Text>
      )}
      {review.status === "ready" && (
        <>
          <Text size="small">
            Installed version {review.manifest.version}. Applying replaces this
            component’s code and source declarations in the draft. Save and
            publish explicitly.
          </Text>
          <Button
            size="small"
            disabled={disabled}
            onClick={() => apply(review.manifest)}
          >
            Apply installed version to draft
          </Button>
        </>
      )}
      {review.status === "error" && (
        <Text size="small" tone="danger" role="alert">
          {review.message}
        </Text>
      )}
    </>
  );
}
