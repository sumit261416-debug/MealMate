/**
 * Offers kitchens run, paid for by the kitchen (its payout drops by the discount):
 *
 * - Dish offer: a lower price on one dish (`MenuItem.offerPricePaise`), shown with the usual price struck out.
 * - Kitchen offer: a percentage off the food in the whole order, optionally capped, above a minimum order,
 *   until an end date (`KitchenPartner.offer*`).
 *
 * Dish offers apply first; the kitchen offer is taken off the food subtotal that results. Delivery and
 * platform fees never get a discount. The API always prices orders itself with these functions.
 */

export const OFFER_LIMITS = {
  minPercent: 5,
  maxPercent: 60,
  /** ₹10 to ₹1,000 */
  minCapPaise: 1_000,
  maxCapPaise: 100_000,
  /** up to ₹2,000 */
  maxMinOrderPaise: 200_000,
  /** How far ahead an offer may end. */
  maxDays: 90,
} as const;

export type DishPrice = { pricePaise: number; offerPricePaise: number | null };

/** The dish's offer price, or null when it has none (or a stale one that isn't lower than the price). */
export function validOfferPrice(item: DishPrice): number | null {
  const offer = item.offerPricePaise;
  return offer !== null && offer > 0 && offer < item.pricePaise ? offer : null;
}

/** What one portion of the dish costs now. */
export function dishPrice(item: DishPrice): number {
  return validOfferPrice(item) ?? item.pricePaise;
}

export type KitchenOfferFields = {
  offerPercent: number | null;
  offerMaxPaise: number | null;
  offerMinOrderPaise: number;
  offerEndsAt: Date | null;
};

export type KitchenOffer = {
  percent: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  endsAt: string | null;
  /** e.g. "20% off up to ₹50 on orders above ₹199" */
  label: string;
  /** e.g. "20% OFF" */
  badge: string;
};

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function offerLabel(offer: { percent: number; maxDiscountPaise: number | null; minOrderPaise: number }): string {
  return [
    `${offer.percent}% off`,
    offer.maxDiscountPaise ? `up to ${rupees(offer.maxDiscountPaise)}` : null,
    offer.minOrderPaise > 0 ? `on orders above ${rupees(offer.minOrderPaise)}` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The kitchen's offer if it is running now, else null. */
export function activeKitchenOffer(kitchen: KitchenOfferFields, now = new Date()): KitchenOffer | null {
  if (!kitchen.offerPercent) return null;
  if (kitchen.offerEndsAt && kitchen.offerEndsAt.getTime() <= now.getTime()) return null;
  const offer = {
    percent: kitchen.offerPercent,
    maxDiscountPaise: kitchen.offerMaxPaise,
    minOrderPaise: kitchen.offerMinOrderPaise,
  };
  return {
    ...offer,
    endsAt: kitchen.offerEndsAt?.toISOString() ?? null,
    label: offerLabel(offer),
    badge: `${offer.percent}% OFF`,
  };
}

/** The discount the kitchen offer gives on a food subtotal (0 below the minimum order). */
export function kitchenDiscount(offer: Pick<KitchenOffer, "percent" | "maxDiscountPaise" | "minOrderPaise"> | null, subtotalPaise: number): number {
  if (!offer || subtotalPaise <= 0 || subtotalPaise < offer.minOrderPaise) return 0;
  const discount = Math.round((subtotalPaise * offer.percent) / 100);
  return Math.min(discount, offer.maxDiscountPaise ?? discount, subtotalPaise);
}

/** The end of a day in India (23:59:59.999 IST) for a YYYY-MM-DD date. */
export function endOfIndiaDay(date: string): Date {
  return new Date(`${date}T23:59:59.999+05:30`);
}
