import { useLayoutEffect, useRef } from "react";
import type {
  AccountConnection,
  AutomationDefinition,
} from "@stream3/contracts";
import {
  TwitchPresenceModeField,
  TwitchPresenceMinutesField,
  TwitchPresenceGuidance,
} from "./TwitchPresenceFields";

type Trigger = Extract<
  AutomationDefinition["triggers"][number],
  { type: "event" }
>;
export function TwitchPresenceTriggerEditor({
  trigger,
  accounts,
  change,
}: {
  trigger: Trigger;
  accounts: readonly AccountConnection[];
  change: (trigger: Trigger) => void;
}) {
  const filter = trigger.twitchPresence ?? {
    mode: "recent" as const,
    withinMinutes: 5,
  };
  const remembered = useRef<{ recent: number | string; live: number | string }>(
    { recent: 5, live: 5 },
  );
  useLayoutEffect(() => {
    if (filter.mode === "recent")
      remembered.current.recent = filter.withinMinutes;
    else remembered.current.live = filter.intervalMinutes;
  });
  return (
    <>
      <TwitchPresenceModeField
        mode={filter.mode}
        change={(mode) =>
          change({
            ...trigger,
            twitchPresence:
              mode === "recent"
                ? { mode, withinMinutes: remembered.current.recent }
                : { mode, intervalMinutes: remembered.current.live },
          })
        }
      />
      {filter.mode === "recent" ? (
        <TwitchPresenceMinutesField
          kind="activity"
          value={filter.withinMinutes}
          change={(withinMinutes) =>
            change({
              ...trigger,
              twitchPresence: { mode: "recent", withinMinutes },
            })
          }
        />
      ) : (
        <TwitchPresenceMinutesField
          kind="interval"
          value={filter.intervalMinutes}
          change={(intervalMinutes) =>
            change({
              ...trigger,
              twitchPresence: { mode: "live", intervalMinutes },
            })
          }
        />
      )}
      <TwitchPresenceGuidance
        mode={filter.mode}
        accounts={accounts}
        context="trigger"
      />
    </>
  );
}
