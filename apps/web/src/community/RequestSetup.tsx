import { useEffect, useMemo, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  requestOrigin,
  type ApiOutput,
  type CommunityConfiguration,
  type CommunitySettingValues,
} from "@stream3/contracts";
import { CheckboxField } from "../ui/Checkbox";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";
import { OperationError } from "../ui/OperationError";
import { ActionGroup } from "../ui/ActionGroup";
import type { SettingsDraft } from "./CommunitySettings";

type Props = {
  client: Stream3Client;
  configuration: CommunityConfiguration;
  draft: SettingsDraft | null;
  disabled: boolean;
  approve: (origins: Record<string, string>) => void;
  select: (values: CommunitySettingValues) => void;
};
type Rule = NonNullable<CommunityConfiguration["requestSetup"]>[number];
function address(value: unknown) {
  try {
    return requestOrigin(value);
  } catch {
    return "";
  }
}
// An unsaved credential belongs to the address shown when the owner began typing it.
// Keep the draft available when switching back, but never send it to another origin.
export function mismatchedCredential(
  draft: SettingsDraft | null,
  secretKey: string,
) {
  const binding = draft?.secretOrigins?.[secretKey];
  return !!binding && draft?.values[binding.key] !== binding.origin;
}

export function pendingOrigin(
  configuration: CommunityConfiguration,
  draft: SettingsDraft | null,
) {
  return (
    !!draft &&
    configuration.requestSetup?.some(
      ({ originSetting: key, secretKey }) =>
        (!!secretKey && mismatchedCredential(draft, secretKey)) ||
        (key &&
          draft.values[key] !== configuration.values[key] &&
          (!address(draft.values[key]) ||
            draft.approvedOrigins?.[key] !== draft.values[key])),
    )
  );
}
export function RequestSetup(props: Props) {
  const { configuration, draft, disabled, approve } = props;
  const requests = configuration.requestSetup ?? [];
  const keys = [
    ...new Set(
      requests.flatMap((r) => (r.originSetting ? [r.originSetting] : [])),
    ),
  ];
  const values = draft?.values ?? configuration.values;
  return (
    <>
      {keys.map((key) => {
        const origin = address(values[key]);
        if (!origin)
          return (
            <Text key={key} size="small" tone="muted">
              Enter a public HTTPS origin such as https://example.com without a
              path or trailing slash.
            </Text>
          );
        if (origin === configuration.values[key])
          return (
            <Text key={key} size="small">
              Approved destination · {origin}
            </Text>
          );
        return (
          <div key={key}>
            <CheckboxField
              label={"Approve requests to " + origin}
              disabled={disabled}
              checked={draft?.approvedOrigins?.[key] === origin}
              onCheckedChange={(checked) => {
                const next = { ...draft?.approvedOrigins };
                if (checked) next[key] = origin;
                else delete next[key];
                approve(next);
              }}
            />
            <Text size="small" tone="warning">
              Only approve a provider you trust.
              {requests.some((r) => r.originSetting === key && r.secretKey)
                ? " Enter a credential for this address. Saving removes the previous address’s stored credential."
                : ""}
            </Text>
          </div>
        );
      })}
      {requests
        .filter((r) => r.probe)
        .map((rule) => (
          <Probe key={rule.id} {...props} rule={rule} />
        ))}
    </>
  );
}
type Result = ApiOutput<"/api/community-settings/probe">;
function Probe({
  rule,
  client,
  configuration,
  draft,
  disabled,
  select,
}: Props & { rule: Rule }) {
  const { originSetting: key, secretKey } = rule;
  const origin = key
    ? address((draft?.values ?? configuration.values)[key])
    : new URL(rule.url).origin;
  const changed = !!key && origin !== configuration.values[key];
  const approved =
    !!origin && (!changed || draft?.approvedOrigins?.[key] === origin);
  // Bind an attempt to the current draft so reverting an edit cannot restore an
  // old result or spinner. The outcome keeps no credential or client reference.
  const probe = useMemo(
    () => ({
      attempt: Symbol(),
      client,
      appId: configuration.appId,
      expectedRevision: configuration.revision,
      secret: secretKey ? draft?.secrets[secretKey] : undefined,
    }),
    [client, draft, configuration.revision, configuration.appId, secretKey],
  );
  const { attempt, secret } = probe;
  const hasCredential =
    !secretKey ||
    (!!secret && !mismatchedCredential(draft, secretKey)) ||
    (secret === undefined &&
      !changed &&
      configuration.secrets.includes(secretKey));
  const controller = useRef<AbortController | null>(null);
  const [outcome, setOutcome] = useState<{
    result?: Result;
    error?: string;
    busy?: boolean;
    attempt: symbol;
  }>();
  useEffect(() => () => controller.current?.abort(), [attempt]);
  const current = outcome?.attempt === attempt ? outcome : undefined;
  const action =
    rule.probe === "choices"
      ? "Find devices"
      : secretKey
        ? "Test credential"
        : "Check endpoint";
  const choices = current?.result?.choices ?? [];
  async function run() {
    if (!approved || !hasCredential || disabled) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const context = { attempt };
    setOutcome({ ...context, busy: true });
    try {
      const result = await probe.client.request(
        "/api/community-settings/probe",
        {
          appId: probe.appId,
          expectedRevision: probe.expectedRevision,
          requestId: rule.id,
          ...(secret ? { secret } : {}),
          ...(key ? { approvedOrigin: origin } : {}),
        },
        { signal: abort.signal },
      );
      if (!abort.signal.aborted) setOutcome({ ...context, result });
    } catch (cause) {
      if (!abort.signal.aborted)
        setOutcome({
          ...context,
          error:
            cause instanceof Error
              ? cause.message
              : "Could not check the provider.",
        });
    }
  }
  return (
    <Field
      label={rule.id}
      description={
        rule.method +
        " " +
        (origin || "the selected provider") +
        " · no settings are saved by this check."
      }
    >
      <ActionGroup>
        <Button
          size="small"
          loading={!!current?.busy}
          disabled={disabled || !approved || !hasCredential || !!current?.busy}
          onClick={() => void run()}
        >
          {action}
        </Button>
        {current?.error && <OperationError message={current.error} />}
        {current?.result && (
          <Text size="small" as="output">
            {rule.probe === "test"
              ? "Request succeeded"
              : choices.length
                ? choices.length + " found"
                : "No devices found"}
          </Text>
        )}
        {choices.length > 0 && (
          <Select
            aria-label={"Choose device for " + rule.id}
            filterLabel={choices.length > 8 ? "Filter devices" : undefined}
            disabled={disabled}
            value=""
            options={[
              { label: "Choose device…", value: "" },
              ...choices.map((choice, i) => ({
                label:
                  choice.label +
                  " · " +
                  Object.values(choice.values).join(" / "),
                value: String(i),
              })),
            ]}
            onValueChange={(value) => {
              if (value && choices[Number(value)])
                select(choices[Number(value)].values);
            }}
          />
        )}
      </ActionGroup>
    </Field>
  );
}
