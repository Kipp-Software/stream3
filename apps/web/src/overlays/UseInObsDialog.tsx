import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  browserTestDurationMs,
  overlayHasObsSources,
  rendererHealthLimits,
  type ApiOutput,
  type Overlay,
  type Snapshot,
} from "@stream3/contracts";
import { Bell, Check, Copy, Eye, EyeOff, LockKeyhole } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { copyText } from "../clipboard";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { Step, Steps } from "../ui/Instructions";
import { Status } from "../ui/Status";
import { Text } from "../ui/Text";
import { colors, space, type } from "../ui/tokens.stylex";

type Props = {
  client: Stream3Client;
  overlay: Pick<Overlay, "id" | "name">;
  output: Pick<Snapshot["output"], "published" | "version">;
  online: boolean;
  onClose: () => void;
  copy?: (url: string) => Promise<void>;
};

export function UseInObsDialog({
  client,
  overlay,
  output,
  online,
  onClose,
  copy = copyText,
}: Props) {
  const { published, version } = output;
  const primary = useRef<HTMLButtonElement>(null);
  const ready = online && published?.id === overlay.id;
  return (
    <Dialog
      title="Use in OBS"
      onClose={onClose}
      dismissOnOutsidePress
      initialFocus={ready ? primary : undefined}
    >
      <div {...stylex.props(styles.summary)}>
        <Text xstyle={styles.name}>{overlay.name}</Text>
        <Text size="small" tone="muted">
          {published ? `Published v${version}` : "Unpublished"}
        </Text>
      </div>
      {!online ? (
        <Text as="p" tone="muted">
          Reconnect to stream3 to check this overlay and copy its URL.
        </Text>
      ) : !published ? (
        <Text as="p" tone="muted">
          Publish this overlay in Overlays to get a private URL for OBS Studio.
        </Text>
      ) : !ready ? (
        <Text as="p" tone="muted">
          Waiting for the selected overlay…
        </Text>
      ) : (
        <PublishedBrowserSource
          key={`${overlay.id}:${version}`}
          client={client}
          published={published}
          version={version}
          primary={primary}
          copy={copy}
        />
      )}
    </Dialog>
  );
}

// Browser status belongs to the published page, independently of OBS Studio's
// optional automation socket and the built-in production engine.
function useBrowserStatus(client: Stream3Client, overlayId: string) {
  const [status, setStatus] =
    useState<ApiOutput<"/api/overlay/browser-status"> | null>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let current: AbortController | undefined;
    async function poll() {
      const request = new AbortController();
      current = request;
      try {
        const result = await client.request(
          "/api/overlay/browser-status",
          { overlayId },
          {
            signal: AbortSignal.any([
              request.signal,
              AbortSignal.timeout(5000),
            ]),
          },
        );
        if (!request.signal.aborted) setStatus(result);
      } catch {
        if (!request.signal.aborted) setStatus(null);
      }
      if (!request.signal.aborted)
        timer = setTimeout(poll, rendererHealthLimits.intervalMs);
    }
    function stop() {
      current?.abort();
      clearTimeout(timer);
    }
    function observe() {
      stop();
      setStatus(undefined);
      if (!document.hidden) void poll();
    }
    observe();
    document.addEventListener("visibilitychange", observe);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", observe);
    };
  }, [client, overlayId]);
  return status;
}

