import type { ConnectionState } from "@stream3/client";

export const selectHostState = ({ data, status, error }: ConnectionState) => ({
  data,
  status,
  error,
});
export const selectStudioShell = (state: ConnectionState) => {
  const selected = selectHostState(state);
  if (!selected.data) return selected;
  const { metrics: _metrics, ...data } = selected.data;
  return { ...selected, data };
};
export const selectHostMetrics = (state: ConnectionState) =>
  state.data?.metrics;
export function equalHostState(
  a: ReturnType<typeof selectHostState>,
  b: ReturnType<typeof selectHostState>,
) {
  if (a.status !== b.status || a.error !== b.error) return false;
  if (a.data === b.data) return true;
  if (!a.data || !b.data) return false;
  const keys = Object.keys(a.data) as (keyof typeof a.data)[];
  return (
    keys.length === Object.keys(b.data).length &&
    keys.every((key) => a.data![key] === b.data![key])
  );
}
