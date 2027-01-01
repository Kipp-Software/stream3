import type {
  TwitchClipCreateOperation,
  TwitchClipDownloadOperation,
  AccountConnection,
} from "@stream3/contracts";
import { twitchClipCreateError, twitchClipIdsError } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { Button } from "../../ui/Button";
import { ActionGroup } from "../../ui/ActionGroup";
import { CheckboxField } from "../../ui/Checkbox";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function TwitchClipsEditor({
  operation: op,
  change,
  accounts,
}: {
  operation: TwitchClipCreateOperation | TwitchClipDownloadOperation;
  accounts: readonly AccountConnection[];
  change: (op: TwitchClipCreateOperation | TwitchClipDownloadOperation) => void;
}) {
  const error =
    op.type === "clip-create"
      ? twitchClipCreateError(op)
      : twitchClipIdsError(op.clipIds);
  return (
    <>
      {op.type === "clip-create" ? (
        <>
          <Field label="Clip title" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Clip title"
              value={op.title ?? ""}
              maxLength={2000}
              onChange={(title) => change({ ...op, title })}
            />
          </Field>
          <Field label="Seconds" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Clip duration"
              value={String(op.duration ?? 30)}
              maxLength={2000}
              onChange={(duration) => change({ ...op, duration })}
            />
          </Field>
          <CheckboxField
            label="Include a short delay"
            checked={op.hasDelay}
            onCheckedChange={(hasDelay) => change({ ...op, hasDelay })}
          />
        </>
      ) : (
        <>
          {op.clipIds.map((id, index) => (
            <Field
              key={index}
              label={`Clip ${index + 1}`}
              layout="row"
              xstyle={automationForm.field}
            >
              <ActionGroup>
                <TemplateInput
                  label={`Clip ID ${index + 1}`}
                  maxLength={2000}
                  value={id}
                  onChange={(value) =>
                    change({
                      ...op,
                      clipIds: op.clipIds.map((prior, i) =>
                        i === index ? value : prior,
                      ),
                    })
                  }
                />
                <Button
                  size="small"
                  onClick={() =>
                    change({
                      ...op,
                      clipIds: op.clipIds.filter((_, i) => i !== index),
                    })
                  }
                >
                  Remove
                </Button>
              </ActionGroup>
            </Field>
          ))}
          <Button
            size="small"
            disabled={op.clipIds.length >= 10}
            onClick={() => change({ ...op, clipIds: [...op.clipIds, ""] })}
          >
            Add clip ID
          </Button>
        </>
      )}
      {accounts.some(
        (account) =>
          account.provider === "twitch" &&
          account.status === "connected" &&
          (op.type === "clip-create"
            ? !account.scopes.includes("clips:edit")
            : !account.scopes.some(
                (scope) =>
                  scope === "channel:manage:clips" ||
                  scope === "editor:manage:clips",
              )),
      ) && (
        <Text size="small" tone="warning">
          Reconnect Twitch in Connections to grant{" "}
          {op.type === "clip-create" ? "clip creation" : "clip download"}{" "}
          access.
        </Text>
      )}
      {error && (
        <Text size="small" tone="danger">
          {error}
        </Text>
      )}
    </>
  );
}
