/** A selector owns one cached projection; unrelated publications do not notify it. */
export function createStoreSelector<S, T>(
  store: {
    getSnapshot: () => S;
    subscribe: (listener: () => void) => () => void;
  },
  select: (snapshot: S) => T,
  equal: (a: T, b: T) => boolean = Object.is,
) {
  let snapshot = store.getSnapshot();
  let selected = select(snapshot);
  const getSnapshot = () => {
    const next = store.getSnapshot();
    if (next !== snapshot) {
      snapshot = next;
      const value = select(next);
      if (!equal(selected, value)) selected = value;
    }
    return selected;
  };
  return {
    getSnapshot,
    subscribe: (listener: () => void) => {
      let previous = getSnapshot();
      return store.subscribe(() => {
        const next = getSnapshot();
        if (next !== previous) {
          previous = next;
          listener();
        }
      });
    },
  };
}
