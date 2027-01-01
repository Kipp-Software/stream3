import type { AutomationDefinition } from "@stream3/contracts";
type ChatTrigger = Extract<
  AutomationDefinition["triggers"][number],
  { type: "chat" }
>;
/** The same normalized authority governs chat admission and command discovery. */
export function chatPermissionFailure(
  trigger: Pick<ChatTrigger, "permission" | "allowUsers" | "denyUsers">,
  userId: string,
  role: unknown,
): "permission" | "viewer" | undefined {
  if (!(
    trigger.permission === "everyone" ||
    role === "broadcaster" ||
    (trigger.permission === "moderator" && role === "moderator") ||
    (trigger.permission === "subscriber" &&
      (role === "moderator" || role === "subscriber"))
  ))
    return "permission";
  if (
    trigger.denyUsers?.includes(userId) ||
    (trigger.allowUsers?.length && !trigger.allowUsers.includes(userId))
  )
    return "viewer";
}
