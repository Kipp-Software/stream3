import { liveTransportLimits as limits } from "@stream3/contracts";

/** Count serialized replies until the socket write completes, including a single
 * large snapshot. Socket backlog and message size are independent limits. */
export function liveReplyBudget() {
  let total = 0;
  return {
    peer() {
      let retained = 0;
      return {
        reserve(bytes: number) {
          if (
            bytes > limits.responseBytes ||
            retained + bytes > limits.responseBytes ||
            total + bytes > limits.retainedBytes
          )
            return null;
          retained += bytes;
          total += bytes;
          let released = false;
          return () => {
            if (released) return;
            released = true;
            retained -= bytes;
            total -= bytes;
          };
        },
      };
    },
  };
}
