import { useEffect, useState } from "react";
import type { ChatMessage } from "@stream3/contracts";
import { startChatPreview } from "./chat-preview";

export function useChatPreview(enabled: boolean, replay: number) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [previousEnabled, setPreviousEnabled] = useState(enabled);
  if (previousEnabled !== enabled) {
    setPreviousEnabled(enabled);
    setMessages([]);
  }
  useEffect(() => {
    if (!enabled) return;
    return startChatPreview(setMessages);
  }, [enabled, replay]);
  return { messages: enabled ? messages : [], connected: enabled };
}
