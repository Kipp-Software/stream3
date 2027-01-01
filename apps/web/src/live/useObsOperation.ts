import { useEffect, useRef, useState } from "react";
import {
  createObsOperationScope,
  type ObsOperationState,
} from "./obs-operation";

export function useObsOperation(
  client: object,
  setError: (error: string) => void,
) {
  const owner = useRef<ReturnType<typeof createObsOperationScope> | null>(null);
  const [state, setState] = useState<ObsOperationState>({
    operation: "idle",
    refreshing: true,
  });
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], setError)
  ) {
    setPreviousInputs([client, setError]);
    setState({ operation: "idle", refreshing: true });
  }
  useEffect(() => {
    const scope = createObsOperationScope(setState, (error) =>
      setError(error instanceof Error ? error.message : String(error)),
    );
    owner.current = scope;

    return () => {
      scope.close();
      owner.current = null;
    };
  }, [client, setError]);
  return {
    ...state,
    read: (
      ...args: Parameters<ReturnType<typeof createObsOperationScope>["read"]>
    ) => owner.current?.read(...args) ?? Promise.resolve(),
    run: (
      ...args: Parameters<ReturnType<typeof createObsOperationScope>["run"]>
    ) => owner.current?.run(...args).catch(() => {}) ?? Promise.resolve(),
  };
}
