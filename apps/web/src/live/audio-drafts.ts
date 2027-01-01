import type { AudioValues } from "@stream3/contracts";

export type AudioDraft = {
  before: AudioValues;
  value: AudioValues;
  status: "pending" | "failed";
};
export const audioPatch = (
  before: AudioValues,
  value: AudioValues,
): Partial<AudioValues> =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([key, next]) =>
        JSON.stringify(before[key as keyof AudioValues]) !==
        JSON.stringify(next),
    ),
  );

/** Acknowledgements advance the baseline without erasing newer channel edits. */
export function settleAudioDraft(
  current: AudioDraft,
  sent: AudioDraft,
): AudioDraft | null {
  const before = { ...current.before, ...audioPatch(sent.before, sent.value) };
  return Object.keys(audioPatch(before, current.value)).length
    ? { ...current, before }
    : null;
}