type Action = "copy" | "reveal" | "test";
function PublishedBrowserSource({
  client,
  published,
  version,
  primary,
  copy,
}: {
  client: Stream3Client;
  published: Overlay;
  version: number;
  primary: RefObject<HTMLButtonElement | null>;
  copy: (url: string) => Promise<void>;
}) {
  const overlayId = published.id;
  const status = useBrowserStatus(client, overlayId);
  const count = status?.version === version ? status.observers : 0;
  const updating = !!status && status.version !== version;
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState<Action>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const privacy = useId();
  const warning = useId();
  useLayoutEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!testing) return;
    const timer = setTimeout(() => setTesting(false), browserTestDurationMs);
    return () => clearTimeout(timer);
  }, [testing]);

  async function run(action: Action) {
    if (
      operation.current ||
      updating ||
      (action === "test" && (!count || testing))
    )
      return;
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setPending(action);
    setError("");
    setCopied(false);
    try {
      if (action === "test") {
        await client.request(
          "/api/overlay/browser-test",
          { overlayId, version },
          { signal },
        );
        if (!signal.aborted) setTesting(true);
      } else {
        // The private fragment is never fetched during status checks and
        // never appears in the document unless the user explicitly reveals it.
        const result = await client.request(
          "/api/overlay/url",
          { id: overlayId },
          { signal },
        );
        if (signal.aborted) return;
        if (action === "copy") {
          await copy(result.url);
          if (!signal.aborted) setCopied(true);
        } else setUrl(result.url);
      }
    } catch {
      if (!signal.aborted)
        setError(
          action === "test"
            ? "Could not confirm the test alert. Check the OBS preview before trying again."
            : action === "copy"
              ? "Could not copy the URL. Show the URL to copy it manually."
              : "Could not load the URL. Check that the overlay is published and try again.",
        );
    } finally {
      operation.current = null;
      if (!signal.aborted) setPending(undefined);
    }
  }

  const connected = count > 0;
  const native = overlayHasObsSources(published);
  const state =
    status === undefined
      ? "Checking browser connection…"
      : status === null
        ? "Browser status unavailable"
        : updating
          ? "Waiting for the published version…"
          : count === 0
            ? "Waiting for a browser"
            : count === 1
              ? "1 browser connected"
              : `${count} browsers connected`;
  return (
    <div {...stylex.props(styles.body)}>
      <div {...stylex.props(styles.group)}>
        <ActionGroup>
          <Button
            ref={primary}
            variant="primary"
            aria-describedby={privacy}
            disabled={!!pending || updating}
            loading={pending === "copy"}
            onClick={() => void run("copy")}
          >
            <Copy size={14} aria-hidden="true" /> Copy URL for OBS
          </Button>
          <Button
            variant="quiet"
            aria-expanded={!!url}
            disabled={!url && (!!pending || updating)}
            loading={pending === "reveal"}
            onClick={() => (url ? setUrl("") : void run("reveal"))}
          >
            {url ? (
              <EyeOff size={14} aria-hidden="true" />
            ) : (
              <Eye size={14} aria-hidden="true" />
            )}
            {url ? "Hide URL" : "Show URL"}
          </Button>
          <Status as="output" tone="success">
            {copied && (
              <>
                <Check size={13} aria-hidden="true" /> URL copied
              </>
            )}
          </Status>
        </ActionGroup>
        {url && (
          <Field label="Private browser source URL">
            <Input
              readOnly
              value={url}
              autoComplete="off"
              spellCheck={false}
              onFocus={(event) => event.target.select()}
            />
          </Field>
        )}
        <Text id={privacy} tone="muted" size="small" xstyle={styles.privacy}>
          <LockKeyhole size={12} aria-hidden="true" />
          Keep the full URL private. It grants access to this overlay.
        </Text>
      </div>

      <section>
        <h3 {...stylex.props(styles.heading)}>
          Add a Browser source in OBS Studio
        </h3>
        <Steps>
          <Step>
            Keep stream3 running in the background on the same computer as OBS
            Studio. The built-in engine can stay off.
          </Step>
          <Step>
            In your scene, choose <strong>Sources → + → Browser</strong>.
          </Step>
          <Step>
            Leave <strong>Local file</strong> off and paste the complete URL.
          </Step>
          <Step>
            Set <strong>Width × Height</strong> to{" "}
            <strong>
              {published.width} × {published.height}
            </strong>
            . Place the source above your video.
          </Step>
        </Steps>
        <Text size="small" tone={native ? "warning" : "muted"}>
          Graphics only.{" "}
          {native
            ? "Add camera and screen sources separately in OBS."
            : "Publish changes to update the same URL."}
        </Text>
      </section>

      <section {...stylex.props(styles.group, styles.check)}>
        <div {...stylex.props(styles.row)}>
          <Status as="output" tone={connected ? "success" : "default"}>
            {connected && <Check size={14} aria-hidden="true" />}
            {state}
          </Status>
          <Button
            variant="secondary"
            aria-describedby={warning}
            disabled={!connected || !!pending || testing}
            loading={pending === "test"}
            onClick={() => void run("test")}
          >
            <Bell size={14} aria-hidden="true" /> Send test alert
          </Button>
        </div>
        {connected && (
          <Text size="small" tone="muted">
            Includes browser tabs and OBS sources active in the last{" "}
            {rendererHealthLimits.staleMs / 1000} seconds.
          </Text>
        )}
        <Text id={warning} size="small" tone="muted">
          {connected
            ? `The test appears for ${browserTestDurationMs / 1000} seconds on every connected page. Viewers can see it on air.`
            : updating
              ? "The publication changed. Wait for the current version to load."
              : status === null
                ? "Retrying automatically. Check the stream3 background service."
                : "Keep the source open in OBS. If you use an older URL, replace it with a new copy to enable status and tests."}
        </Text>
        {testing && (
          <Status as="output" tone="success">
            Test alert sent. Check your OBS preview.
          </Status>
        )}
      </section>
      {error && (
        <Text role="alert" tone="danger">
          {error}
        </Text>
      )}
    </div>
  );
}

const styles = stylex.create({
  summary: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
    marginBottom: space.lg,
    flexWrap: "wrap",
  },
  name: {
    fontSize: type.title,
    fontWeight: 600,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  body: {
    display: "grid",
    minWidth: 0,
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: space.xl,
  },
  group: {
    display: "grid",
    minWidth: 0,
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: space.md,
  },
  privacy: { display: "flex", gap: space.xs, alignItems: "center" },
  heading: { marginBlock: 0, fontSize: type.body, fontWeight: 600 },
  check: {
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.lg,
  },
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space.md,
  },
});
