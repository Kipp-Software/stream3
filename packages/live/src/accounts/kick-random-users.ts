import * as Schema from "effect/Schema";
import {
  KickRandomUsersResultSchema,
  AutomationRuntimeFieldsSchema,
  kickRandomUsersResult,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
export class KickRandomUsersError extends RequestError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(message);
  }
}
export function kickRandomUsersFailure(error: unknown): never {
  if (error instanceof KickRandomUsersError) throw error;
  throw new KickRandomUsersError(
    "failure",
    error instanceof RequestError
      ? error.message
      : "Kick user selection did not complete. Check the connection and user history in Connections.",
  );
}
export function decodeKickRandomUsersResult(
  users: Parameters<typeof kickRandomUsersResult>[0],
  poolSize: number,
) {
  return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
    Schema.decodeUnknownSync(KickRandomUsersResultSchema)(
      kickRandomUsersResult(users, poolSize),
    ),
  );
}
