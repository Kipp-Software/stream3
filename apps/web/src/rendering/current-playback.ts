import type { PlayerDirective, PluginData } from "@stream3/contracts";
/** A heartbeat and the display projection travel independently. Never pair
 * an old playback position with the next or a disconnected source. */
export function currentPlayback(
  data: PluginData | undefined,
  alias: string | undefined,
  playback: PlayerDirective | undefined,
) {
  if (
    !playback ||
    !alias ||
    data?.status !== "ready" ||
    !data.data ||
    typeof data.data !== "object" ||
    Array.isArray(data.data)
  )
    return;
  const queue = data.data[alias];
  if (
    !queue ||
    typeof queue !== "object" ||
    Array.isArray(queue) ||
    queue.playbackId !== playback.queueId ||
    !Array.isArray(queue.items)
  )
    return;
  const item = queue.items[playback.index];
  if (
    !item ||
    typeof item !== "object" ||
    Array.isArray(item) ||
    item.id !== playback.itemId ||
    item.title !== playback.title
  )
    return;
  return playback;
}
