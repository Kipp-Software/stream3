import * as Schema from "effect/Schema";
import {
  automationOperationCatalog,
  developerOperationInputError,
  calculationOperandKeys,
  type AutomationRuntimeFields,
  developerOperationUsesConnection,
  validDeveloperUserTarget,
  developerWholeStepType,
  AutomationStepSchema,
  type OperationSubmission,
  type AutomationStep,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
/** A catalog operation is a single concrete step, never an authored plan or nested script. */
export function developerOperationStep(
  input: OperationSubmission,
): AutomationStep {
  const [family, ...parts] = input.operation.split(".");
  const type = parts.join(".");
  const message = developerOperationInputError(input.operation, input.input);
  if (message) throw new RequestError(message, 400);
  try {
    if (
      developerOperationUsesConnection(input.operation)
        ? !input.connectionId || input.connectionId === "all"
        : input.connectionId !== undefined
    )
      throw new Error("Invalid connection authority");
    if (!validDeveloperUserTarget(input.operation, input.input))
      throw new Error("Choose one user identity");
    // A developer grant always names one production target. In the internal
    // automation schema only external targets carry a connection UUID.
    const bindTarget =
      developerOperationUsesConnection(input.operation) &&
      !(
        input.connectionId === "native" &&
        (family === "obs" || family === "obs-read")
      );
    const stepType = developerWholeStepType(input.operation);
    const operation = Schema.decodeUnknownSync(
      automationOperationCatalog[input.operation].input,
      { onExcessProperty: "error" },
    )({
      ...input.input,
      ...(stepType && bindTarget ? { connectionId: input.connectionId } : {}),
      type: stepType ?? type,
    });
    const literalOperands: {
      -readonly [
        K in keyof AutomationRuntimeFields
      ]: AutomationRuntimeFields[K];
    } = {};
    const authored =
      family === "calculate"
        ? Object.fromEntries(
            Object.entries(operation as AutomationRuntimeFields).map(
              ([key, value]) => {
                if (
                  !(calculationOperandKeys as readonly string[]).includes(key)
                )
                  return [key, value];
                const token = `operand:${key}`;
                literalOperands[token] = value;
                return [key, token];
              },
            ),
          )
        : operation;
    return Schema.decodeUnknownSync(AutomationStepSchema, {
      onExcessProperty: "error",
    })({
      ...(stepType
        ? (authored as object)
        : { type: family, operation: authored }),
      ...(family === "calculate"
        ? { key: "result", literalOperands }
        : { output: "result" }),
      ...(bindTarget ? { connectionId: input.connectionId } : {}),
    });
  } catch {
    throw new RequestError(
      "Invalid operation input for " +
        input.operation +
        ". Check the target and connection.",
      400,
    );
  }
}
