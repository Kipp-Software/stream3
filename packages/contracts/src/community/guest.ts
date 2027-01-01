export const guestDeclarations = `
type ScriptJson = null | boolean | number | string | ScriptJson[] | { [key: string]: ScriptJson };
type FrozenJson = null | boolean | number | string | readonly FrozenJson[] | { readonly [key: string]: FrozenJson };
type ScriptOperationArgs<K extends keyof DeveloperOperationInputs> = {
  [P in K]: P extends DeveloperConnectionOperationId
    ? [id: P, input: DeveloperOperationInputs[P], connectionId: string]
    : {} extends DeveloperOperationInputs[P]
      ? [id: P, input?: DeveloperOperationInputs[P]]
      : [id: P, input: DeveloperOperationInputs[P]];
}[K];
type ScriptResult = { type: "continue"; output: Readonly<Record<string, FrozenJson>> } | { type: "stop"; output?: Readonly<Record<string, FrozenJson>> };
interface ScriptContext {
  /** Live's authenticated local application identity, never a provider or moderator identity. */
  readonly companion?: Readonly<{ installationId: string; actionId: string }>;
  /** Opaque source receipt, stable across retries. It grants no provider authority. */
  readonly deliveryId: string;
  readonly trigger: { readonly type: "manual" | "chat" | "timer" | "event"; readonly source: string; readonly event: string };
  readonly input: Readonly<Record<string, FrozenJson>>;
  readonly arguments: Readonly<Record<string, FrozenJson>>;
  readonly locals: Readonly<Record<string, FrozenJson>>;
  readonly results: Readonly<Record<string, FrozenJson>>;
  readonly variables: {
    get(scope: string, key: string): Promise<{ exists: boolean; value: ScriptJson }>;
    commit(changes: readonly {scope:string;key:string;value:FrozenJson;revision:string|null}[]): Promise<{applied:number;conflicts:number[]}>;
    set(scope: string, key: string, value: FrozenJson): Promise<{ ok: true }>;
    increment(scope: string, key: string, amount?: number): Promise<{ ok: true }>;
    delete(scope: string, key: string): Promise<{ ok: true }>;
  };
  readonly operations: {
    invoke<K extends keyof DeveloperOperationInputs>(...args: ScriptOperationArgs<K>): Promise<DeveloperOperationOutputs[K]>;
  };
  log(message: string): Promise<{ message: string }>;
}
`;
