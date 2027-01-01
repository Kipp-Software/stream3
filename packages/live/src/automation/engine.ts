/** Shared Studio and Live domain surface. Execution dependencies are supplied
 * by the host. Importing the engine never acquires process or database owners. */
export { automationPlan, automationPlanEntries } from "./plan.ts";
export { matchAutomationInput } from "./input.ts";
export { debugAutomation } from "./debug.ts";
export type { ScriptExecutor } from "./script-protocol.ts";
