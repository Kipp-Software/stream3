/** Explicit local examples, never additional provider events. */
export function kickGiftExample(kind: "single" | "mass" = "single") {
  const recipients =
    kind === "single"
      ? [{ user_id: "456", user_name: "Alex" }]
      : [
          { user_id: "456", user_name: "Alex" },
          { user_id: "789", user_name: "Sam" },
        ];
  return {
    name: "Gifter",
    quantity: recipients.length,
    unit: "subscriptions",
    gift_kind: kind,
    anonymous: false,
    created_at: "2026-10-23T12:00:00Z",
    expires_at: "2026-11-23T12:00:00Z",
    recipients,
    ...(kind === "single"
      ? { recipient_user_id: "456", recipient_user_name: "Alex" }
      : {}),
  };
}
export const kickGiftFieldLabels: Record<string, string> = {
  gift_kind: "Gift kind",
  anonymous: "Anonymous gifter",
  created_at: "Created at",
  expires_at: "Expires at",
  recipients: "Recipients",
  recipient_user_id: "Recipient ID (single)",
  recipient_user_name: "Recipient name (single)",
};
