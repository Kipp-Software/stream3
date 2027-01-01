import type { CustomEventDefinition } from "@stream3/contracts";

/** Editable source setup examples; these never subscribe, ingest, or publish. */
export const customEventRecipes: readonly {
  description: string;
  definition: CustomEventDefinition;
}[] = [
  {
    description: "A received donation with an amount and currency",
    definition: {
      type: "donation.received",
      label: "Donation received",
      sample:
        '{ "supporter": string, "amount": number, "currency": string, "message": string }',
      mapping: {
        name: "supporter",
        amount: "amount",
        currency: "currency",
        message: "message",
      },
    },
  },
  {
    description: "A paid order, separate from order creation",
    definition: {
      type: "merch.paid",
      label: "Merchandise paid",
      sample:
        '{ "buyer": string, "amount": number, "currency": string, "quantity": number, "product": { "name": string } }',
      mapping: {
        name: "buyer",
        amount: "amount",
        currency: "currency",
        quantity: "quantity",
        detail: "product.name",
      },
    },
  },
  {
    description: "A new membership with a named plan",
    definition: {
      type: "membership.started",
      label: "Membership started",
      sample: '{ "member": string, "plan": string, "message": string }',
      mapping: { name: "member", level: "plan", message: "message" },
    },
  },
  {
    description: "A message from a connected chat bridge",
    definition: {
      type: "chat.message",
      intake: "chat",
      label: "External chat message",
      chatDisplay: "message",
      sample: '{ "author": string, "text": string }',
      mapping: { name: "author", message: "text" },
    },
  },
  {
    description: "A gift or other notice from a connected bridge",
    definition: {
      type: "chat.notice",
      label: "External event notice",
      chatDisplay: "notice",
      sample: '{ "author": string, "detail": string }',
      mapping: { name: "author", detail: "detail" },
    },
  },
];

export function addCustomEventRecipe(
  definitions: readonly CustomEventDefinition[],
  recipe: CustomEventDefinition,
): CustomEventDefinition[] {
  if (definitions.length >= 32)
    throw new Error("Use at most 32 event types per source");
  if (definitions.some((definition) => definition.type === recipe.type))
    throw new Error("This event type is already defined");
  return [...definitions, structuredClone(recipe)];
}
