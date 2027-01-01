import { useEffect, useRef, useState } from "react";
import { type Stream3Client } from "@stream3/client";
import { OwnerControlForm, OwnerControlResult } from "./OwnerControlForm";
import type {
  ApiInput,
  PluginOwnerControl,
  AutomationSaved,
  InstalledPlugin,
} from "@stream3/contracts";
import {
  ownerControlAttempts,
  type OwnerControlAttempt,
} from "./owner-control-attempt";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import * as stylex from "@stylexjs/stylex";
import { integrationStyles as layout } from "../ui/integration.styles";
import { Text } from "../ui/Text";
import { ConfirmDialog } from "../ui/Dialog";

/** Owner controls use the authenticated Studio client, never the public component frame. */
export function PluginOwnerControls({
  client,
  installationId,
  plugins,
  active,
  definitions,
  disabled,
}: {
  client: Stream3Client;
  installationId: string;
  plugins: readonly InstalledPlugin[];
  active: boolean;
  definitions: readonly AutomationSaved[];
  disabled: boolean;
}) {
  type Target = ApiInput<"/api/automations/control-options">;
  const [editor, setEditor] = useState<{
    target: Target;
    control: PluginOwnerControl;
  }>();
  const [outcome, setOutcome] = useState<{
    id: string;
    requestId: string;
    target: Target;
    result: NonNullable<PluginOwnerControl["result"]>;
  }>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<OwnerControlAttempt | null>(null);
  const [checked, setChecked] = useState<{
    requestId: string;
    retryable: boolean;
  }>();
  const [forget, setForget] = useState(false);
  const [attempts, setAttempts] = useState<ReturnType<
    typeof ownerControlAttempts
  > | null>(null);
  const working = useRef(false);
  const available = plugins.filter(
    (plugin) => plugin.manifest.controls?.length,
  );
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();

    void client
      .request("/api/host/descriptor", {}, { signal: controller.signal })
      .then((host) => {
        if (controller.signal.aborted) return;
        const owner = ownerControlAttempts(
          localStorage,
          host.hostId,
          installationId,
        );
        setPending(owner.load());
        setAttempts(owner);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not check saved control requests.",
          );
      });
    return () => controller.abort();
  }, [client, active, installationId]);
  const execute = (
    attempt: OwnerControlAttempt,
    mode: "start" | "check" | "retry" | "forget",
  ) => {
    if (!attempts || working.current || !active) return;
    if (!navigator.locks) {
      setError(
        "Open Studio on this host or over HTTPS to coordinate controls across windows.",
      );
      return;
    }
    working.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    setOutcome(undefined);
    setChecked(undefined);
    setForget(false);
    setPending(attempt);
    void navigator.locks
      .request(attempts.lockKey, { ifAvailable: true }, async (lock) => {
        if (!lock)
          throw new Error("An owner action is running in another window.");
        if (mode === "forget") {
          attempts.forget(attempt.input.requestId);
          return { status: "forgotten" as const };
        }
        if (mode === "check")
          return attempts.check(client, attempt.input.requestId);
        const result = await attempts.execute(
          client,
          attempt,
          mode === "retry",
        );
        return { status: "accepted" as const, ...result };
      })
      .then((result) => {
        if (result.status === "missing") {
          setChecked({
            requestId: attempt.input.requestId,
            retryable: result.retryable,
          });
          return;
        }
        setPending(null);
        setEditor(undefined);
        const evidence = attempt.input.ownerControl;
        if (result.status === "accepted" && result.runId && evidence) {
          const plugin = available.find(
            (item) =>
              item.manifest.id === evidence.pluginId &&
              item.revision === evidence.pluginRevision,
          );
          const declaration = plugin?.manifest.controls?.find(
            (item) => item.id === evidence.controlId,
          )?.result;
          if (declaration)
            setOutcome({
              id: result.runId,
              requestId: attempt.input.requestId,
              target: {
                ...evidence,
                id: attempt.input.id,
                expectedRevision: attempt.input.expectedRevision,
              },
              result: declaration,
            });
        }
        setNotice(
          result.status === "forgotten"
            ? "Saved request cleared."
            : result.runId
              ? "Action started."
              : "Action accepted.",
        );
      })
      .catch((cause: unknown) => {
        try {
          const saved = attempts.load();
          setPending(saved);
          if (saved) setEditor(undefined);
        } catch {
          /* Keep the unresolved identity if storage becomes unavailable. */
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "Outcome unknown. Check the same request before trying again.",
        );
      })
      .finally(() => {
        working.current = false;
        setBusy(false);
      });
  };
  if (!available.length && !pending && !error) return null;
  const unresolved =
    pending && checked?.requestId === pending.input.requestId
      ? checked
      : undefined;
  const canRetry =
    pending &&
    unresolved?.retryable &&
    definitions.some(
      (item) =>
        item.enabled &&
        item.definition.id === pending.input.id &&
        item.revision === pending.input.expectedRevision,
    ) &&
    available.some((plugin) =>
      plugin.manifest.controls?.some(
        (control) =>
          plugin.manifest.id + ":" + control.id === pending.key &&
          control.actionId === pending.input.id &&
          plugin.revision === pending.input.ownerControl?.pluginRevision,
      ),
    );
  function run(
    target: Target,
    control: PluginOwnerControl,
    fields: Record<string, string | number | boolean>,
    selections: Record<string, string>,
  ) {
    execute(
      {
        key: target.pluginId + ":" + control.id,
        label: control.name,
        createdAt: Date.now(),
        input: {
          id: target.id,
          expectedRevision: target.expectedRevision,
          requestId: crypto.randomUUID(),
          dryRun: false,
          fields: { ...control.fields, ...fields },
          ownerControl: {
            pluginId: target.pluginId,
            pluginRevision: target.pluginRevision,
            controlId: control.id,
            confirmed: !!control.confirm,
            selections,
          },
        },
      },
      "start",
    );
  }
  const stale =
    editor &&
    (!available.some(
      (plugin) =>
        plugin.manifest.id === editor.target.pluginId &&
        plugin.revision === editor.target.pluginRevision,
    ) ||
      !definitions.some(
        (item) =>
          item.enabled &&
          item.definition.id === editor.target.id &&
          item.revision === editor.target.expectedRevision,
      ));
  return (
    <section aria-label="Controls" {...stylex.props(layout.section)}>
      {!!available.length && (
        <h3 {...stylex.props(layout.sectionTitle)}>Controls</h3>
      )}
      {available.map((plugin) => (
        <ActionGroup key={plugin.manifest.id}>
          {plugin.manifest.controls?.map((control) => {
            const action = definitions.find(
              (item) => item.definition.id === control.actionId,
            );

            return (
              <Button
                key={control.id}
                size="small"
                disabled={
                  !active || disabled || !attempts || busy || pending !== null
                }
                onClick={() => {
                  if (working.current || !attempts) return;
                  if (!action?.enabled) {
                    setError(
                      `Deploy and enable this app’s actions above to use “${control.name}”.`,
                    );
                    return;
                  }
                  const target = {
                    id: control.actionId,
                    expectedRevision: action.revision,
                    pluginId: plugin.manifest.id,
                    pluginRevision: plugin.revision,
                    controlId: control.id,
                  };
                  setError("");
                  if (control.inputs?.length || control.confirm)
                    setEditor({ target, control });
                  else run(target, control, {}, {});
                }}
              >
                {control.name}
              </Button>
            );
          })}
        </ActionGroup>
      ))}
      {active && editor && (
        <OwnerControlForm
          client={client}
          {...editor}
          busy={busy}
          disabled={disabled || !!stale || !attempts || !!pending}
          error={
            stale
              ? "The app or action changed. Close and review it again."
              : error
          }
          close={() => {
            setEditor(undefined);
            setError("");
          }}
          onRun={(fields, selections) =>
            run(editor.target, editor.control, fields, selections)
          }
        />
      )}
      {active && outcome && (
        <OwnerControlResult key={outcome.id} client={client} {...outcome} />
      )}
      {pending && (
        <ActionGroup>
          <Button
            size="small"
            disabled={!active || busy || !attempts}
            onClick={() => execute(pending, "check")}
          >
            Check {pending.label}
          </Button>
          {canRetry && (
            <Button
              size="small"
              disabled={!active || disabled || busy}
              onClick={() => execute(pending, "retry")}
            >
              Retry {pending.label}
            </Button>
          )}
          {unresolved && (
            <Button
              size="small"
              disabled={!active || busy}
              onClick={() => setForget(true)}
            >
              Clear saved request…
            </Button>
          )}
        </ActionGroup>
      )}
      {pending && (
        <Text size="small" tone="muted">
          {unresolved
            ? "No receipt found. Check the action’s run history. " +
              (canRetry
                ? "Retry can run the action live using the original request."
                : "This request expired or the active action changed.")
            : "The request for " +
              pending.label +
              " is saved. Check its receipt before starting another action. Checking cannot start a run."}
        </Text>
      )}
      {active && pending && unresolved && forget && (
        <ConfirmDialog
          title={"Clear saved request for " + pending.label + "?"}
          description="Check the action’s run history first. Clearing this request cannot cancel an accepted run. Starting the action again could repeat its effects."
          confirmLabel="Clear saved request"
          busy={busy}
          onClose={() => setForget(false)}
          onConfirm={() => execute(pending, "forget")}
        />
      )}
      {notice && !outcome && (
        <Text as="output" size="small">
          {notice}
        </Text>
      )}
      {error && !editor && (
        <Text role="alert" tone="danger" size="small">
          {error}
        </Text>
      )}
    </section>
  );
}
