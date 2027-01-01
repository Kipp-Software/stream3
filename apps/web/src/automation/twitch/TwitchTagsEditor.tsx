import * as stylex from "@stylexjs/stylex";
import type {
  AccountConnection,
  TwitchTagsOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { Plus, X } from "lucide-react";
import { space } from "../../ui/tokens.stylex";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function TwitchTagsEditor({
  operation: op,
  change,
  accounts,
}: {
  operation: TwitchTagsOperation;
  change: (op: TwitchTagsOperation) => void;
  accounts: readonly AccountConnection[];
}) {
  return (
    <>
      {op.type === "tag-set" ? (
        <>
          {op.tags.map((tag, index) => (
            <Field
              key={index}
              label={`Tag ${index + 1}`}
              layout="row"
              xstyle={automationForm.field}
            >
              <div {...stylex.props(styles.row)}>
                <div {...stylex.props(styles.input)}>
                  <TemplateInput
                    label={`Tag ${index + 1}`}
                    value={tag}
                    onChange={(value) =>
                      change({
                        ...op,
                        tags: op.tags.map((current, i) =>
                          i === index ? value : current,
                        ),
                      })
                    }
                  />
                </div>
                <Button
                  variant="quiet"
                  size="small"
                  aria-label={`Remove tag ${index + 1}`}
                  title={`Remove tag ${index + 1}`}
                  onClick={() =>
                    change({
                      ...op,
                      tags: op.tags.filter((_, i) => i !== index),
                    })
                  }
                >
                  <X size={12} />
                </Button>
              </div>
            </Field>
          ))}
          <Button
            variant="quiet"
            size="small"
            disabled={op.tags.length >= 10}
            onClick={() => change({ ...op, tags: [...op.tags, ""] })}
          >
            <Plus size={12} />
            Add tag
          </Button>
        </>
      ) : op.type === "tag-clear" ? null : (
        <Field label="Tag" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label="Tag"
            value={op.tag}
            onChange={(tag) => change({ ...op, tag })}
          />
        </Field>
      )}

      {accounts.some(
        (account) =>
          account.provider === "twitch" &&
          account.status === "connected" &&
          !account.scopes.includes("channel:manage:broadcast"),
      ) && (
        <Text size="small" tone="warning">
          Reconnect Twitch in Connections to grant broadcast management access.
        </Text>
      )}
    </>
  );
}
const styles = stylex.create({
  row: { display: "flex", alignItems: "center", gap: space.xs, minWidth: 0 },
  input: { flexGrow: 1, minWidth: 0 },
});
