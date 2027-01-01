import {
  localMidiLearning,
  type ApiOutput,
  type MidiConfiguration,
  type MidiLearningWindow,
} from "@stream3/contracts";

type WireSnapshot = ApiOutput<"/api/controls/midi">;
export type MidiSnapshot = Omit<WireSnapshot, "learning"> & {
  learning: MidiLearningWindow | null;
};

/** One owner orders polling and post-save reads, including the save acknowledgement. */
export function createMidiSnapshots(
  request: (signal?: AbortSignal) => Promise<WireSnapshot>,
  publish: (snapshot: MidiSnapshot) => void,
  now: () => number = () => performance.now(),
) {
  let issued = 0;
  let committed = 0;
  let snapshot: MidiSnapshot | null = null;
  const commit = (next: MidiSnapshot) => {
    if (JSON.stringify(snapshot) === JSON.stringify(next)) return;
    snapshot = next;
    publish(next);
  };
  return {
    async refresh(signal?: AbortSignal) {
      const sequence = ++issued;
      const requestedAt = now();
      const result = await request(signal);
      if (
        signal?.aborted ||
        sequence <= committed ||
        result.revision < (snapshot?.revision ?? 0)
      )
        return;
      committed = sequence;
      commit({
        ...result,
        learning: localMidiLearning(result.learning, requestedAt),
      });
    },
    saved(configuration: MidiConfiguration, revision: number) {
      // Fence every pre-acknowledgement read, even if the follow-up read fails.
      committed = ++issued;
      if (snapshot && revision >= snapshot.revision)
        commit({ ...snapshot, ...configuration, revision });
    },
  };
}
