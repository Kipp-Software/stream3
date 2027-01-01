import { useEffect, useRef, useState } from "react";
import * as Schema from "effect/Schema";
import {
  AutomationObsRequestSchema,
  newAutomationObsRequest,
  obsReviewedRequestNames,
  obsAllowedRequestNames,
  isAllowedObsRequest,
  type AutomationObsRequest,
  type ObsReviewedRequestName,
  isCustomObsRequest,
  type ObsCustomRequestDraft,
  AutomationRuntimeFieldsSchema,
  ObsRequestSecretNameSchema,
  newCustomObsRequest,
  ObsCustomSelectionSchema,
  ObsCustomSecretBindingsSchema,
} from "@stream3/contracts";
import { ApiError, type Stream3Client } from "@stream3/client";
import {
  credentialGuidance,
  obsSecretFailure,
} from "@stream3/contracts/credential-guidance";
import { Field, Textarea, Input, PasswordInput } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { Button } from "../../ui/Button";
import { ActionGroup } from "../../ui/ActionGroup";
import { Section } from "../../ui/Section";

const formatted = (data: AutomationObsRequest["data"]) =>
  typeof data === "string" ? data : JSON.stringify(data, null, 2);
export function ObsRequestEditor({
  client,
  request,
  onChange,
}: {
  client: Pick<Stream3Client, "request">;
  request: AutomationObsRequest;
  onChange: (request: AutomationObsRequest) => void;
}) {
  return (
    <>
      <Field label="Request mode">
        <Select
          aria-label="Request mode"
          value={isCustomObsRequest(request) ? "custom" : "reviewed"}
          options={[
            { value: "reviewed", label: "Reviewed request" },
            { value: "custom", label: "Custom request" },
          ]}
          onValueChange={(mode) =>
            onChange(
              mode === "custom"
                ? newCustomObsRequest()
                : newAutomationObsRequest("GetStudioModeEnabled"),
            )
          }
        />
      </Field>
      {isCustomObsRequest(request) ? (
        <CustomRequestEditor
          client={client}
          request={request}
          onChange={onChange}
        />
      ) : (
        <ReviewedRequestEditor request={request} onChange={onChange} />
      )}
    </>
  );
}
function ReviewedRequestEditor({
  request,
  onChange,
}: {
  request: Exclude<AutomationObsRequest, { mode: "custom" }>;
  onChange: (request: AutomationObsRequest) => void;
}) {
  const [text, setText] = useState(() => formatted(request.data));
  const last = useRef(request.data);
  useEffect(() => {
    if (last.current !== request.data) {
      last.current = request.data;
      setText(formatted(request.data));
    }
  }, [request.data]);
  const error =
    typeof request.data === "string"
      ? "Enter a JSON object containing only the selected request fields. Invalid JSON is kept in this draft; fix it before saving or previewing."
      : "";
  const setRequest = (next: AutomationObsRequest) => {
    last.current = next.data;
    onChange(next);
  };
  return (
    <>
      <Field label="Engine request">
        <Select
          aria-label="Engine request"
          value={request.requestType}
          options={obsReviewedRequestNames.map((value) => ({
            value,
            label: value,
          }))}
          onValueChange={(value) => {
            const next = newAutomationObsRequest(
              value as ObsReviewedRequestName,
            );
            setText(formatted(next.data));
            setRequest(next);
          }}
        />
      </Field>

      <Field label="Request JSON">
        <Textarea
          aria-label="Request JSON"
          aria-invalid={!!error}
          value={text}
          rows={8}
          maxLength={32768}
          onChange={(event) => {
            const value = event.target.value;
            setText(value);
            try {
              const checked = Schema.decodeUnknownSync(
                AutomationObsRequestSchema,
              )({ ...request, data: JSON.parse(value) });
              setRequest(checked);
            } catch {
              setRequest({ ...request, data: value });
            }
          }}
        />
      </Field>
      {error && (
        <Text role="alert" size="small" tone="danger">
          {error}
        </Text>
      )}
    </>
  );
}

function secretFailure(action: keyof typeof obsSecretFailure, error: unknown) {
  // Only display fixed host guidance. A proxy or transport error can echo input.
  if (error instanceof ApiError && error.status === 503) {
    for (const hint of Object.values(credentialGuidance)) {
      if (error.message === `${obsSecretFailure[action]} ${hint}`) return hint;
    }
  }
  return `Could not ${action} the secret. Check the system credential store.`;
}

