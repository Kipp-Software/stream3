import type { FlowProblem } from "./flow-model";

// Accessible names are shared by field focus and keyboard error navigation. The
// few aliases translate contract names to the existing editors' visible labels.
const fieldLabels: Readonly<Record<string, readonly string[]>> = {
  commands: ["commands and aliases", "message patterns"],
  seconds: ["every"],
  maxSeconds: ["maximum interval"],
  cooldownSeconds: ["global cooldown"],
  userCooldownSeconds: ["per-viewer cooldown"],
  key: ["value name", "calculated value name", "key", "result name"],
  text: ["message", "text"],
  milliseconds: ["audio sync offset", "wait"],
  balance: ["audio balance"],
  name: ["name", "input", "source", "scene"],
  field: ["condition field", "switch field", "field"],
  requestType: ["request name", "engine request"],
  data: ["request json"],
  select: ["response selections"],
  secrets: ["secret bindings"],
};
export function findProblemControl(
  scope: HTMLElement,
  problem: FlowProblem,
): HTMLElement | undefined {
  const leaf = [...problem.path]
    .reverse()
    .find((part) => typeof part === "string");
  const field = String(leaf ?? "");
  const requestField =
    problem.path[0] === "steps" && problem.path[2] === "request"
      ? String(problem.path[3] ?? "")
      : "";
  const labels = [
    ...(fieldLabels[requestField] ?? []),
    ...(fieldLabels[field] ?? [field.replace(/([A-Z])/g, " $1").toLowerCase()]),
  ];
  const controls = [
    ...scope.querySelectorAll<HTMLElement>(
      'input,textarea,[role="combobox"],[contenteditable="true"],button[aria-haspopup]',
    ),
  ].filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      !element.closest("[data-flow-editor][hidden]"),
  );
  const name = (element: HTMLElement) => {
    const labelledBy = (element.getAttribute("aria-labelledby") ?? "")
      .split(" ")
      .map((id) => scope.ownerDocument.getElementById(id)?.textContent ?? "")
      .join(" ");
    const linked =
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement
        ? [...(element.labels ?? [])]
            .map((label) => label.textContent)
            .join(" ")
        : "";
    return (element.getAttribute("aria-label") || labelledBy.trim() || linked)
      .trim()
      .toLowerCase();
  };
  return (
    labels
      .map((label) => controls.find((element) => name(element) === label))
      .find(Boolean) ??
    controls.find((element) =>
      labels.some((label) => label && name(element).includes(label)),
    )
  );
}
export function focusProblemControl(
  scope: HTMLElement,
  problem: FlowProblem,
): void {
  const control = findProblemControl(scope, problem);
  if (!control) {
    scope.querySelector<HTMLElement>("[data-inspector-heading]")?.focus();
    return;
  }
  // Reveal collapsed editor sections before focusing their field.
  for (
    let parent = control.parentElement;
    parent && parent !== scope;
    parent = parent.parentElement
  ) {
    if (!parent.id) continue;
    const disclosure = [
      ...scope.querySelectorAll<HTMLButtonElement>(
        'button[aria-expanded="false"]',
      ),
    ].find((button) => button.getAttribute("aria-controls") === parent.id);
    disclosure?.click();
  }
  requestAnimationFrame(() => {
    control.scrollIntoView({ block: "nearest" });
    control.focus();
  });
}
