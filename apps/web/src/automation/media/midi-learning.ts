import {
  localMidiLearning,
  type ApiInput,
  type MidiLearningLease,
  type MidiLearningWindow,
} from "@stream3/contracts";

type Intent = { action: string };
export type MidiLearningState =
  | { status: "idle" }
  | ({ status: "starting" } & Intent)
  | ({ status: "learning" } & Intent & MidiLearningWindow);

/** One in-flight command and one latest intent. A host reservation must precede
 * activation, so cleanup also fences activations whose acknowledgements are lost. */
export function createMidiLearning(
  commands: {
    reserve: () => Promise<MidiLearningLease>;
    change: (input: ApiInput<"/api/controls/midi/learn">) => Promise<unknown>;
  },
  publish: (state: MidiLearningState) => void,
  fail: (cause: unknown) => void,
  now: () => number = () => performance.now(),
) {
  let desired: Intent | null = null;
  let reservedSessionId: string | null = null;
  let running = false;
  const drain = async () => {
    if (running) return;
    running = true;
    try {
      while (true) {
        if (reservedSessionId) {
          try {
            await commands.change({
              active: false,
              sessionId: reservedSessionId,
            });
          } catch (cause) {
            fail(cause); // Expiry bounds suppression if the connection is lost.
          }
          reservedSessionId = null;
        }
        const next = desired;
        if (!next) return;
        try {
          const requestedAt = now();
          const lease = await commands.reserve();
          reservedSessionId = lease.sessionId;
          if (desired !== next) continue;
          await commands.change({ active: true, sessionId: lease.sessionId });
          if (desired !== next) continue;
          publish({
            status: "learning",
            ...next,
            ...localMidiLearning(lease, requestedAt),
          });
          return;
        } catch (cause) {
          if (desired === next) {
            desired = null;
            publish({ status: "idle" });
            fail(cause);
          }
        }
      }
    } finally {
      running = false;
    }
  };
  return {
    start(action: string) {
      desired = { action };
      publish({ status: "starting", ...desired });
      void drain();
    },
    stop() {
      desired = null;
      publish({ status: "idle" });
      void drain();
    },
  };
}
