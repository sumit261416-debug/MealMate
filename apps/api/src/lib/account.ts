import type { OrderStatus } from "@prisma/client";

/** Orders still being fulfilled; accounts can't be deleted while any exist. */
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  "placed",
  "accepted",
  "preparing",
  "ready",
  "out_for_delivery",
];

/** Applied to a deleted account that must stay for order records: no login, no personal data. */
export const ERASED_USER = {
  isActive: false,
  email: null,
  phone: null,
  fullName: null,
  passwordHash: null,
};
