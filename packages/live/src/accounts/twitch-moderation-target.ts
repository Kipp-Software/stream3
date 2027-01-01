import { providerUserTarget } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
export type TwitchModerationTarget = {
  id: string;
  login: string;
  name: string;
};
const invalid = () =>
  new RequestError(
    "Twitch did not return one complete matching account for this target.",
  );
function targetRow(value: unknown, login: string | { id: string }) {
  if (
    !value ||
    typeof value !== "object" ||
    !("data" in value) ||
    !Array.isArray(value.data) ||
    value.data.length !== 1
  )
    throw invalid();
  const row: unknown = value.data[0];
  if (!row || typeof row !== "object") throw invalid();
  const id: unknown = Reflect.get(row, "id"),
    rawLogin: unknown = Reflect.get(row, "login");
  if (
    typeof id !== "string" ||
    !/^[1-9][0-9]{0,99}$/.test(id) ||
    typeof rawLogin !== "string" ||
    !/^[a-zA-Z0-9_]{1,25}$/.test(rawLogin) ||
    (typeof login === "string"
      ? rawLogin.toLowerCase() !== login
      : id !== login.id)
  )
    throw invalid();
  return { id, login: rawLogin.toLowerCase(), row };
}
export async function resolveTwitchChannelTarget(
  selector:
    | { userLogin: string; userId?: never }
    | { userId: string; userLogin?: never },
  request: (url: string) => Promise<unknown>,
  invalidTarget: Error,
) {
  const target = providerUserTarget("twitch", selector);
  if (!target) throw invalidTarget;
  const { type } = target;
  const query = new URLSearchParams(
    type === "login" ? { login: target.login } : { id: target.id },
  );
  const { id, login } = targetRow(
    await request(`https://api.twitch.tv/helix/users?${query}`),
    type === "login" ? target.login : target,
  );
  return { id, login };
}
export function decodeTwitchLoginTarget(value: unknown, login: string) {
  const target = targetRow(value, login);
  return { id: target.id, login: target.login };
}
export function decodeTwitchModerationTarget(
  value: unknown,
  login: string,
): TwitchModerationTarget {
  const target = targetRow(value, login),
    name: unknown = Reflect.get(target.row, "display_name");
  if (typeof name !== "string" || !name.length || name.length > 100)
    throw invalid();
  for (let i = 0; i < name.length; i++)
    if (name.charCodeAt(i) < 32 || name.charCodeAt(i) === 127) throw invalid();
  return { id: target.id, login: target.login, name };
}
