import { ApiError } from "@stream3/client";

type WriteOutcome<T> =
  | { type: "committed"; receipt: T; stale: boolean }
  | { type: "rejected"; reason: string }
  | { type: "uncertain"; stale: boolean };

// Reading the projection is independently retryable. A missing write response
// never authorizes a second request. A receipt is applied before the read.
export async function writeDocument<T>(
  request: () => Promise<T>,
  acknowledge: (receipt: T) => void,
  refresh: () => Promise<unknown>,
): Promise<WriteOutcome<T>> {
  const read = async () => {
    try {
      await refresh();
      return true;
    } catch {
      return false;
    }
  };
  let receipt: T;
  try {
    receipt = await request();
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status < 500 &&
      error.code !== "incompatible"
    )
      return { type: "rejected", reason: error.message };
    return { type: "uncertain", stale: !(await read()) };
  }
  acknowledge(receipt);
  return { type: "committed", receipt, stale: !(await read()) };
}
