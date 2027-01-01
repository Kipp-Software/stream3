import {
  triggerConnection,
  useObsTargetSummary,
} from "../obs/ObsConnectionSelect";
import { useAutomationObsConnections } from "../AutomationCatalogContext";
import { TriggerPicker } from "./TriggerPicker";
import { AddStepPicker } from "./AddStepPicker";
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { GitBranch, Plus, TriangleAlert, Zap } from "lucide-react";
import type { AutomationDefinition, ApiOutput } from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { ToolbarButton } from "../../ui/Toolbar";
import { Select } from "../../ui/Select";
import { colors, space } from "../../ui/tokens.stylex";
import {
  conditionSummary,
  sameFlowSelection,
  triggerSummary,
  type FlowProblem,
  type FlowSelection,
} from "./flow-model";

export function FlowOutline({
  definition,
  catalog,
  selection,
  select,
  problems,
  addTrigger,
  addCondition,
  addStep,
  changeConditionMatch,
  children,
}: {
  definition: AutomationDefinition;
  catalog: ApiOutput<"/api/automations/catalog"> | null;
  selection: FlowSelection;
  select: (selection: FlowSelection) => void;
  problems: readonly FlowProblem[];
  addTrigger: (trigger: AutomationDefinition["triggers"][number]) => void;
  addCondition: () => void;
  addStep: (steps: AutomationDefinition["steps"], index: number) => void;
  changeConditionMatch: (match: "all" | "any") => void;
  children?: ReactNode;
}) {
  const targetSummary = useObsTargetSummary();
  const { connections } = useAutomationObsConnections();
  const row = (target: FlowSelection, summary: string) => {
    const errors = problems.filter((problem) =>
      sameFlowSelection(problem.target, target),
    );
    return (
      <ToolbarButton
        key={"index" in target ? target.index : target.type}
        variant="quiet"
        size="small"
        data-flow-target={`${target.type}-${"index" in target ? target.index : ""}`}
        aria-pressed={sameFlowSelection(selection, target)}
        aria-invalid={errors.length > 0 || undefined}
        title={summary}
        xstyle={[
          styles.item,
          sameFlowSelection(selection, target) && styles.selected,
        ]}
        onClick={() => select(target)}
      >
        {target.type === "trigger" ? (
          <Zap size={14} />
        ) : (
          <GitBranch size={14} />
        )}
        <span {...stylex.props(styles.caption)}>
          <span>{summary}</span>
          {errors.map((error, index) => (
            <span key={index} {...stylex.props(styles.error)}>
              <TriangleAlert size={12} />
              {error.message}
            </span>
          ))}
        </span>
      </ToolbarButton>
    );
  };
  return (
    <>
      <section aria-label="When" {...stylex.props(styles.section)}>
        <div {...stylex.props(styles.header, styles.whenHeader)}>
          <h3 {...stylex.props(styles.heading)}>When</h3>
          <TriggerPicker
            catalog={catalog}
            label="Add trigger"
            disabled={definition.triggers.length >= 8}
            onSelect={addTrigger}
            actionTrigger={
              <Button size="small" variant="quiet">
                <Plus size={13} />
                Add trigger
              </Button>
            }
          />
        </div>
        {definition.triggers.map((trigger, index) =>
          row(
            { type: "trigger", index },
            targetSummary(
              triggerConnection(trigger),
              triggerSummary(trigger, catalog),
            ),
          ),
        )}
      </section>
      <section aria-label="Only if" {...stylex.props(styles.section)}>
        <div {...stylex.props(styles.header, styles.ifHeader)}>
          <div {...stylex.props(styles.conditionHeading)}>
            <h3 {...stylex.props(styles.heading)}>If</h3>
            <Select
              xstyle={styles.match}
              aria-label="Condition matching"
              value={definition.conditionMatch ?? "all"}
              options={[
                { value: "all", label: "all of" },
                { value: "any", label: "any of" },
              ]}
              onValueChange={(value) => {
                if (value === "all" || value === "any")
                  changeConditionMatch(value);
              }}
            />
          </div>
          <Button
            size="small"
            variant="quiet"
            disabled={definition.conditions.length >= 16}
            data-add-condition
            onClick={addCondition}
          >
            <Plus size={13} />
            Add condition
          </Button>
        </div>
        {definition.conditions.map((condition, index) =>
          row(
            { type: "condition", index },
            conditionSummary(condition, connections),
          ),
        )}
      </section>
      <section aria-label="Then" {...stylex.props(styles.section)}>
        <div {...stylex.props(styles.header, styles.thenHeader)}>
          <h3 {...stylex.props(styles.heading)}>
            Then <span {...stylex.props(styles.hint)}>run steps in order</span>
          </h3>
          <AddStepPicker
            steps={definition.steps}
            index={definition.steps.length}
            change={addStep}
          />
        </div>
        {children}
      </section>
    </>
  );
}
const styles = stylex.create({
  conditionHeading: { display: "flex", alignItems: "center", gap: space.xs },
  match: { width: "auto", minWidth: 80, flex: "0 0 auto", fontWeight: 400 },
  header: {
    height: 36,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    position: "sticky",
    top: 0,
    zIndex: 2,
    backgroundColor: colors["--bg"],
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    paddingBlock: space.xs,
  },
  whenHeader: { top: 0, zIndex: 5 },
  ifHeader: { top: 36, zIndex: 4 },
  thenHeader: { top: 72, zIndex: 3 },
  section: { display: "contents" },
  heading: {
    display: "flex",
    gap: space.sm,
    alignItems: "baseline",
    flexWrap: "wrap",
    marginBlock: 0,
    marginInline: 0,
    paddingInline: space.sm,
    paddingBottom: 0,
    fontSize: 12,
    fontWeight: 600,
  },
  hint: { color: colors["--muted"], fontWeight: 400, fontSize: 11 },
  item: {
    justifyContent: "flex-start",
    textAlign: "left",
    color: colors["--text"],
    minWidth: 0,
    width: "100%",
    paddingBlock: space.md,
  },
  selected: { backgroundColor: colors["--hover"] },
  caption: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  error: {
    color: colors["--danger"],
    display: "flex",
    gap: space.xs,
    alignItems: "baseline",
    fontSize: 11,
  },
});
