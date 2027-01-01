export const gatewayTransportLimits = {
  httpRequests: 128,
  sockets: 1024,
  peers: 512,
  frames: 512,
  frameBytes: 16 * 1024 * 1024,
  peerFrames: 128,
  peerBytes: 4 * 1024 * 1024,
};

/** One owner counts retained frames, including the currently executing frame.
 * Each peer drains serially. Overflow disconnects the peer; durable senders
 * retain unacknowledged work and remote commands retain unknown-outcome semantics. */
export function gatewayTransportBudget() {
  let requests = 0,
    frames = 0,
    bytes = 0;
  return {
    request() {
      if (requests >= gatewayTransportLimits.httpRequests) return null;
      requests++;
      let released = false;
      return () => {
        if (!released) {
          released = true;
          requests--;
        }
      };
    },
    peer(handle: (data: Uint8Array) => Promise<void>, failed: () => void) {
      const queue: Uint8Array[] = [];
      let count = 0,
        size = 0,
        running = false,
        closed = false;
      const release = (data: Uint8Array) => {
        count--;
        size -= data.byteLength;
        frames--;
        bytes -= data.byteLength;
      };
      const close = () => {
        closed = true;
        for (const data of queue) release(data);
        queue.length = 0;
      };
      const drain = async () => {
        running = true;
        try {
          while (queue.length && !closed) {
            const data = queue.shift()!;
            try {
              await handle(data);
            } finally {
              release(data);
            }
          }
        } catch {
          close();
          failed();
        } finally {
          running = false;
        }
      };
      return {
        close,
        push(data: Uint8Array) {
          if (closed) return false;
          if (
            count >= gatewayTransportLimits.peerFrames ||
            frames >= gatewayTransportLimits.frames ||
            size + data.byteLength > gatewayTransportLimits.peerBytes ||
            bytes + data.byteLength > gatewayTransportLimits.frameBytes
          ) {
            close();
            return false;
          }
          count++;
          frames++;
          size += data.byteLength;
          bytes += data.byteLength;
          queue.push(data);
          if (!running) void drain();
          return true;
        },
      };
    },
  };
}
