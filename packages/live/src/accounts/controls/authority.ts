import { RequestError } from "@stream3/workflows/errors";
import { type AccountConnection } from "@stream3/contracts";
import { type ReadFreshness } from "@stream3/providers/shared-reads";
import type { AccountRequest } from "../provider-live.ts";
import { type TwitchModerationDispatch } from "../twitch-shield.ts";
import { type YoutubeMetadataDispatch } from "../youtube-metadata.ts";
import type { LiveAccounts } from "../live.ts";
import { type AccountSession } from "@stream3/providers/accounts";
import { type AccountCredentialKey } from "../vault.ts";
export type AccountRequestObserver = {
  /** Final owner review check after refresh, before the first transport dispatch. */
  authorize?: () => Promise<void>;
  dispatch: () => void;
  response: (status: number) => void;
  matches?: (url: string, init: RequestInit) => boolean;
  retryUnauthorized?: boolean;
  body?: (value: unknown) => void;
};

type RequestGuard = {
  signal?: AbortSignal;
  expectedReadStatus?: 200;
  requiredScopes?:
    | readonly [string, ...string[]]
    | { all: readonly [string, ...string[]] };
  capturedCurrent?: () => boolean;
};

export type AccountAccessOptions = RequestGuard & {
  observer?: AccountRequestObserver;
  metadataOutcome?: (state: YoutubeMetadataDispatch) => void;
  retainRefresh?: boolean;
  confirmReplyResponse?: boolean;
  freshness?: ReadFreshness;
  accountOnly?: boolean;
};

export type AccountAccess = <T>(
  provider: AccountCredentialKey,
  operation: (
    account: AccountConnection,
    request: Parameters<LiveAccounts["execute"]>[2],
    check: () => void,
  ) => Promise<T>,
  options?: AccountAccessOptions,
) => Promise<T>;

export type AccountOperationOptions<T> = RequestGuard & {
  provider: AccountCredentialKey;
  execute: (
    account: AccountConnection,
    request: AccountRequest,
    check: () => void,
    dispatch: () => TwitchModerationDispatch,
    resetDispatch: () => void,
    context: { signal: AbortSignal; observer: AccountRequestObserver },
  ) => Promise<T>;
  failure: (state: TwitchModerationDispatch, error: unknown) => T;
} & (
    | { effect: "read" }
    | {
        effect: "write";
        matches: (url: string, init: RequestInit) => boolean;
        project?: (state: TwitchModerationDispatch, result: T) => T;
        body?: (state: TwitchModerationDispatch, value: unknown) => void;
        observeDispatch?: (state: TwitchModerationDispatch) => void;
      }
  );
export type AccountOperation = <T>(
  options: AccountOperationOptions<T>,
) => Promise<T>;
export type AccountView = {
  readonly lifecycle: "open" | "disconnecting" | "closed";
  readonly generation: number;
  readonly connection: Readonly<AccountConnection>;
  readonly authorization: {
    readonly session?: Readonly<
      Pick<AccountSession, "accountId" | "clientId" | "scopes">
    >;
  };
  readonly chatId?: string;
  readonly videoId?: string;
};

/** Admission has not dispatched provider work. Reuse its classifier and keep the local diagnostic. */
export function rejectBeforeDispatch<T>(
  classify: (state: TwitchModerationDispatch, error: unknown) => T,
  message: string,
): T {
  try {
    return classify({ phase: "idle" }, new RequestError(message));
  } catch (error) {
    if (error instanceof RequestError) error.message = message;
    throw error;
  }
}
