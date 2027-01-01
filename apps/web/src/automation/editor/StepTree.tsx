import { useAutomationObsConnections } from "../AutomationCatalogContext";
import { StatusRegion } from "../../ui/StatusRegion";
import { Fieldset } from "../../ui/Fieldset";
import { AddStepPicker } from "./AddStepPicker";
import { useObsTargetSummary } from "../obs/ObsConnectionSelect";
import { conditionSummary } from "./flow-model";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import * as stylex from "@stylexjs/stylex";
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  Plus,
  TriangleAlert,
} from "lucide-react";
import { automationStepSummary, type AutomationStep } from "@stream3/contracts";
import {
  automationStepGroups,
  automationStepTree,
  moveAutomationStep,
  type AutomationTreeNode,
} from "./authoring";
import { AutomationBadge, stepTone, stepAppearance } from "../appearance";
import { Button, IconButton } from "../../ui/Button";
import { ToolbarButton } from "../../ui/Toolbar";
import { Text } from "../../ui/Text";
import { accessibility } from "../../ui/accessibility.stylex";
import { colors, space } from "../../ui/tokens.stylex";

import {
  stepDropAt,
  type StepDropTarget as Target,
  type StepDragSlot,
} from "./step-drag";
export function AutomationStepTree({
  steps,
  selected,
  select,
  change,
  names,
  problems = [],
  scrollContainer: scrollContainerRef,
  alerts,
}: {
  alerts?: readonly {
    overlayId: string;
    layerId: string;
    overlayName: string;
    layerName: string;
  }[];
  problems?: readonly { index: number; message: string }[];
  scrollContainer?: RefObject<HTMLDivElement | null>;
  steps: readonly AutomationStep[];
  selected: number;
  select: (index: number) => void;
  change: (steps: AutomationStep[], selected: number) => void;
  names: ReadonlyMap<string, string>;
}) {
  const tree = useMemo(() => automationStepTree(steps), [steps]);
  // Object identity follows groups across reorders without adding IDs to persisted user data.
  const [collapsed, setCollapsed] = useState<ReadonlySet<AutomationStep>>(
    new Set(),
  );
  const [previousTree, setPreviousTree] = useState({ steps, selected });
  if (previousTree.steps !== steps || previousTree.selected !== selected) {
    setPreviousTree({ steps, selected });
    setCollapsed((current) => {
      const next = new Set([...current].filter((step) => steps.includes(step)));
      for (const group of automationStepGroups(steps))
        if (selected > group.start && selected < group.end)
          next.delete(steps[group.start]);
      return next.size === current.size &&
        [...next].every((step) => current.has(step))
        ? current
        : next;
    });
  }
  const [hover, setHover] = useState<Target | null>(null);
  const [floating, setFloating] = useState<{ x: number; y: number } | null>(
    null,
  );
  const positions = useRef(
    new Map<AutomationStep, { top: number; left: number }>(),
  );
  const animations = useRef(new Map<AutomationStep, Animation>());
  const [announcement, setAnnouncement] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const drag = useRef<{
    index: number;
    x: number;
    y: number;
    active: boolean;
    base: readonly AutomationStep[];
    target: Target | null;
    slots: StepDragSlot[];
  } | null>(null);
  const [dragView, setDragView] = useState<{
    index: number;
    base: readonly AutomationStep[];
  } | null>(null);
  // Preview the same pure move that will be committed on release. Hit targets stay
  // in their original positions so sliding rows cannot oscillate beneath the pointer.
  const moved =
    hover && dragView && dragView.base === steps
      ? moveAutomationStep(steps, dragView.index, hover.drop)
      : null;
  const project = (nodes: AutomationTreeNode[]): AutomationTreeNode[] =>
    nodes.map((node) => {
      const index = steps.indexOf(moved!.steps[node.index]);
      if (node.type === "step") return { ...node, index };
      if (node.type === "block")
        return {
          ...node,
          index,
          end: steps.indexOf(moved!.steps[node.end - 1]) + 1,
          sections: node.sections.map((section) => ({
            ...section,
            marker:
              section.marker === null
                ? null
                : steps.indexOf(moved!.steps[section.marker]),
            children: project(section.children),
          })),
        };
      return {
        ...node,
        index,
        end: steps.indexOf(moved!.steps[node.end - 1]) + 1,
        otherwise:
          node.otherwise === null
            ? null
            : (() => {
                const at = steps.indexOf(moved!.steps[node.otherwise]);
                return at < 0 ? null : at;
              })(),
        thenSteps: project(node.thenSteps),
        elseSteps: project(node.elseSteps),
      };
    });
  const displayed = moved ? project(automationStepTree(moved.steps)!) : tree;
  useLayoutEffect(() => {
    const scrollTop =
      scrollContainerRef?.current?.scrollTop ?? root.current?.scrollTop ?? 0;
    const next = new Map<AutomationStep, { top: number; left: number }>();
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    root.current
      ?.querySelectorAll<HTMLElement>("[data-step-row]")
      .forEach((el) => {
        if (!el.getClientRects().length) return;
        const identity = steps[Number(el.dataset.stepRow)];
        const rect = el.getBoundingClientRect();
        const transform = new DOMMatrixReadOnly(
          window.getComputedStyle(el).transform,
        );
        const position = {
          top: rect.top - transform.m42 + scrollTop,
          left: rect.left - transform.m41,
        };
        const previous = positions.current.get(identity);
        animations.current.get(identity)?.cancel();
        animations.current.delete(identity);
        if (previous && !reduce) {
          const dx = previous.left + transform.m41 - position.left;
          const dy = previous.top + transform.m42 - position.top;
          if (dx || dy)
            animations.current.set(
              identity,
              el.animate(
                [
                  { transform: `translate(${dx}px, ${dy}px)` },
                  { transform: "translate(0, 0)" },
                ],
                { duration: 160, easing: "ease-out" },
              ),
            );
        }
        next.set(identity, position);
      });
    for (const [index, animation] of animations.current) {
      if (!next.has(index)) {
        animation.cancel();
        animations.current.delete(index);
      }
    }
    positions.current = next;
  }, [hover, steps, collapsed, scrollContainerRef]);
  useEffect(
    () => () => animations.current.forEach((animation) => animation.cancel()),
    [],
  );
  const targets: Target[] = [
    { id: "root", drop: { type: "root" }, label: "End of action" },
  ];
  const collect = (nodes: AutomationTreeNode[]) => {
    for (const n of nodes)
      if (n.type === "block") {
        n.sections.forEach((section, at) => {
          targets.push({
            id: `${n.index}:section:${at}`,
            drop: { type: "section", index: n.index, section: at },
            label: section.label,
          });
          collect(section.children);
        });
      } else if (n.type === "branch") {
        for (const branch of ["then", "else"] as const)
          targets.push({
            id: `${n.index}:${branch}`,
            drop: { type: "branch", index: n.index, branch },
            label: `${branch === "then" ? "Then" : "Else"} / If ${n.index + 1}`,
          });
        collect(n.thenSteps);
        collect(n.elseSteps);
      }
  };
  if (tree) collect(tree);
  const commit = (from: number, target: Target) => {
    const result = moveAutomationStep(steps, from, target.drop);
    if (!result) return;
    change(result.steps, result.index);
    setAnnouncement(`Moved to ${target.label}`);
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLElement>(
          `[data-flow-target="step-${result.index}"]`,
        )
        ?.focus(),
    );
  };
  const targetSummary = useObsTargetSummary();
  const { connections } = useAutomationObsConnections();
  const summary = (index: number) => {
    const step = steps[index];
    if (step.type === "alert") {
      const alert = alerts?.find(
        (alert) =>
          alert.overlayId === step.overlayId && alert.layerId === step.layerId,
      );
      return alert
        ? `Show ${alert.overlayName} / ${alert.layerName}`
        : step.layerId
          ? `Published alert / ${step.layerId}`
          : "Choose a published alert";
    }
    if (step.type === "if")
      return conditionSummary(step.condition, connections);
    if (
      step.type === "obs" ||
      step.type === "obs-read" ||
      step.type === "obs-request"
    )
      return targetSummary(step.connectionId, automationStepSummary(step));
    return step.type === "call" || step.type === "enqueue"
      ? `${names.get(step.automationId) ?? "Choose an action"}${step.type === "enqueue" ? (step.completion.type === "wait" ? " / Wait" : " / Continue") : ""}`
      : automationStepSummary(step);
  };
  const zone = (target: Target, empty = false) => (
    <div
      data-drop-zone={target.id}
      {...stylex.props(
        styles.zone,
        empty && styles.empty,
        hover?.id === target.id && styles.drop,
      )}
    >
      {empty ? "Drop a step here" : target.label}
    </div>
  );
  const row = (index: number, branch = false) => (
    <div
      data-step-row={index}
      {...stylex.props(
        styles.row,
        floating && dragView?.index === index && styles.dragSource,
        !branch && moved && dragView?.index === index && styles.landing,
      )}
    >
      {branch && (
        <IconButton
          variant="quiet"
          data-no-drag
          label={`${collapsed.has(steps[index]) ? "Expand" : "Collapse"} ${stepAppearance[steps[index].type].label} ${index + 1}`}
          aria-expanded={!collapsed.has(steps[index])}
          onClick={() => {
            const closing = !collapsed.has(steps[index]);
            setCollapsed((current) => {
              const next = new Set(
                [...current].filter((step) => steps.includes(step)),
              );
              if (closing) next.add(steps[index]);
              else next.delete(steps[index]);
              return next;
            });
            if (
              closing &&
              selected > index &&
              selected <
                (automationStepGroups(steps).find((g) => g.start === index)
                  ?.end ?? index)
            )
              select(index);
          }}
        >
          {collapsed.has(steps[index]) ? (
            <ChevronRight size={13} />
          ) : (
            <ChevronDown size={13} />
          )}
        </IconButton>
      )}
      <ToolbarButton
        data-flow-target={`step-${index}`}
        variant="quiet"
        size="small"
        aria-pressed={selected === index}
        aria-invalid={
          problems.some((problem) => problem.index === index) || undefined
        }
        title={summary(index)}
        xstyle={[
          styles.step,
          stepTone(steps[index].type),
          selected === index && styles.selected,
        ]}
        onClick={() => {
          if (!suppressClick.current) select(index);
        }}
      >
        <GripVertical size={12} aria-hidden="true" />
        <span {...stylex.props(styles.number)}>{index + 1}</span>
        <span {...stylex.props(styles.caption)}>
          <AutomationBadge kind={{ entity: "step", type: steps[index].type }} />
          <span {...stylex.props(styles.summary)}>{summary(index)}</span>
          {problems
            .filter((problem) => problem.index === index)
            .map((problem, at) => (
              <span key={at} {...stylex.props(styles.error)}>
                <TriangleAlert size={12} />
                {problem.message}
              </span>
            ))}
          {problems.some(
            (problem) =>
              problem.index > index &&
              problem.index <
                (automationStepGroups(steps).find(
                  (group) => group.start === index,
                )?.end ?? index),
          ) && (
            <span {...stylex.props(styles.error)}>
              <TriangleAlert size={12} />
              This block contains problems
            </span>
          )}
          {steps[index].enabled === false && (
            <span {...stylex.props(styles.number)}>Disabled</span>
          )}
          {steps[index].comment && (
            <span
              title={steps[index].comment}
              {...stylex.props(styles.summary)}
            >
              {steps[index].comment}
            </span>
          )}
        </span>
      </ToolbarButton>
    </div>
  );
  const render = (nodes: AutomationTreeNode[]) =>
    nodes.map((n) =>
      n.type === "step" ? (
        <div key={n.index}>{row(n.index)}</div>
      ) : (
        <div
          key={n.index}
          {...stylex.props(
            styles.group,
            n.type === "branch" &&
              moved &&
              dragView?.index === n.index &&
              styles.landing,
          )}
        >
          {row(n.index, true)}
          {/* Unregister collapsed descendants so a hidden row cannot hold the toolbar's tab stop. */}
          {collapsed.has(steps[n.index]) ? null : n.type === "block" ? (
            <div>
              {n.sections.map((section, at) => {
                const target = targets.find(
                  (t) => t.id === `${n.index}:section:${at}`,
                )!;
                return (
                  <Fieldset
                    key={at}

                    aria-label={`${section.label} of ${stepAppearance[steps[n.index].type].label} ${n.index + 1}`}
                    xstyle={styles.branch}
                  >
                    <div
                      data-drop-zone={target.id}
                      {...stylex.props(
                        styles.branchHeader,
                        hover?.id === target.id && styles.drop,
                      )}
                    >
                      {section.marker === null ? (
                        <span>{section.label}</span>
                      ) : (
                        <ToolbarButton
                          data-flow-target={`step-${section.marker}`}
                          data-no-drag
                          size="small"
                          variant="quiet"
                          aria-pressed={selected === section.marker}
                          onClick={() => select(section.marker!)}
                        >
                          {section.label}
                        </ToolbarButton>
                      )}
                      <span {...stylex.props(styles.number)}>
                        {section.children.length}
                      </span>
                      <AddStepPicker
                        compact
                        steps={steps}
                        index={section.end}
                        label={`Add step to ${section.label}`}
                        change={change}
                      />
                    </div>
                    {render(section.children)}
                    {section.children.length === 0 && zone(target, true)}
                  </Fieldset>
                );
              })}
              {(steps[n.index].type === "switch" ||
                steps[n.index].type === "random") && (
                <Button
                  data-no-drag
                  size="small"
                  variant="quiet"
                  disabled={steps.length >= 64}
                  onClick={() => {
                    const next = [...steps];
                    const fallback = n.sections.find(
                      (section) =>
                        section.marker !== null &&
                        steps[section.marker].type === "default",
                    );
                    const at = fallback?.marker ?? n.end - 1;
                    next.splice(
                      at,
                      0,
                      steps[n.index].type === "switch"
                        ? { type: "case", value: "" }
                        : { type: "choice", weight: 1 },
                    );
                    change(next, at);
                  }}
                >
                  <Plus size={12} />
                  Add {steps[n.index].type === "switch" ? "case" : "choice"}
                </Button>
              )}
              {steps[n.index].type === "try" &&
                (["failure", "unknown"] as const)
                  .filter(
                    (outcome) =>
                      !n.sections.some((section) => {
                        const marker =
                          section.marker === null
                            ? null
                            : steps[section.marker];
                        return (
                          marker?.type === "catch" && marker.outcome === outcome
                        );
                      }),
                  )
                  .map((outcome) => (
                    <Button
                      key={outcome}
                      data-no-drag
                      size="small"
                      variant="quiet"
                      disabled={steps.length >= 64}
                      onClick={() => {
                        const next = [...steps];
                        next.splice(n.end - 1, 0, { type: "catch", outcome });
                        change(next, n.end - 1);
                      }}
                    >
                      <Plus size={12} />
                      Add{" "}
                      {outcome === "failure"
                        ? "failure"
                        : "unknown outcome"}{" "}
                      branch
                    </Button>
                  ))}
              {steps[n.index].type === "switch" &&
                !n.sections.some(
                  (section) =>
                    section.marker !== null &&
                    steps[section.marker].type === "default",
                ) && (
                  <Button
                    data-no-drag
                    size="small"
                    variant="quiet"
                    disabled={steps.length >= 64}
                    onClick={() => {
                      const next = [...steps];
                      next.splice(n.end - 1, 0, { type: "default" });
                      change(next, n.end - 1);
                    }}
                  >
                    <Plus size={12} />
                    Add default
                  </Button>
                )}
            </div>
          ) : (
            <div>
              {(["then", "else"] as const).map((branch) => {
                const target = targets.find(
                  (t) => t.id === `${n.index}:${branch}`,
                )!;
                const children = branch === "then" ? n.thenSteps : n.elseSteps;
                return (
                  <Fieldset
                    key={branch}

                    aria-label={`${branch === "then" ? "Then" : "Else"} of If ${n.index + 1}`}
                    xstyle={styles.branch}
                  >
                    <div
                      data-drop-zone={target.id}
                      {...stylex.props(
                        styles.branchHeader,
                        hover?.id === target.id && styles.drop,
                      )}
                    >
                      <span>{branch === "then" ? "Then" : "Else"}</span>
                      <span {...stylex.props(styles.number)}>
                        {children.length}
                      </span>
                      <AddStepPicker
                        compact
                        steps={steps}
                        index={
                          branch === "then"
                            ? (n.otherwise ?? n.end - 1)
                            : n.end - 1
                        }
                        addElse={branch === "else" && n.otherwise === null}
                        label={`Add step to ${branch} of If ${n.index + 1}`}
                        change={change}
                      />
                    </div>
                    {render(children)}
                    {children.length === 0 && zone(target, true)}
                  </Fieldset>
                );
              })}
            </div>
          )}
        </div>
      ),
    );
  const finish = (cancel = false) => {
    const d = drag.current;
    if (!cancel && d?.active && d.target && d.base === steps)
      commit(d.index, d.target);
    if (cancel && d?.active) setAnnouncement("Move cancelled.");
    drag.current = null;
    setHover(null);
    setFloating(null);
    setDragView(null);
  };
  useEffect(() => {
    if (drag.current && drag.current.base !== steps) {
      drag.current = null;
      setHover(null);
      setFloating(null);
      setDragView(null);
    }
  }, [steps]);
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Delegate drag and Escape handling from the step buttons within this composite surface.
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- This is the composite drag surface for the ordered step controls, not a form fieldset.
      role="group"
      ref={root}
      aria-label="Ordered steps"
      {...stylex.props(
        styles.list,
        scrollContainerRef !== undefined && styles.embedded,
        floating && styles.dragging,
      )}
      onPointerDown={(event) => {
        suppressClick.current = false;
        if (
          !tree ||
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          !(event.target instanceof Element) ||
          event.target.closest("[data-no-drag]")
        )
          return;
        const element = event.target.closest<HTMLElement>("[data-step-row]");
        if (element)
          drag.current = {
            index: Number(element.dataset.stepRow),
            x: event.clientX,
            y: event.clientY,
            active: false,
            base: steps,
            target: null,
            slots: [
              ...event.currentTarget.querySelectorAll<HTMLElement>(
                "[data-drop-zone], [data-step-row]",
              ),
            ].flatMap((el) => {
              const r = el.getBoundingClientRect();
              const transform = new DOMMatrixReadOnly(
                window.getComputedStyle(el).transform,
              );
              return r.height > 0
                ? [
                    {
                      index:
                        el.dataset.stepRow === undefined
                          ? undefined
                          : Number(el.dataset.stepRow),
                      zone: el.dataset.dropZone,
                      top:
                        r.top -
                        transform.m42 +
                        (scrollContainerRef?.current ?? event.currentTarget)
                          .scrollTop,
                      bottom:
                        r.bottom -
                        transform.m42 +
                        (scrollContainerRef?.current ?? event.currentTarget)
                          .scrollTop,
                      left: r.left - transform.m41,
                      right: r.right - transform.m41,
                    },
                  ]
                : [];
            }),
          };
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (
          !d ||
          (!d.active &&
            Math.hypot(event.clientX - d.x, event.clientY - d.y) < 5)
        )
          return;
        d.active = true;
        suppressClick.current = true;
        if (!event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.setPointerCapture(event.pointerId);
        setFloating({ x: event.clientX, y: event.clientY });
        setDragView({ index: d.index, base: d.base });
        const rect = (
          scrollContainerRef?.current ?? event.currentTarget
        ).getBoundingClientRect();
        if (event.clientY < rect.top + 28)
          (scrollContainerRef?.current ?? event.currentTarget).scrollBy(0, -12);
        if (event.clientY > rect.bottom - 28)
          (scrollContainerRef?.current ?? event.currentTarget).scrollBy(0, 12);
        const y =
          event.clientY +
          (scrollContainerRef?.current ?? event.currentTarget).scrollTop;
        // Like the layer panel, passing through an invalid slot must not reset
        // the visual order. Only a new valid destination changes the preview.
        d.target = stepDropAt(
          steps,
          d.index,
          d.slots,
          targets,
          event.clientX,
          y,
          d.target,
        );
        setHover((current) =>
          current?.id === d.target?.id ? current : d.target,
        );
      }}
      onPointerUp={() => finish()}
      onPointerCancel={() => finish(true)}
      onLostPointerCapture={(event) => {
        if (
          event.target === event.currentTarget &&
          !event.currentTarget.hasPointerCapture(event.pointerId)
        )
          finish(true);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") finish(true);
      }}
    >
      {tree ? (
        <>
          {render(displayed!)}
          {zone(targets[0])}
        </>
      ) : (
        <>
          <Text tone="warning">
            Repair the block / branch / End structure to group these steps.
          </Text>
          {steps.map((_, index) => (
            <div key={index}>{row(index)}</div>
          ))}
        </>
      )}
      {floating && dragView && (
        <div
          aria-hidden="true"
          {...stylex.props(
            styles.floating,
            styles.position(floating.x + 14, floating.y + 12),
          )}
        >
          <GripVertical size={12} />
          <AutomationBadge
            kind={{ entity: "step", type: steps[dragView.index].type }}
          />
          <span {...stylex.props(styles.summary)}>
            {summary(dragView.index)}
          </span>
        </div>
      )}
      <StatusRegion
        xstyle={
          hover || announcement ? styles.status : accessibility.visuallyHidden
        }
      >
        {hover ? `Move to ${hover.label}` : announcement}
      </StatusRegion>
    </div>
  );
}
const styles = stylex.create({
  embedded: { flex: "none", overflow: "visible" },
  error: {
    color: colors["--danger"],
    fontSize: 11,
    display: "flex",
    gap: space.xs,
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
  list: {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    overflowAnchor: "none",
    paddingBlock: space.xs,
    paddingInline: space.xs,
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
  },
  row: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    minWidth: 0,
    borderRadius: 3,
  },
  step: {
    flex: 1,
    minWidth: 0,
    justifyContent: "flex-start",
    textAlign: "left",
    height: "auto",
    userSelect: "none",
    paddingBlock: space.sm,
  },
  selected: { backgroundColor: colors["--hover"] },
  caption: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: space.xs,
    minWidth: 0,
  },
  summary: {
    maxWidth: "100%",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    color: colors["--muted"],
  },
  number: { color: colors["--muted"], fontSize: 11 },
  group: {
    position: "relative",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 4,
  },
  branch: {
    marginInlineStart: space.lg,
    paddingInlineStart: space.sm,
    paddingInlineEnd: space.xs,
    paddingBlockEnd: space.sm,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: `color-mix(in srgb, ${colors["--logic"]} 35%, transparent)`,
  },
  branchHeader: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    color: colors["--logic"],
    fontSize: 11,
    fontWeight: 600,
    minHeight: 28,
  },
  zone: {
    color: colors["--muted"],
    fontSize: 11,
    paddingBlock: space.sm,
    paddingInline: space.sm,
    borderRadius: 3,
  },
  empty: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors["--line"],
  },
  dragging: { userSelect: "none", cursor: "grabbing" },
  dragSource: { opacity: 0.35 },
  drop: { backgroundColor: colors["--hover"], color: colors["--accent"] },
  landing: {
    "::before": {
      content: '""',
      position: "absolute",
      top: -3,
      left: 0,
      right: 0,
      height: 2,
      backgroundColor: colors["--accent"],
      pointerEvents: "none",
      zIndex: 1,
    },
    "::after": {
      content: '""',
      position: "absolute",
      top: -5,
      left: -2,
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors["--accent"],
      pointerEvents: "none",
      zIndex: 1,
    },
  },
  floating: {
    position: "fixed",
    zIndex: 11000,
    pointerEvents: "none",
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    maxWidth: 280,
    paddingBlock: space.sm,
    paddingInline: space.md,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 4,
    backgroundColor: colors["--raised"],
    boxShadow: "0 4px 16px #0003",
    fontSize: 12,
  },
  position: (left: number, top: number) => ({ left, top }),
  status: {
    minHeight: 16,
    flexShrink: 0,
    position: "sticky",
    bottom: 0,
    color: colors["--muted"],
    backgroundColor: colors["--panel"],
    fontSize: 11,
  },
});
