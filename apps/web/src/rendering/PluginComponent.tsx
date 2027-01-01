import { openDisplayChoice } from "./display-choice";
import { currentPlayback } from "./current-playback";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  renderPluginTemplate,
  libraryValues,
  pluginAssetHash,
  pluginFrameSandbox,
  pluginFrameColorScheme,
  createPluginFrameSender,
  pluginFrameUrl,
  pluginFrameContent,
  type PluginComponent as Component,
  type PluginData,
  type PlayerResponse,
  type PlayerReceipt,
} from "@stream3/contracts";
export type BindPlayer = (update: (state: PlayerResponse) => void) => {
  offer: (receipt: PlayerReceipt) => void;
  close: () => void;
};

const staticData: PluginData = { status: "ready", data: {} };
const waiting: PluginData = {
  status: "waiting",
  message: "Waiting for source",
};
const styles = stylex.create({
  frame: {
    width: "100%",
    height: "100%",
    borderWidth: 0,
    display: "block",
    backgroundColor: "transparent",
  },
  scheme: (value: string) => ({ colorScheme: value }),
  editing: { pointerEvents: "none" },
  identify: {
    position: "absolute",
    inset: 0,
    display: "grid",
    placeItems: "center",
    backgroundColor: "#171717",
    color: "#ffffff",
    fontSize: "min(6vw, 48px)",
    fontVariantNumeric: "tabular-nums",
    pointerEvents: "none",
  },
});
function HtmlComponent({
  layerId,
  bindPlayer,
  component,
  data,
  editing,
  origin = "",
}: {
  component: Component & { html: string };
  layerId?: string;
  bindPlayer?: BindPlayer;
  data?: PluginData;
  editing: boolean;
  origin?: string;
}) {
  const preference = useRef<ReturnType<typeof openDisplayChoice> | undefined>(
    undefined,
  );
  const frame = useRef<HTMLIFrameElement>(null);
  const loaded = useRef<Window | null>(null);
  const player = useRef<ReturnType<BindPlayer> | null>(null);
  const [session, setSession] = useState<{
    owner: BindPlayer;
    value: PlayerResponse;
  }>();
  const response: PlayerResponse =
    session && session.owner === bindPlayer ? session.value : {};
  const port = useRef<ReturnType<
    typeof createPluginFrameSender<PluginData>
  > | null>(null);
  const playback = currentPlayback(data, component.playback, response.playback);
  const library = useMemo(
    () => (component.library ? libraryValues(component) : undefined),
    [component],
  );
  const latest = useRef({
    ...(data ?? waiting),
    properties: component.values ?? {},
    library,
    playback,
  });
  useLayoutEffect(() => {
    latest.current = {
      ...(data ?? waiting),
      properties: component.values ?? {},
      library,
      playback,
    };
  });
  const { html, assets, remoteMedia, chatAssets, mediaAppId } = component;
  const content = useMemo(
    () =>
      pluginFrameContent({ html, assets, remoteMedia, chatAssets, mediaAppId }),
    [html, assets, remoteMedia, chatAssets, mediaAppId],
  );
  const [identity, setIdentity] = useState<{
    content: string;
    origin: string;
    mountId: string;
    digest: string;
  } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], content) ||
    !Object.is(previousInputs[1], origin)
  ) {
    setPreviousInputs([content, origin]);
    setFailed(null);
  }
  useEffect(() => {
    let active = true;

    void Promise.resolve()
      .then(() =>
        crypto.subtle.digest("SHA-256", new TextEncoder().encode(content)),
      )
      .then((bytes) => {
        if (active)
          setIdentity({
            content,
            origin,
            mountId: crypto.randomUUID(),
            digest: Array.from(new Uint8Array(bytes), (byte) =>
              byte.toString(16).padStart(2, "0"),
            ).join(""),
          });
      })
      .catch(() => {
        if (active) setFailed("Component could not be loaded");
      });
    return () => {
      active = false;
    };
  }, [content, origin]);
  const mountId = identity?.mountId ?? "";
  const digest = identity?.digest;
  const src =
    identity?.content === content && identity.origin === origin
      ? pluginFrameUrl(origin, identity.digest, mountId)
      : null;
  useEffect(() => {
    port.current?.update(latest.current);
  }, [data, component.values, playback, library]);
  useEffect(() => {
    const connect = (event: MessageEvent) => {
      if (
        !src ||
        (bindPlayer &&
          !editing &&
          component.playback &&
          (!loaded.current || event.source !== loaded.current)) ||
        event.source !== frame.current?.contentWindow ||
        event.data?.type !== "stream3:ready" ||
        event.data.mountId !== mountId ||
        port.current
      )
        return;
      const channel = new MessageChannel();
      if (bindPlayer && !editing && component.playback) {
        player.current = bindPlayer((value) =>
          setSession({ owner: bindPlayer, value }),
        );
      }
      const choice =
        !editing && digest && layerId
          ? openDisplayChoice(digest, layerId)
          : undefined;
      preference.current = choice;
      port.current = createPluginFrameSender<PluginData>(
        channel.port1,
        mountId,
        player.current
          ? (receipt) => {
              const active = player.current;
              if (receipt.status !== "presented") {
                active?.offer(receipt);
                return;
              }
              const displayed = latest.current;
              const challenge = displayed.playback?.capture;
              if (
                !challenge ||
                challenge.id !== receipt.capture ||
                !component.playback ||
                displayed.status !== "ready" ||
                document.hidden
              )
                return;
              const data = displayed.data;
              if (!data || typeof data !== "object" || Array.isArray(data))
                return;
              const revision = JSON.stringify(data[component.playback]);
              // The iframe can acknowledge its own rendering only. Verify the actual
              // host projection and give the visible compositor a paint boundary.
              void pluginAssetHash(new TextEncoder().encode(revision))
                .then((hash) => {
                  if (hash !== challenge.digest) return;
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => {
                      if (
                        !document.hidden &&
                        active === player.current &&
                        latest.current.playback?.capture?.id === challenge.id &&
                        latest.current.status === "ready" &&
                        latest.current.data === data
                      )
                        active?.offer(receipt);
                    }),
                  );
                })
                .catch(() => {
                  /* Keep the challenge pending until expiry. */
                });
            }
          : undefined,
        choice?.remember,
      );
      // The opaque frame has no usable targetOrigin; its exact WindowProxy and mount nonce identify it.
      frame.current?.contentWindow?.postMessage(
        { type: "stream3:connect", mountId, choice: choice?.initial },
        "*",
        [channel.port2],
      );
      port.current.update(latest.current);
    };
    window.addEventListener("message", connect);
    frame.current?.contentWindow?.postMessage({ type: "stream3:probe" }, "*");
    return () => {
      window.removeEventListener("message", connect);
      port.current?.close();
      port.current = null;
      preference.current?.close();
      preference.current = undefined;
      player.current?.close();
      player.current = null;
      latest.current.playback = undefined;
    };
  }, [mountId, src, bindPlayer, editing, component.playback, digest, layerId]);
  if (!src) return editing ? (failed ?? "Loading component") : null;
  return (
    <>
      <iframe
        ref={frame}
        title={component.name}
        sandbox={pluginFrameSandbox}
        referrerPolicy="no-referrer"
        tabIndex={editing ? -1 : 0}
        aria-hidden={editing || undefined}
        {...stylex.props(
          styles.frame,
          styles.scheme(pluginFrameColorScheme),
          editing && styles.editing,
        )}
        src={src}
        onLoad={() => {
          loaded.current = frame.current?.contentWindow ?? null;
          latest.current.playback = undefined;
          port.current?.close();
          port.current = null;
          preference.current?.close();
          preference.current = undefined;
          player.current?.close();
          player.current = null;
          if (bindPlayer) setSession(undefined);
          frame.current?.contentWindow?.postMessage(
            { type: "stream3:probe" },
            "*",
          );
        }}
      />
      {response.identify && (
        <div {...stylex.props(styles.identify)}>Player {response.identify}</div>
      )}
    </>
  );
}
export function PluginComponent({
  layerId,
  bindPlayer,
  component,
  data,
  editing,
  origin = "",
}: {
  component: Component;
  layerId?: string;
  bindPlayer?: BindPlayer;
  data?: PluginData;
  editing: boolean;
  origin?: string;
}) {
  if (!Object.keys(component.inputs ?? {}).length) data = staticData;
  if (component.html !== undefined)
    return (
      <HtmlComponent
        layerId={layerId}
        bindPlayer={bindPlayer}
        component={component}
        data={data}
        editing={editing}
        origin={origin}
      />
    );
  return data?.status === "ready"
    ? renderPluginTemplate(component.template, {
        ...(typeof data.data === "object" && !Array.isArray(data.data)
          ? data.data
          : {}),
        properties: { ...component.values },
      })
    : editing
      ? (data?.message ?? "Waiting for source")
      : null;
}
