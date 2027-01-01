import * as stylex from "@stylexjs/stylex";
import { Section } from "../ui/Section";
import { colors, space, type } from "../ui/tokens.stylex";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { Button } from "../ui/Button";
import { CheckboxField } from "../ui/Checkbox";
import { Field, Input, Textarea } from "../ui/Field";
import { Plus, Trash2 } from "lucide-react";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuLabel,
  MenuDescription,
  MenuSeparator,
} from "../ui/Menu";
import {
  customEventRecipes,
  addCustomEventRecipe,
} from "./custom-event-recipes";
import {
  parseMetricSample,
  validateCustomEvents,
  webhookShareFields,
  customEventMappingTypes,
  customActivityTypes,
  alertEvents,
  type CustomEventDefinition,
} from "@stream3/contracts";
export function CustomEventEditor({
  definitions,
  disabled,
  onChange,
  webhook = false,
}: {
  definitions: readonly CustomEventDefinition[];
  disabled: boolean;
  onChange: (definitions: CustomEventDefinition[]) => void;
  webhook?: boolean;
}) {
  function edit(index: number, patch: Partial<CustomEventDefinition>) {
    onChange(
      definitions.map((definition, i) =>
        i === index ? { ...definition, ...patch } : definition,
      ),
    );
  }
  let error = "";
  try {
    validateCustomEvents(definitions);
  } catch (reason) {
    error = (reason as Error).message;
  }
  return (
    <div {...stylex.props(styles.root)}>
      <h4 {...stylex.props(styles.title)}>Alert events</h4>
      {definitions.map((definition, index) => {
        let fields: ReturnType<typeof parseMetricSample> = [];
        try {
          fields = parseMetricSample(definition.sample);
        } catch {
          /* The validation message retains the draft below. */
        }
        return (
          <Section
            key={index}
            title={definition.label || "New event"}
            hint={definition.type || "Choose a type"}
          >
            <div {...stylex.props(styles.fields)}>
              <Field label="Event type">
                <Input
                  aria-label={`Event ${index + 1} type`}
                  value={definition.type}
                  maxLength={120}
                  disabled={disabled}
                  placeholder="merch.order"
                  onChange={(event) =>
                    edit(index, { type: event.target.value })
                  }
                />
              </Field>
              <Field label="Label">
                <Input
                  aria-label={`Event ${index + 1} label`}
                  value={definition.label}
                  maxLength={120}
                  disabled={disabled}
                  placeholder="Merch purchase"
                  onChange={(event) =>
                    edit(index, { label: event.target.value })
                  }
                />
              </Field>
              <Field label="Intake">
                <Select
                  aria-label="Event intake"
                  disabled={disabled}
                  value={definition.intake ?? "activity"}
                  options={[
                    { value: "activity", label: "Activity and automations" },
                    { value: "chat", label: "Chat only" },
                  ]}
                  onValueChange={(value) =>
                    edit(index, {
                      intake: value === "chat" ? "chat" : "activity",
                      ...(value === "chat" ? { share: undefined } : {}),
                      ...(value === "chat" && !definition.chatDisplay
                        ? { chatDisplay: "message" }
                        : {}),
                    })
                  }
                />
              </Field>
              <Field label="Live Chat">
                <Select
                  aria-label="Display in Live Chat"
                  disabled={disabled}
                  value={definition.chatDisplay ?? "off"}
                  options={[
                    { value: "off", label: "Hidden" },
                    { value: "message", label: "Chat message" },
                    { value: "notice", label: "Event notice" },
                  ]}
                  onValueChange={(value) =>
                    edit(index, {
                      chatDisplay:
                        value === "message" || value === "notice"
                          ? value
                          : undefined,
                    })
                  }
                />
              </Field>
              <Field label="Alert category">
                <Select
                  aria-label={`Event ${index + 1} alert category`}
                  value={definition.activityType ?? "custom"}
                  disabled={disabled}
                  options={[
                    { value: "custom", label: "Custom event" },
                    ...customActivityTypes.map((value) => ({
                      value,
                      label: alertEvents[value],
                    })),
                  ]}
                  onValueChange={(value) => {
                    if (value === "custom")
                      edit(index, { activityType: undefined });
                    else {
                      const activityType = customActivityTypes.find(
                        (type) => type === value,
                      );
                      if (activityType) edit(index, { activityType });
                    }
                  }}
                />
                <Text size="caption" tone="muted">
                  Controls alert matching and observed totals. The event type
                  still identifies this payload in automations.
                </Text>
              </Field>
              <Field label="Sample payload">
                <Textarea
                  aria-label={`Event ${index + 1} sample`}
                  value={definition.sample}
                  rows={4}
                  maxLength={32000}
                  disabled={disabled}
                  spellCheck={false}
                  placeholder={
                    '{ "customer": string, "total": number, "currency": "USD" }'
                  }
                  onChange={(event) =>
                    edit(index, { sample: event.target.value })
                  }
                />
              </Field>
              <Section
                title="Structured fields"
                open={Object.keys(definition.structuredFields ?? {}).length > 0}
              >
                {Object.entries(definition.structuredFields ?? {}).map(
                  ([name, kind], fieldIndex) => (
                    <div key={fieldIndex} {...stylex.props(styles.fields)}>
                      <Field label="Field name">
                        <Input
                          aria-label={`Event ${index + 1} structured field ${fieldIndex + 1} name`}
                          value={name}
                          disabled={disabled}
                          maxLength={40}
                          onChange={(event) => {
                            const next = event.target.value;
                            if (
                              next !== name &&
                              Object.hasOwn(
                                definition.structuredFields ?? {},
                                next,
                              )
                            )
                              return;
                            edit(index, {
                              structuredFields: Object.fromEntries(
                                Object.entries(
                                  definition.structuredFields ?? {},
                                ).map(([key, value]) => [
                                  key === name ? next : key,
                                  value,
                                ]),
                              ),
                            });
                          }}
                        />
                      </Field>
                      <Field label="Type">
                        <Select
                          aria-label={`Event ${index + 1} structured field ${fieldIndex + 1} type`}
                          value={kind}
                          disabled={disabled}
                          options={[
                            { value: "array", label: "Array" },
                            { value: "object", label: "Object" },
                          ]}
                          onValueChange={(value) => {
                            if (value === "array" || value === "object")
                              edit(index, {
                                structuredFields: {
                                  ...definition.structuredFields,
                                  [name]: value,
                                },
                              });
                          }}
                        />
                      </Field>
                      <Button
                        size="small"
                        disabled={disabled}
                        onClick={() =>
                          edit(index, {
                            structuredFields: Object.fromEntries(
                              Object.entries(
                                definition.structuredFields ?? {},
                              ).filter(([key]) => key !== name),
                            ),
                          })
                        }
                      >
                        Remove structured field
                      </Button>
                    </div>
                  ),
                )}
                <Button
                  size="small"
                  disabled={
                    disabled ||
                    Object.keys(definition.structuredFields ?? {}).length >= 8
                  }
                  onClick={() => {
                    let name = "collection";
                    let count = 1;
                    while (
                      Object.hasOwn(definition.structuredFields ?? {}, name)
                    )
                      name = `collection_${count++}`;
                    edit(index, {
                      structuredFields: {
                        ...definition.structuredFields,
                        [name]: "array",
                      },
                    });
                  }}
                >
                  Add structured field
                </Button>
                {Object.keys(definition.structuredFields ?? {}).length > 0 &&
                /_json["']/.test(definition.sample) ? (
                  <Text as="p" tone="muted" size="caption" xstyle={styles.note}>
                    Legacy JSON text fields still have a 2,000-character limit.
                    Retarget automations to the collection, then remove the
                    corresponding *_json field from Sample payload. Existing
                    fields are never removed automatically.
                  </Text>
                ) : null}
              </Section>
              <Section title="Map standard fields" open={false}>
                {Object.entries(customEventMappingTypes).map(
                  ([target, type]) => (
                    <Field
                      layout="row"
                      key={target}
                      label={target === "name" ? "Name *" : target}
                    >
                      <Select
                        aria-label={`${definition.type || `Event ${index + 1}`} ${target} mapping`}
                        disabled={disabled}
                        value={definition.mapping[target] ?? ""}
                        onValueChange={(selectedValue) => {
                          const mapping = { ...definition.mapping };
                          if (selectedValue) mapping[target] = selectedValue;
                          else delete mapping[target];
                          const shared = definition.share?.filter(
                            (field) => field !== target,
                          );
                          edit(index, {
                            mapping,
                            share: shared?.length ? shared : undefined,
                          });
                        }}
                        options={[
                          {
                            value: "",
                            label:
                              target === "name"
                                ? "Choose a text field"
                                : "Unmapped",
                          },
                          ...(fields
                            .filter((field) => field.type === type)
                            .map((field) => ({
                              value: field.key,
                              label: field.key,
                            })) ?? []),
                          ...(definition.mapping[target] &&
                          !fields.some(
                            (field) =>
                              field.key === definition.mapping[target] &&
                              field.type === type,
                          )
                            ? [
                                {
                                  value: definition.mapping[target],
                                  label: (
                                    <>
                                      {definition.mapping[target]} | unavailable
                                    </>
                                  ),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </Field>
                  ),
                )}
              </Section>
              {webhook && definition.intake !== "chat" && (
                <Section
                  title="Generic webhook sharing"
                  open={!!definition.share?.length}
                >
                  <Text as="p" tone="muted" size="caption" xstyle={styles.note}>
                    Developer API subscribers need permission for this source
                    and event type. Only selected fields from verified generic
                    webhooks are shared.
                  </Text>
                  {webhookShareFields.map((field) => (
                    <CheckboxField
                      key={field}
                      label={`Share ${field}`}
                      disabled={disabled || !definition.mapping[field]}
                      checked={definition.share?.includes(field) ?? false}
                      onCheckedChange={(checked) => {
                        const current = definition.share ?? [];
                        const share = checked
                          ? [...current, field]
                          : current.filter((key) => key !== field);
                        edit(index, {
                          share: share.length ? share : undefined,
                        });
                      }}
                    />
                  ))}
                </Section>
              )}
              <div {...stylex.props(styles.tokens)}>
                {fields.map((field) => (
                  <code
                    key={field.key}
                    title={field.type}
                    {...stylex.props(styles.token)}
                  >{`{${field.key}}`}</code>
                ))}
              </div>
              <Button
                type="button"
                variant="danger"
                size="small"
                disabled={disabled}
                onClick={() =>
                  onChange(definitions.filter((_, i) => i !== index))
                }
              >
                <Trash2 size={12} /> Remove event
              </Button>
            </div>
          </Section>
        );
      })}
      {error && (
        <Text as="p" tone="danger" role="alert">
          {error}
        </Text>
      )}
      <Menu>
        <MenuTrigger
          disabled={disabled || definitions.length >= 32}
          render={<Button type="button" variant="quiet" size="small" />}
        >
          <Plus size={12} /> Add event type
        </MenuTrigger>
        <MenuPopup label="Add an alert event" align="start" width={280}>
          {customEventRecipes.map((recipe) => {
            const exists = definitions.some(
              (definition) => definition.type === recipe.definition.type,
            );
            return (
              <MenuItem
                key={recipe.definition.type}
                disabled={exists || disabled || definitions.length >= 32}
                onClick={() =>
                  onChange(addCustomEventRecipe(definitions, recipe.definition))
                }
              >
                <div>
                  <MenuLabel>
                    {recipe.definition.label}
                    {exists ? " · added" : ""}
                  </MenuLabel>
                  <MenuDescription>{recipe.description}</MenuDescription>
                </div>
              </MenuItem>
            );
          })}
          <MenuSeparator />
          <MenuItem
            disabled={disabled || definitions.length >= 32}
            onClick={() =>
              onChange([
                ...definitions,
                {
                  type: "",
                  label: "",
                  sample: '{ "name": string, "message": string }',
                  mapping: { name: "name", message: "message" },
                },
              ])
            }
          >
            <MenuLabel>Custom event</MenuLabel>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

const styles = stylex.create({
  root: { display: "grid", gap: space.md, minWidth: 0 },
  title: {
    marginBlock: 0,
    marginInline: 0,
    fontSize: type.body,
    fontWeight: 500,
  },
  fields: { display: "grid", gap: space.md },
  note: { marginBlock: 0, marginInline: 0 },
  tokens: { display: "flex", flexWrap: "wrap", gap: space.xs },
  token: {
    paddingBlock: 3,
    paddingInline: 3,
    borderRadius: 4,
    backgroundColor: colors["--input"],
    fontSize: type.caption,
    overflowWrap: "anywhere",
  },
});
