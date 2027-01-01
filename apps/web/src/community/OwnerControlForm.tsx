import { YoutubeChapterReview } from "./YoutubeChapterReview";
import { OwnerTable } from "./OwnerTable";
import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  communitySettingDefaults,
  communityFieldVisible,
  isOwnerSelection,
  type ApiInput,
  type ApiOutput,
  type CommunitySettingValues,
  type PluginOwnerControl,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import {
  Dialog,
  DialogActions,
  dialogLayout,
  ConfirmDialog,
} from "../ui/Dialog";
import { Field } from "../ui/Field";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { ActionGroup } from "../ui/ActionGroup";
import { communitySettingError, ScalarInput } from "./AppFormFields";

import { SettingsPages, settingLayout } from "./SettingsPages";

type Target = ApiInput<"/api/automations/control-options">;
type Options = ApiOutput<"/api/automations/control-options">["options"];
type Selection = Options[string][number];

export function OwnerControlForm({
  client,
  control,
  target,
  busy,
  disabled,
  error,
  close,
  onRun,
}: {
  client: Stream3Client;
  control: PluginOwnerControl;
  target: Target;
  disabled: boolean;
  busy: boolean;
  error: string;
  close: () => void;
  onRun: (
    fields: CommunitySettingValues,
    selections: Record<string, string>,
  ) => void;
}) {
  const inputs = control.inputs ?? [];
  const usesChoices = inputs.some((field) => isOwnerSelection(field));
  const [values, setValues] = useState(() =>
    communitySettingDefaults(
      inputs.filter((field) => !isOwnerSelection(field)),
    ),
  );
  const [selected, setSelected] = useState<Record<string, Selection>>({});
  const [options, setOptions] = useState<Options>();
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [page, selectPage] = useState("");
  const [validate, setValidate] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!usesChoices) return;
    const controller = new AbortController();
    void client
      .request("/api/automations/control-options", target, {
        signal: controller.signal,
      })
      .then(({ options }) => {
        if (controller.signal.aborted) return;
        setOptions(options);
        setSelected((previous) =>
          Object.fromEntries(
            Object.entries(previous).filter(([key, selection]) =>
              options[key]?.some(
                (item) =>
                  item.value === selection.value &&
                  item.token === selection.token,
              ),
            ),
          ),
        );
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setLoadError(
            cause instanceof Error ? cause.message : "Could not load choices.",
          );
      });
    return () => controller.abort();
  }, [client, target, refresh, usesChoices]);
  const locked = busy || disabled;
  const loading = usesChoices && !options && !loadError;
  const visible = inputs.filter(
    (field) => isOwnerSelection(field) || communityFieldVisible(field, values),
  );
  const submitted: Record<string, string | number | boolean> = {};
  const selections: Record<string, string> = {};
  const errors: Record<string, string | undefined> = {};
  const targets: string[] = [];
  for (const field of visible) {
    if (isOwnerSelection(field)) {
      const choice = selected[field.key];
      if (choice) {
        submitted[field.key] = choice.value;
        selections[field.key] = choice.token;
        targets.push(choice.label);
      } else errors[field.key] = "Choose an option.";
    } else {
      errors[field.key] = communitySettingError(field, values);
      const value = values[field.key];
      if (value !== undefined) submitted[field.key] = value;
    }
  }
  const review = () => {
    setValidate(true);
    const invalid = visible.find((field) => errors[field.key]);
    if (invalid) {
      const target = settingLayout(invalid);
      if (target) selectPage(target.page);
      return;
    }
    if (control.confirm) setConfirm(true);
    else onRun(submitted, selections);
  };
  const confirmation = control.confirm && (!visible.length || confirm) && (
    <ConfirmDialog
      title={control.name + "?"}
      description={[control.confirm, ...targets].join(" ")}
      confirmLabel={control.name}
      busy={busy}
      disabled={disabled}
      error={error}
      onClose={visible.length ? () => setConfirm(false) : close}
      onConfirm={() => {
        setConfirm(false);
        onRun(submitted, selections);
      }}
    />
  );
  if (!visible.length) return confirmation;
  return (
    <Dialog
      title={control.name}
      busy={busy}
      onClose={close}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <Text size="small" tone="muted">
          * Required. Inputs and results appear in run history. Keep credentials
          in app settings.
        </Text>
        {usesChoices && (
          <ActionGroup>
            <Button
              size="small"
              disabled={locked || loading}
              onClick={() => {
                setLoadError("");
                setOptions(undefined);
                setRefresh((value) => value + 1);
              }}
            >
              Refresh choices
            </Button>
            {loading && (
              <Text as="output" size="small" tone="muted">
                Loading choices…
              </Text>
            )}
          </ActionGroup>
        )}
        {loadError && (
          <Text role="alert" size="small" tone="danger">
            {loadError}
          </Text>
        )}
        <SettingsPages
          fields={visible}
          page={page}
          select={selectPage}
          errors={validate ? errors : {}}
        >
          {(field) => {
            const required = isOwnerSelection(field) || field.required;
            const choices = options?.[field.key] ?? [];
            if (field.type === "dynamic" && field.table)
              return (
                <OwnerTable
                  key={field.key}
                  label={field.label}
                  columns={field.table.columns}
                  description={field.description}
                  selected={selected[field.key]}
                  choices={choices}
                  disabled={locked || loading}
                  error={validate ? errors[field.key] : undefined}
                  select={(choice) =>
                    setSelected({ ...selected, [field.key]: choice })
                  }
                />
              );
            return (
              <Field
                size="reading"
                key={field.key}
                label={field.label + (required ? " *" : "")}
                description={field.description}
                error={validate ? errors[field.key] : undefined}
              >
                {isOwnerSelection(field) ? (
                  <>
                    <Select
                      aria-label={field.label}
                      disabled={locked || !choices.length}
                      filterLabel={
                        choices.length > 8 ? "Filter " + field.label : undefined
                      }
                      value={selected[field.key]?.value ?? ""}
                      options={[
                        {
                          value: "",
                          label:
                            options && !choices.length
                              ? "No available choices"
                              : "Choose…",
                        },
                        ...choices,
                      ]}
                      onValueChange={(value) => {
                        const copy = { ...selected };
                        const choice = choices.find(
                          (item) => item.value === value,
                        );
                        if (choice) copy[field.key] = choice;
                        else delete copy[field.key];
                        setSelected(copy);
                      }}
                    />
                    {selected[field.key] && (
                      <Text xstyle={styles.content} size="small">
                        {selected[field.key].label}
                      </Text>
                    )}
                  </>
                ) : (
                  <ScalarInput
                    field={field}
                    disabled={locked}
                    value={values[field.key]}
                    onChange={(value) => {
                      const next = { ...values };
                      if (value === null) delete next[field.key];
                      else next[field.key] = value;
                      setValues(next);
                    }}
                  />
                )}
              </Field>
            );
          }}
        </SettingsPages>
        {error && (
          <Text role="alert" size="small" tone="danger">
            {error}
          </Text>
        )}
      </div>
      <DialogActions>
        <Button size="small" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button
          size="small"
          variant="primary"
          loading={busy}
          disabled={disabled || loading || !!loadError}
          onClick={review}
        >
          {control.confirm ? "Review" : control.name}
        </Button>
      </DialogActions>
      {confirmation}
    </Dialog>
  );
}

