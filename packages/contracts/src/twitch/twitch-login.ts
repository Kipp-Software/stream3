/** A complete Twitch login, not a display name, URL or @-mention. */
export function normalizeTwitchUserLogin(value: string): string | undefined {
  const login = value.trim().toLowerCase();
  return /^[a-z0-9_]{1,25}$/.test(login) ? login : undefined;
}