function CustomRequestEditor({
  client,
  request,
  onChange,
}: {
  client: Pick<Stream3Client, "request">;
  request: ObsCustomRequestDraft;
  onChange: (request: AutomationObsRequest) => void;
}) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const editJson = (field: "data" | "select" | "secrets", text: string) => {
    let next: unknown = text;
    try {
      next = Schema.decodeUnknownSync(
        field === "data"
          ? AutomationRuntimeFieldsSchema
          : Schema.Record(Schema.String, Schema.String),
      )(JSON.parse(text));
    } catch {
      /* Keep unfinished JSON in the draft. */
    }
    onChange({ ...request, [field]: next } as ObsCustomRequestDraft);
  };
  return (
    <>
      <Field label="Request name">
        <Select
          aria-label="Request name"
          filterLabel="Find an engine request"
          value={request.requestType}
          options={[
            ...(!isAllowedObsRequest(request.requestType)
              ? [
                  {
                    value: request.requestType,
                    label: "Unsupported request",
                    disabled: true,
                  },
                ]
              : []),
            ...obsAllowedRequestNames.map((value) => ({ value, label: value })),
          ]}
          onValueChange={(requestType) => onChange({ ...request, requestType })}
        />
      </Field>
      {!isAllowedObsRequest(request.requestType) && (
        <Text tone="warning" size="small">
          Choose a supported scene, filter or mixer request.
        </Text>
      )}

      {(
        [
          ["data", "Request JSON"],
          ["select", "Response selections"],
        ] as const
      ).map(([field, label]) => (
        <Field key={field} label={label}>
          <Textarea
            aria-label={label}
            aria-invalid={
              !Schema.is(
                field === "data"
                  ? AutomationRuntimeFieldsSchema
                  : ObsCustomSelectionSchema,
              )(request[field])
            }
            rows={field === "data" ? 6 : 3}
            value={formatted(request[field])}
            maxLength={32768}
            onChange={(event) => editJson(field, event.target.value)}
          />
        </Field>
      ))}

      <Section title="Named secrets" open={false}>
        <Field label="Secret bindings">
          <Textarea
            aria-label="Secret bindings"
            aria-invalid={
              !Schema.is(ObsCustomSecretBindingsSchema)(request.secrets)
            }
            rows={3}
            value={formatted(request.secrets)}
            maxLength={32768}
            onChange={(event) => editJson("secrets", event.target.value)}
          />
        </Field>

        <Field label="Secret name">
          <Input
            aria-label="Engine secret name"
            disabled={busy}
            value={name}
            maxLength={64}
            onChange={(event) => {
              setName(event.target.value);
              setStatus("");
            }}
          />
        </Field>
        <Field label="Secret value">
          <PasswordInput
            aria-label="Engine secret value"
            disabled={busy}
            secretLabel="Engine secret value"
            value={value}
            maxLength={1024}
            autoComplete="new-password"
            onChange={(event) => {
              setValue(event.target.value);
              setStatus("");
            }}
          />
        </Field>
        <ActionGroup>
          <Button
            size="small"
            disabled={
              busy || !value || !Schema.is(ObsRequestSecretNameSchema)(name)
            }
            onClick={() => {
              setBusy(true);
              setStatus("");
              void client
                .request("/api/obs/request-secret/save", { name, value })
                .then(
                  () => {
                    setValue("");
                    setStatus("Secret stored on this host.");
                  },
                  (error) => setStatus(secretFailure("store", error)),
                )
                .finally(() => setBusy(false));
            }}
          >
            Store secret
          </Button>
          <Button
            size="small"
            disabled={busy || !Schema.is(ObsRequestSecretNameSchema)(name)}
            onClick={() => {
              setBusy(true);
              setStatus("");
              void client
                .request("/api/obs/request-secret/remove", { name })
                .then(
                  () => setStatus("Secret forgotten on this host."),
                  (error) => setStatus(secretFailure("forget", error)),
                )
                .finally(() => setBusy(false));
            }}
          >
            Forget secret
          </Button>
        </ActionGroup>
        {status && (
          <Text as="output" size="small">
            {status}
          </Text>
        )}
      </Section>
      {!Schema.is(AutomationObsRequestSchema)(request) && (
        <Text role="alert" size="small" tone="danger">
          Fix the request name, JSON objects, selections or secret bindings
          before saving. Your edits are kept.
        </Text>
      )}
    </>
  );
}
