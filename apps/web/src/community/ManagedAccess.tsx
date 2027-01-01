import { useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  managedCompanionHours,
  managedCompanionRetries,
  nativeCompanionLimit,
  type ApiInput,
  type ApiOutput,
  type CommunityAppInstallation,
  type ManagedCompanion,
  type ManagedCompanionStatus,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { ConfirmDialog } from "../ui/Dialog";
import { Text } from "../ui/Text";
import { Field, Input } from "../ui/Field";
import { useCompanionImpact } from "./use-companion-impact";

type Command = ApiInput<"/api/community-apps/helper">["command"];
type Choice = {
  command: Command;
  label: string;
  title: string;
  description: string;
};
const labels = {
  stopped: "Stopped",
  starting: "Waiting for first contact",
  healthy: "Connected",
  restarting: "Restart scheduled",
  failed: "Restart limit reached or launch failed",
  unresponsive: "Stopped after 20 seconds without contact",
  expired: "Access expired",
  unsupported: "Unsupported computer",
};
async function readNative(file: File) {
  if (!file.size || file.size > nativeCompanionLimit)
    throw new Error("Select a native executable up to 8 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export function ManagedAccess({
  client,
  installation,
  managed,
  session,
  grant,
  disabled,
  apply,
}: {
  client: Stream3Client;
  installation: CommunityAppInstallation;
  managed: ManagedCompanion;
  session: ManagedCompanionStatus;
  grant?: ApiOutput<"/api/community-apps/pair">["grant"];
  disabled: boolean;
  apply: (command: Command) => Promise<void>;
}) {
  const [file, setFile] = useState<File>();
  const [choice, setChoice] = useState<Choice>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const impact = useCompanionImpact(
    client,
    choice?.command.type === "stop" ? [installation.installationId] : [],
    session.grantId ?? undefined,
  );
  const review = (next: Choice) => {
    setError("");
    setChoice(next);
  };
  async function confirm() {
    if (!choice || busy) return;
    setBusy(true);
    try {
      const command = choice.command;
      if (command.type === "start" && managed.runtime === "native") {
        if (!file || file.name !== managed.entry)
          throw Error("Select the declared native executable.");
        await apply({ ...command, nativeFile: await readNative(file) });
      } else await apply(command);
      setChoice(undefined);
      setFile(undefined);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Check the current helper and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (session.state === "unsupported")
    return (
      <Text size="small" tone="warning">
        The managed helper does not support this computer.
      </Text>
    );
  const uncertain = session.uncertain;
  const status = grant?.companionStatus;
  const last = session.crashes.at(-1);
  return (
    <>
      {session.grantId ? (
        <>
          <Text
            size="small"
            tone={session.state === "healthy" ? "muted" : "warning"}
          >
            Managed helper · {labels[session.state]} · {session.restarts}/
            {managedCompanionRetries} restarts
            {session.lastContact &&
              " · Last contact " +
                new Date(session.lastContact).toLocaleTimeString()}
            {grant &&
              " · Access ends " + new Date(grant.expiresAt).toLocaleString()}
          </Text>
          {last && (
            <Text size="small" tone="warning">
              {session.crashes.length} unexpected exits · Latest at{" "}
              {new Date(last).toLocaleTimeString()}
            </Text>
          )}
          {status && (
            <Text size="small">
              {status.backlog} pending · {status.acknowledged} acknowledged ·{" "}
              {status.expired} expired · {status.exhausted} out of retries
            </Text>
          )}
          {uncertain && (
            <>
              <Text tone="warning" size="small">
                Check the destination for command {uncertain}. Processing pauses
                until you confirm the outcome.
              </Text>
              <ActionGroup>
                {(["completed", "rejected", "retry"] as const).map(
                  (decision) => {
                    const label =
                      decision === "completed"
                        ? "Already applied"
                        : decision === "rejected"
                          ? "Skip command"
                          : "Retry command";
                    return (
                      <Button
                        key={decision}
                        size="small"
                        disabled={session.state !== "healthy" || busy}
                        onClick={() =>
                          review({
                            command: {
                              type: "resolve",
                              decision,
                              id: uncertain,
                            },
                            label,
                            title: "Resolve this command?",
                            description:
                              decision === "retry"
                                ? "Retry only after verifying that the first attempt had no effect. This may duplicate an external change. An expired command cannot run."
                                : "Record your decision and resume the queue. This cannot undo any external changes already made.",
                          })
                        }
                      >
                        {label}
                      </Button>
                    );
                  },
                )}
              </ActionGroup>
            </>
          )}
          <ActionGroup>
            <Button
              size="small"
              disabled={
                busy ||
                disabled ||
                ["starting", "restarting"].includes(session.state)
              }
              onClick={() =>
                review({
                  command: { type: "restart", sha256: managed.sha256 },
                  label: "Restart helper",
                  title: "Restart this program?",
                  description:
                    "Restart with the same OS access, private working folder and grant. Pending commands keep their original expiry. Check the destination for any interrupted work.",
                })
              }
            >
              Restart helper
            </Button>
            <Button
              size="small"
              disabled={busy}
              onClick={() =>
                review({
                  command: { type: "stop" },
                  title: "Stop the managed helper?",
                  label: "Stop and revoke",
                  description:
                    "Stop this program and end its local API access. ",
                })
              }
            >
              Stop and revoke
            </Button>
          </ActionGroup>
        </>
      ) : grant ? (
        <Text size="small" tone="muted">
          Revoke existing access before a managed start.
        </Text>
      ) : (
        <>
          {managed.runtime === "native" && (
            <Field label={"Choose " + managed.entry + " (up to 8 MiB)"}>
              <Input
                type="file"
                aria-label="Native executable"
                disabled={disabled || busy}
                onChange={(event) => setFile(event.target.files?.[0])}
              />
            </Field>
          )}
          <Button
            size="small"
            disabled={
              disabled || busy || (managed.runtime === "native" && !file)
            }
            onClick={() =>
              review({
                command: {
                  type: "start",
                  approveOperatingSystemAccess: true,
                  sha256: managed.sha256,
                },
                label: "Approve and start",
                title: "Trust this program on your computer?",
                description: `${managed.entry} ${managed.version} runs with your operating system permissions, including access to files and the network. The author declares ${managed.capabilities.join(", ")}. These are not enforced limits. SHA-256 checks the selected bytes only. Start now, pair for up to ${managedCompanionHours} hours and allow up to ${managedCompanionRetries} automatic restarts. Closing Studio ends this session and discards pending commands.`,
              })
            }
          >
            Review managed start
          </Button>
          <Text size="small" tone="muted">
            For a separately launched program, grant access below and manage its
            lifetime yourself.
          </Text>
        </>
      )}
      {choice && (
        <ConfirmDialog
          title={choice.title}
          description={choice.description + impact}
          confirmLabel={choice.label}
          busy={busy}
          error={error}
          onClose={() => setChoice(undefined)}
          onConfirm={() => void confirm()}
        />
      )}
    </>
  );
}
