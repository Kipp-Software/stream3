import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  ObsProtocolFieldsSchema,
  type AutomationInput,
} from "@stream3/contracts";
import type { DatabaseConnection, Workflow } from "@stream3/workflows";
import { makeObservationIntake } from "../observation-intake.ts";
import { obsMarkers } from "../observation-markers.ts";
import type {
  ObsAutomationEvent,
  ObsConditionTransition,
} from "./controller.ts";

type Observation = {
  input: AutomationInput;
  observedAt: number;
  transition?: ObsConditionTransition;
};
export const makeObsAutomationIntake = Effect.fn(function* (options: {
  orm: DatabaseConnection["Service"];
  accept: (
    inputs: readonly AutomationInput[],
    observedAt: number,
    transition?: ObsConditionTransition,
  ) => Workflow<unknown>;
}) {
  const intake = yield* makeObservationIntake({
    name: "Production",
    orm: options.orm,
    markers: obsMarkers,
    countPending: false,
    weight: () => 1,
    admit: (item: Observation) =>
      options.accept([item.input], item.observedAt, item.transition),
    loss: (_, reason) => ({
      reason:
        reason === "overload" || reason === "expired" ? reason : "invalid",
    }),
  });
  return {
    snapshot: intake.snapshot,
    resume: intake.resume,
    offer: (event: ObsAutomationEvent): boolean => {
      if (!intake.open || intake.gap) return false;
      let observation: Observation;
      try {
        if (event.type === "invalid") throw new Error();
        if (!Number.isSafeInteger(event.observedAt) || event.observedAt < 0)
          throw new Error();
        if (
          event.type === "obs.protocol" ||
          event.fields.protocol_event !== undefined
        )
          Schema.decodeUnknownSync(ObsProtocolFieldsSchema)(event.fields);
        const input = Schema.decodeUnknownSync(AutomationInputSchema)({
          id: event.id,
          type: "event",
          source: "obs",
          event: event.type,
          userId: "",
          fields: event.fields,
        });
        observation = structuredClone({
          input,
          observedAt: event.observedAt,
          transition: event.transition,
        });
      } catch {
        intake.latch({ reason: "invalid" });
        return false;
      }
      return intake.offer(observation);
    },
  };
});
