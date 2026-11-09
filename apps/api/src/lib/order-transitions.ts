import type { FulfillmentType, OrderStatus } from "@prisma/client";

/** Admin-allowed status transitions (fail closed for unknown edges). */
const ADMIN_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: ["pending_payment", "cancelled"],
  pending_payment: ["placed", "payment_failed", "cancelled"],
  payment_failed: ["pending_payment", "cancelled"],
  placed: ["accepted", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function canAdminTransition(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (from === to) return false;
  return ADMIN_TRANSITIONS[from]?.includes(to) ?? false;
}

export function allowedAdminTransitions(from: OrderStatus): OrderStatus[] {
  return ADMIN_TRANSITIONS[from] ?? [];
}

/**
 * Kitchen partners run the whole flow (no riders): they deliver themselves,
 * or hand the order over when the customer picks it up ("delivered").
 */
const KITCHEN_TRANSITIONS: Record<FulfillmentType, Partial<Record<OrderStatus, OrderStatus[]>>> = {
  delivery: {
    placed: ["accepted"],
    accepted: ["preparing"],
    preparing: ["ready"],
    ready: ["out_for_delivery"],
    out_for_delivery: ["delivered"],
  },
  pickup: {
    placed: ["accepted"],
    accepted: ["preparing"],
    preparing: ["ready"],
    ready: ["delivered"],
  },
};

export function allowedKitchenTransitions(order: {
  status: OrderStatus;
  fulfillment: FulfillmentType;
}): OrderStatus[] {
  return KITCHEN_TRANSITIONS[order.fulfillment][order.status] ?? [];
}
