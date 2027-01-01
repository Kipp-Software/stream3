import type { MidiBinding } from "@stream3/contracts";
type Sample = {
  port: string;
  data: Uint8Array;
  index: number;
  revision: number;
  invoke: boolean;
};
type Source = { binding: MidiBinding; index: number; revision: number };
const address = (port: string, channel: number, control: number) =>
  JSON.stringify([port, channel, control]);
/** One outstanding sample per explicitly designated control. An in-flight
 * invocation keeps its identity. The final unsent value replaces older values. */
export function midiFaders() {
  const controls = new Map<string, Source>();
  const pending = new Map<string, Sample>();
  const busy = new Set<string>();
  let lifetime = 0;
  return {
    clear() {
      lifetime++;
      pending.clear();
    },
    configure(bindings: readonly MidiBinding[], revision: number) {
      lifetime++;
      controls.clear();
      pending.clear();
      bindings.forEach((binding, index) => {
        if (
          binding.enabled === false ||
          binding.mode !== "fader" ||
          binding.kind !== "control" ||
          binding.anyChannel ||
          binding.anyNumber
        )
          return;
        controls.set(address(binding.port, binding.channel, binding.number), {
          binding,
          index,
          revision,
        });
      });
    },
    offer(port: string, data: Uint8Array, invoke: boolean) {
      if (
        data.length !== 3 ||
        (data[0] & 240) !== 176 ||
        data[1] > 127 ||
        data[2] > 127
      )
        return false;
      const key = address(port, (data[0] & 15) + 1, data[1]);
      const source = controls.get(key);
      if (!source) return false;
      const { binding, index, revision } = source;
      pending.set(key, {
        port,
        data: data.slice(),
        index,
        revision,
        invoke:
          invoke &&
          data[2] >= (binding.minimum ?? 0) &&
          data[2] <= (binding.maximum ?? 127),
      });
      return true;
    },
    flush(
      emit: (port: string, data: Uint8Array) => boolean,
      invoke: (sample: Sample) => Promise<unknown>,
      fail: (error: unknown) => void,
    ) {
      let budget = 8;
      for (const [key, sample] of pending) {
        if (!budget || busy.size >= 16) break;
        if (busy.has(key)) continue;
        if (!emit(sample.port, sample.data)) break;
        pending.delete(key);
        budget--;
        if (!sample.invoke) continue;
        const epoch = lifetime;
        busy.add(key);
        void invoke(sample)
          .catch((reason) => {
            if (epoch === lifetime) fail(reason);
          })
          .finally(() => busy.delete(key));
      }
    },
  };
}
