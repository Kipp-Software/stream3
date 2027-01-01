import { useState, useEffect } from "react";
import {
  communityGrantName,
  type ApiOutput,
  type ManagedCompanion,
  type ManagedCompanionStatus,
  type CommunityAppInstallation,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/Dialog";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { Field } from "../ui/Field";
import { ActionGroup } from "../ui/ActionGroup";
import { ManagedAccess } from "./ManagedAccess";
import { copyText } from "../clipboard";
import { useCompanionImpact } from "./use-companion-impact";

type Pairing = ApiOutput<"/api/community-apps/pair">;
export function CompanionAccess({
  client,
  installation,
  managed,
  disabled,
}: {
  client: Stream3Client;
  installation: CommunityAppInstallation;
  managed?: ManagedCompanion;
  disabled: boolean;
}) {
  const { requestId, revision, installationId } = installation;
  const [state, setState] = useState<{
    grant?: Pairing["grant"];
    url: string | null;
    session?: ManagedCompanionStatus;
  }>();
  const [credential, setCredential] = useState<{ id: string; token: string }>();
  const [testing, setTesting] = useState(false);
  const [revoking, setRevoking] = useState<string>();
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    if (installationId)
      void Promise.all([
        client.request("/api/developer/status", {}, options),
        client.request("/api/developer/grants", {}, options),
        managed
          ? client.request(
              "/api/community-apps/helper-status",
              { requestId, expectedRevision: revision },
              options,
            )
          : undefined,
      ])
        .then(([status, { grants }, session]) => {
          if (controller.signal.aborted) return;
          setState({
            url: status.url,
            session,
            grant: grants.find(
              (item) => item.name === communityGrantName(installationId),
            ),
          });
          setError(status.error ?? "");
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setError("Could not check companion access.");
        });
    return () => controller.abort();
  }, [client, installationId, reload, managed, requestId, revision]);
  useEffect(() => {
    if (!state?.session?.grantId) return;
    const timer = setTimeout(() => setReload((value) => value + 1), 2500);
    return () => clearTimeout(timer);
  }, [state, reload]);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not change companion access. Check the current grant.",
      );
    } finally {
      setBusy(false);
    }
  }
  const grant = state?.grant;
  const token = grant && credential?.id === grant.id ? credential.token : "";
  const health = grant?.companionStatus;
  const queued = grant?.companion?.feeds.some((feed) => feed.delivery);
  const impact = useCompanionImpact(
    client,
    revoking ? [installationId] : [],
    revoking,
  );
  const revoke = (id: string) =>
    void run(async () => {
      setTesting(false);
      await client.request("/api/developer/revoke-grant", { id });
      setRevoking(undefined);
      setCredential(undefined);
      setState({ url: state?.url ?? null, session: state?.session });
      setMessage("Companion access revoked.");
    });
  useEffect(() => {
    if (!testing || !grant) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const { grants } = await client.request(
          "/api/developer/grants",
          {},
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const current = grants.find((g) => g.id === grant.id);
        const status = current?.companionStatus;
        if (
          status?.testRequestedAt &&
          !status.testPassedAt &&
          Date.now() - status.testRequestedAt < 15000
        ) {
          timer = setTimeout(() => void check(), 1000);
          return;
        }
        setState((previous) => previous && { ...previous, grant: current });
        setMessage(
          status?.testPassedAt
            ? "Companion authenticated locally."
            : "No contact within 15 seconds. Check the program and its token.",
        );
      } catch {
        if (controller.signal.aborted) return;
        setError("Could not check the local connection.");
      }
      setTesting(false);
    };
    void check();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [client, grant, testing]);
  return (
    <>
      <Text size="small">
        {!state
          ? error
            ? "Companion status unavailable."
            : "Checking companion access…"
          : state.url
            ? "Local Developer API · " +
              state.url +
              ". Deploy and enable the listed actions before granting access."
            : "Enable the local Developer API under Automations → Data & sharing → Shortcuts & controls, then refresh."}
      </Text>
      {managed && state?.session && (
        <ManagedAccess
          client={client}
          installation={installation}
          managed={managed}
          session={state.session}
          grant={grant}
          disabled={busy || disabled || !state.url}
          apply={async (command) => {
            const session = await client.request("/api/community-apps/helper", {
              requestId,
              expectedRevision: revision,
              command,
            });
            setState({
              ...state,
              session,
              grant: session.grantId ? state.grant : undefined,
            });
            setReload((value) => value + 1);
          }}
        />
      )}
      {state?.session?.grantId ? null : grant ? (
        <>
          <Text size="small">
            Token expires {new Date(grant.expiresAt).toLocaleString()}. Revoking
            ends API access{queued ? " and discards pending commands" : ""}.
            Stop the program separately.
          </Text>
          {health && (
            <Text size="small">
              {health.lastSeenAt
                ? "Last contact · " +
                  new Date(health.lastSeenAt).toLocaleString()
                : "No contact yet."}{" "}
              {testing
                ? "Waiting up to 15 seconds for a local request…"
                : "The local test checks for a new authenticated request."}
            </Text>
          )}
          {health && queued && (
            <Text
              size="small"
              tone={health.expired || health.exhausted ? "warning" : "muted"}
            >
              {health.backlog} pending · {health.acknowledged} acknowledged ·{" "}
              {health.expired} expired · {health.exhausted} out of retries
              {health.headExpiresAt &&
                ` · First pending command expires ${new Date(health.headExpiresAt).toLocaleTimeString()} (attempts ${health.headAttempt}/5)`}
            </Text>
          )}
          {token && (
            <Text size="small" tone="warning">
              Copy the token before refreshing or leaving this app. Paste it
              only into the trusted companion.
            </Text>
          )}
          <ActionGroup>
            {token && (
              <Button
                size="small"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await copyText(token);
                    setCredential(undefined);
                    setMessage(
                      "Token copied. Clear your clipboard after pairing.",
                    );
                  })
                }
              >
                Copy token once
              </Button>
            )}
            <Button
              size="small"
              disabled={busy || testing || !state?.url}
              onClick={() =>
                void run(async () => {
                  await client.request("/api/developer/test-companion", {
                    id: grant.id,
                  });
                  setTesting(true);
                })
              }
            >
              Test connection
            </Button>
            <Button
              size="small"
              disabled={busy}
              onClick={() => {
                if (!queued) return revoke(grant.id);
                setTesting(false);
                setError("");
                setRevoking(grant.id);
              }}
            >
              Revoke access
            </Button>
          </ActionGroup>
          {revoking === grant.id && (
            <ConfirmDialog
              title="Revoke companion access?"
              description={impact}
              confirmLabel="Revoke and discard"
              busy={busy}
              error={error}
              onClose={() => setRevoking(undefined)}
              onConfirm={() => revoke(grant.id)}
            />
          )}
        </>
      ) : (
        state?.url && (
          <>
            <Field label="Access duration">
              <Select
                aria-label="Access duration"
                value={String(days)}
                options={[
                  { value: "1", label: "1 day" },
                  { value: "7", label: "7 days" },
                  { value: "30", label: "30 days" },
                ]}
                disabled={busy || disabled}
                onValueChange={(next) =>
                  setDays(next === "1" ? 1 : next === "7" ? 7 : 30)
                }
              />
            </Field>
            <Button
              size="small"
              disabled={busy || disabled}
              onClick={() =>
                void run(async () => {
                  const result = await client.request(
                    "/api/community-apps/pair",
                    { requestId, expectedRevision: revision, days },
                  );
                  setState({ ...state, grant: result.grant });
                  setCredential({ id: result.grant.id, token: result.token });
                })
              }
            >
              Grant listed access
            </Button>
          </>
        )
      )}
      <Button
        size="small"
        disabled={busy}
        onClick={() => {
          setTesting(false);
          setCredential(undefined);
          setMessage("");
          setState(undefined);
          setReload((value) => value + 1);
        }}
      >
        Refresh companion status
      </Button>
      {message && <output>{message}</output>}
      {error && !revoking && (
        <Text size="small" tone="danger" role="alert">
          {error}
        </Text>
      )}
    </>
  );
}
