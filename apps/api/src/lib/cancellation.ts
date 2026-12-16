import type { MealSlot, OrderStatus } from "@prisma/client";
import type { OpsPolicy } from "./ops-policy.js";
import { UNPAID_ORDER_STATUSES } from "./payments.js";

/**
 * When a customer can cancel an order themselves, as in the cancellation policy:
 * - before the kitchen accepts it, any time;
 * - after it is accepted, until `cancellationCutoffMinutes` before the meal slot's order cut-off;
 * - never once the kitchen has started preparing it.
 * Paid orders are refunded in full.
 */

/** India has one time zone and no daylight saving. */
const INDIA_OFFSET_MS = 330 * 60 * 1000;

/** Today's calendar date in India, as the UTC midnight that `@db.Date` columns use. */
export function indiaToday(now = new Date()): Date {
  const india = new Date(now.getTime() + INDIA_OFFSET_MS);
  return new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate()));
}

type SlotCutoff = Pick<MealSlot, "cutoffHour" | "cutoffMinute" | "cutoffPrevDay">;

/** The last moment an accepted order can still be cancelled. */
export function cancellationDeadline(
  deliveryDate: Date | null,
  slot: SlotCutoff | null,
  cutoffMinutes: number,
): Date | null {
  if (!deliveryDate || !slot) return null;
  const cutoffInIndia = Date.UTC(
    deliveryDate.getUTCFullYear(),
    deliveryDate.getUTCMonth(),
    deliveryDate.getUTCDate() - (slot.cutoffPrevDay ? 1 : 0),
    slot.cutoffHour,
    slot.cutoffMinute,
  );
  return new Date(cutoffInIndia - INDIA_OFFSET_MS - cutoffMinutes * 60 * 1000);
}

export type Cancellation = {
  /** The customer can cancel it now. */
  allowed: boolean;
  /** Until when an accepted order can be cancelled, if that is still ahead. */
  until: string | null;
  /** What a cancellation now refunds. */
  refundPaise: number;
  /** Why it can't be cancelled. */
  reason: string | null;
};

const CLOSED_REASONS: Partial<Record<OrderStatus, string>> = {
  preparing: "The kitchen has started preparing your order, so it can't be cancelled now.",
  ready: "Your order is ready, so it can't be cancelled now.",
  out_for_delivery: "Your order is on the way, so it can't be cancelled now.",
  delivered: "This order has been delivered.",
  cancelled: "This order is cancelled.",
  draft: "This order was never placed.",
};

export function cancellationFor(
  order: { status: OrderStatus; deliveryDate: Date | null; mealSlot: SlotCutoff | null },
  paidPaise: number,
  policy: Pick<OpsPolicy, "cancellationCutoffMinutes">,
  now = new Date(),
): Cancellation {
  const deadline = cancellationDeadline(order.deliveryDate, order.mealSlot, policy.cancellationCutoffMinutes);
  const until = deadline && deadline > now ? deadline.toISOString() : null;
  const no = (reason: string): Cancellation => ({ allowed: false, until: null, refundPaise: 0, reason });

  if (UNPAID_ORDER_STATUSES.includes(order.status)) {
    return { allowed: true, until: null, refundPaise: 0, reason: null };
  }
  if (order.status === "placed") return { allowed: true, until, refundPaise: paidPaise, reason: null };
  if (order.status === "accepted") {
    return until
      ? { allowed: true, until, refundPaise: paidPaise, reason: null }
      : no("The kitchen has accepted your order and the cancellation window has closed.");
  }
  return no(CLOSED_REASONS[order.status] ?? "This order can't be cancelled.");
}