export function OwnerControlResult({
  client,
  id,
  requestId,
  target,
  result,
}: {
  client: Stream3Client;
  id: string;
  requestId: string;
  target: Target;
  result: NonNullable<PluginOwnerControl["result"]>;
}) {
  const [text, setText] = useState("Waiting for result…");
  const [hasChapters, setHasChapters] = useState(false);
  const [retry, setRetry] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let remaining = 8;
    const inspect = async () => {
      try {
        const run = await client.request(
          "/api/automations/inspect",
          { id },
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (
          run.id !== id ||
          run.input.id !== requestId ||
          run.input.type !== "manual" ||
          run.automationId !== target.id ||
          run.revision !== target.expectedRevision ||
          run.dryRun ||
          run.ownerControl?.controlId !== target.controlId ||
          run.ownerControl.pluginId !== target.pluginId ||
          run.ownerControl.pluginRevision !== target.pluginRevision
        )
          throw new Error("This result is for another action.");
        switch (run.status) {
          case "completed": {
            const value = run.log.findLast(
              (row) => row.output && Object.hasOwn(row.output, result.key),
            )?.output?.[result.key];
            setHasChapters(
              !!result.youtubeChapters && typeof value === "string" && !!value,
            );
            setText(
              value === undefined
                ? "Action completed without a result."
                : typeof value === "string"
                  ? value
                  : JSON.stringify(value),
            );
            break;
          }
          case "cancelled":
          case "interrupted":
          case "failed":
            setText(
              "Action " + run.status + ". Check run history for details.",
            );
            break;
          default:
            if (--remaining) timer = setTimeout(() => void inspect(), 750);
            else {
              setText("Action still " + run.status + ".");
              setRetry(true);
            }
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        setText(
          cause instanceof Error ? cause.message : "Could not load result.",
        );
        setRetry(true);
      }
    };
    void inspect();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    client,
    id,
    requestId,
    target,
    result.key,
    result.youtubeChapters,
    attempt,
  ]);
  return (
    <div>
      <Text as="output" size="small" xstyle={styles.content}>
        {result.label} · {text}
      </Text>
      {hasChapters && <YoutubeChapterReview client={client} runId={id} />}
      {retry && (
        <Button
          size="small"
          onClick={() => {
            setText("Checking…");
            setRetry(false);
            setAttempt((value) => value + 1);
          }}
        >
          Check result
        </Button>
      )}
    </div>
  );
}
const styles = stylex.create({
  content: {
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
    maxHeight: 180,
    overflowY: "auto",
  },
});
