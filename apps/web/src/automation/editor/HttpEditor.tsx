import { TemplateInput } from "./TemplateInput";
import { automationForm } from "../form.styles";
import type { AutomationHttpRequest } from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import { Field, Input } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { Select } from "../../ui/Select";
import { Section } from "../../ui/Section";
import { space } from "../../ui/tokens.stylex";
function RecordRows({
  label,
  value,
  change,
  max,
  valueLabel,
}: {
  label: string;
  value: Record<string, string>;
  change: (value: Record<string, string>) => void;
  max: number;
  valueLabel: string;
}) {
  return (
    <div {...stylex.props(styles.stack)}>
      {Object.entries(value).map(([key, text], index) => (
        <div key={index} {...stylex.props(styles.stack)}>
          <Field
            layout="row"
            xstyle={automationForm.field}
            label={`${label} ${index + 1} name`}
          >
            <Input
              value={key}
              onChange={(e) => {
                const next = e.target.value;
                if (next !== key && Object.hasOwn(value, next)) return;
                change(
                  Object.fromEntries(
                    Object.entries(value).map(([name, text]) => [
                      name === key ? next : name,
                      text,
                    ]),
                  ),
                );
              }}
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label={valueLabel}>
            {label === "Header" ? (
              <TemplateInput
                label={valueLabel}
                value={text}
                onChange={(text) => change({ ...value, [key]: text })}
              />
            ) : (
              <Input
                value={text}
                onChange={(e) => change({ ...value, [key]: e.target.value })}
              />
            )}
          </Field>
          <Button
            size="small"
            variant="quiet"
            onClick={() =>
              change(
                Object.fromEntries(
                  Object.entries(value).filter(([name]) => name !== key),
                ),
              )
            }
          >
            Remove {label.toLowerCase()} {index + 1}
          </Button>
        </div>
      ))}
      <Button
        size="small"
        disabled={Object.keys(value).length >= max}
        onClick={() => {
          let index = 1;
          while (Object.hasOwn(value, `field${index}`)) index += 1;
          change({ ...value, [`field${index}`]: "" });
        }}
      >
        Add {label.toLowerCase()}
      </Button>
    </div>
  );
}
export function AutomationHttpEditor({
  request,
  change,
}: {
  request: AutomationHttpRequest;
  change: (value: AutomationHttpRequest) => void;
}) {
  return (
    <>
      <Field layout="row" xstyle={automationForm.field} label="URL">
        <TemplateInput
          label="URL"
          value={request.url}
          onChange={(url) => change({ ...request, url })}
        />
      </Field>
      <Field layout="row" xstyle={automationForm.field} label="Method">
        <Select
          value={request.method}
          options={["GET", "POST", "PUT", "PATCH", "DELETE"].map((value) => ({
            value,
            label: value,
          }))}
          onValueChange={(method) =>
            change({ ...request, method: method as typeof request.method })
          }
        />
      </Field>
      {request.method !== "GET" && (
        <Field label="Request body">
          <TemplateInput
            label="Request body"
            multiline
            value={request.body ?? ""}
            onChange={(body) => change({ ...request, body: body || undefined })}
          />
        </Field>
      )}

      <RecordRows
        label="Result field"
        valueLabel="JSON path"
        value={request.select}
        max={32}
        change={(select) => change({ ...request, select })}
      />
      <Section
        title="Headers"
        hint={`${Object.keys(request.headers ?? {}).length}`}
        open={false}
      >
        <RecordRows
          label="Header"
          valueLabel="Header value"
          value={request.headers ?? {}}
          max={16}
          change={(headers) => change({ ...request, headers })}
        />
      </Section>
    </>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.sm },
});
