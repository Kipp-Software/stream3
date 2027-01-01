import * as stylex from "@stylexjs/stylex";
import {
  automationStepSummary,
  bindCommands,
  commandBindingError,
  reviewedCommandBindings,
  commandOverlaps,
  triggerAccess,
  type AutomationDraft,
  type AutomationSaved,
  type CommandBinding,
} from "@stream3/contracts";
import { CheckboxField } from "../ui/Checkbox";
import { Input } from "../ui/Field";
import { Text } from "../ui/Text";
import { integrationStyles as layout } from "../ui/integration.styles";

export type Review = {
  drafts: readonly AutomationDraft[];
  enabled: ReadonlySet<string>;
  bindings: ReadonlyMap<string, readonly CommandBinding[]>;
  approved?: string;
  settingsRevision?: number;
};
export function initialBindings(
  drafts: readonly AutomationDraft[],
  live: readonly AutomationSaved[],
) {
  const bindings = new Map<string, CommandBinding[]>();
  for (const { definition } of drafts) {
    const overrides = reviewedCommandBindings(
      definition,
      live.find((item) => item.definition.id === definition.id),
    );
    if (overrides?.length) bindings.set(definition.id, overrides);
  }
  return bindings;
}
export function reviewCommands(
  review: Review,
  live: readonly AutomationSaved[],
) {
  const selected = new Set(review.drafts.map((d) => d.definition.id));
  const definitions = live.filter((d) => !selected.has(d.definition.id));
  for (const draft of review.drafts) {
    const id = draft.definition.id;
    const bindings = review.bindings.get(id) ?? [];
    for (const binding of bindings) {
      const t = draft.definition.triggers[binding.trigger];
      const error =
        t?.type === "chat" && commandBindingError(t, binding.commands);
      if (error) return { error, overlaps: [], blocked: true };
    }
    definitions.push({
      ...draft,
      definition: bindCommands(draft.definition, bindings),
      enabled: review.enabled.has(id),
    });
  }
  const overlaps = commandOverlaps(definitions, selected);
  const signature = JSON.stringify(overlaps);
  return {
    overlaps,
    signature,
    blocked: overlaps.length > 0 && signature !== review.approved,
  };
}
export function CommandReview({
  review,
  setReview,
  blocked,
  check,
}: {
  review: Review;
  setReview: (value: Review) => void;
  blocked: boolean;
  check: ReturnType<typeof reviewCommands>;
}) {
  return (
    <>
      {review.drafts.map(({ definition }) => {
        const { id } = definition;
        const bindings = review.bindings.get(id) ?? [];
        return (
          <div key={id} {...stylex.props(layout.section)}>
            <CheckboxField
              disabled={blocked}
              checked={review.enabled.has(id)}
              label={definition.name}
              onCheckedChange={(value) => {
                const next = new Set(review.enabled);
                if (value) next.add(id);
                else next.delete(id);
                setReview({ ...review, enabled: next, approved: undefined });
              }}
            />
            {definition.conditions.length > 0 && (
              <Text size="small" tone="muted" xstyle={styles.wrap}>
                Match {definition.conditionMatch ?? "all"} conditions ·{" "}
                {definition.conditions
                  .map((c) =>
                    [c.field, c.operator, JSON.stringify(c.value)].join(" "),
                  )
                  .join(", ")}
              </Text>
            )}
            {[
              ...new Set(
                definition.steps.flatMap((step) =>
                  step.type === "script"
                    ? step.capabilities.operations.flatMap((op) => {
                        if (
                          !op.inputs ||
                          ![
                            "core.viewer-query",
                            "core.viewer-delete",
                            "core.viewer-batch",
                            "core.delete-message",
                            "points.reserve",
                            "points.settle",
                          ].includes(op.id)
                        )
                          return [];
                        return [
                          op.id +
                            " · " +
                            Object.entries(op.inputs)
                              .map(
                                ([key, value]) =>
                                  key + " " + JSON.stringify(value),
                              )
                              .join(" · "),
                        ];
                      })
                    : step.type === "core" &&
                        [
                          "viewer-query",
                          "viewer-delete",
                          "viewer-batch",
                          "delete-message",
                          "user-in-group",
                        ].includes(step.operation.type)
                      ? [automationStepSummary(step)]
                      : step.type === "points" &&
                          (step.operation.type === "reserve" ||
                            step.operation.type === "settle")
                        ? [
                            step.operation.type +
                              " · " +
                              step.operation.platform +
                              " · shared points " +
                              step.operation.definition,
                          ]
                        : [],
                ),
              ),
            ].map((access) => (
              <Text key={access} size="small" tone="muted" xstyle={styles.wrap}>
                {access}
              </Text>
            ))}
            {definition.triggers.map((t, index) => {
              if (t.type === "manual") return null;
              const commands = bindings.find(
                (b) => b.trigger === index,
              )?.commands;
              return (
                <div key={index} {...stylex.props(layout.section)}>
                  <Text tone="muted" size="small" xstyle={styles.wrap}>
                    {triggerAccess(t)}
                  </Text>
                  {t.type === "chat" &&
                    t.enabled !== false &&
                    ["command", "exact"].includes(t.mode ?? "command") &&
                    t.commands.length > 0 && (
                      <>
                        <Text tone="muted" size="small">
                          Rename for this deployment or clear a field to disable
                          that binding.
                        </Text>
                        {t.commands.map((original, i) => (
                          <Input
                            key={i}
                            size="small"
                            aria-label={
                              definition.name +
                              " · " +
                              t.provider +
                              " · " +
                              original
                            }
                            disabled={blocked}
                            placeholder={"Disabled · " + original}
                            maxLength={100}
                            value={commands ? (commands[i] ?? "") : original}
                            onChange={(event) => {
                              const changed = [...(commands ?? t.commands)];
                              changed[i] = event.currentTarget.value || null;
                              const others = bindings.filter(
                                (b) => b.trigger !== index,
                              );
                              if (
                                changed.some(
                                  (name, j) => name !== t.commands[j],
                                )
                              )
                                others.push({
                                  trigger: index,
                                  commands: changed,
                                });
                              const next = new Map(review.bindings);
                              if (others.length) next.set(id, others);
                              else next.delete(id);
                              setReview({
                                ...review,
                                bindings: next,
                                approved: undefined,
                              });
                            }}
                          />
                        ))}
                      </>
                    )}
                </div>
              );
            })}
          </div>
        );
      })}
      {check.error && (
        <Text role="alert" tone="danger">
          {check.error}
        </Text>
      )}
      {check.overlaps.length > 0 && (
        <section
          aria-label="Shared chat commands"
          {...stylex.props(layout.section)}
        >
          <Text tone="warning">
            One message may run multiple actions. Review their audiences and
            conditions.
          </Text>
          {check.overlaps.map(({ key, command, participants }) => (
            <div key={key} {...stylex.props(layout.section)}>
              <Text xstyle={styles.wrap}>
                {participants[0].trigger.provider} · {command}
              </Text>
              {participants.map((p) => (
                <Text
                  size="small"
                  key={JSON.stringify([p.id, p.index])}
                  xstyle={styles.wrap}
                >
                  {p.name} ({p.id}) · {triggerAccess(p.trigger)}
                  {p.conditions.length > 0
                    ? " · " + JSON.stringify(p.conditions)
                    : ""}
                </Text>
              ))}
            </div>
          ))}
          <CheckboxField
            disabled={blocked}
            checked={!check.blocked}
            label="Allow these shared commands"
            onCheckedChange={(value) =>
              setReview({
                ...review,
                approved: value ? check.signature : undefined,
              })
            }
          />
        </section>
      )}
    </>
  );
}
const styles = stylex.create({ wrap: { overflowWrap: "anywhere" } });
