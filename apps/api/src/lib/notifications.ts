import type { FulfillmentType, OrderStatus, PartnerStatus, TicketStatus } from "@prisma/client";
import { prisma } from "./prisma.js";
import { sendPush, type PushMessage } from "./push.js";

/**
 * What MealMate tells people by push notification, and when. Every function here is safe to call without
 * awaiting: it never throws, because the change that triggered it has already happened.
 *
 * Customers hear about their orders, refunds and support tickets; kitchens about new and cancelled orders,
 * their approval and their menu.
 */

export const orderNumber = (id: string) => `#${id.slice(-6).toUpperCase()}`;
const rupees = (paise: number) => `₹${(paise / 100).toFixed(paise % 100 === 0 ? 0 : 2)}`;

/**
 * What the apps read aloud (text-to-speech, Hindi voice) when a notification arrives while they are open.
 * Hinglish written in Devanagari so the Hindi voice says it naturally; names and dishes stay as typed.
 */
export function spokenList(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  const shown = parts.slice(0, 3);
  const rest = parts.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} और ${rest} और आइटम` : `${shown.slice(0, -1).join(", ")} और ${shown.at(-1)}`;
}

async function quietly(what: string, send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
  } catch (error) {
    console.error(`Push notification (${what}) failed`, error);
  }
}

// ---------- Messages (pure, so they are easy to test) ----------

type OrderFacts = {
  id: string;
  status: OrderStatus;
  fulfillment: FulfillmentType;
  kitchen: string;
  /** "Lunch", "Dinner"… */
  slot: string | null;
};

/** What the customer is told when their order reaches a status. null: nothing worth a notification. */
export function customerOrderMessage(
  order: OrderFacts,
  extra: { note?: string | null; refundPaise?: number } = {},
): PushMessage | null {
  const meal = order.slot ? order.slot.toLowerCase() : "order";
  const data = { type: "order", orderId: order.id, url: `/order/${order.id}` };
  const pickup = order.fulfillment === "pickup";
  const text = ((): Omit<PushMessage, "data"> | null => {
    switch (order.status) {
      case "placed":
        return { title: "Order confirmed", body: `${order.kitchen} has your order ${orderNumber(order.id)}. We'll tell you when they accept it.` };
      case "accepted":
        return {
          title: "Order accepted",
          body: `${order.kitchen} accepted your ${meal}. Cooking starts soon.`,
          voice: "order_accepted",
          speak: `${order.kitchen} ने आपका ऑर्डर एक्सेप्ट कर लिया है। खाना जल्दी बनना शुरू होगा।`,
        };
      case "preparing":
        return { title: "Your food is being cooked", body: `${order.kitchen} has started preparing your ${meal}.` };
      case "ready":
        return pickup
          ? { title: "Ready for pickup", body: `Your order ${orderNumber(order.id)} is ready at ${order.kitchen}.` }
          : { title: "Your order is packed", body: `${order.kitchen} will send it out shortly.` };
      case "out_for_delivery":
        return {
          title: "Out for delivery",
          body: `Your ${meal} from ${order.kitchen} is on its way.`,
          voice: "on_the_way",
          speak: `आपका खाना रास्ते में है। ${order.kitchen} से आपका ऑर्डर निकल चुका है।`,
        };
      case "delivered":
        return pickup
          ? { title: "Order picked up", body: "Enjoy your meal! Tell us how it was in the app." }
          : {
              title: "Delivered",
              body: `Your ${meal} from ${order.kitchen} has arrived. Enjoy your meal!`,
              voice: "delivered",
              speak: "आपका ऑर्डर डिलीवर हो गया है। खाने का मज़ा लीजिए!",
            };
      case "cancelled": {
        const why = extra.note?.trim() ? extra.note.trim().replace(/[.!]?$/, ".") : `Your order ${orderNumber(order.id)} was cancelled.`;
        const refund = extra.refundPaise ? ` ${rupees(extra.refundPaise)} will be refunded to your original payment method.` : "";
        return { title: "Order cancelled", body: `${why}${refund}` };
      }
      default:
        return null;
    }
  })();
  return text && { ...text, data };
}

type KitchenOrderFacts = {
  id: string;
  fulfillment: FulfillmentType;
  slot: string | null;
  items: { name: string; quantity: number }[];
};

export function kitchenNewOrderMessage(order: KitchenOrderFacts): PushMessage {
  let items = order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ");
  if (items.length > 90) items = `${items.slice(0, 87)}…`;
  const how = order.fulfillment === "pickup" ? "Self pickup" : "Kitchen delivery";
  const dishes = spokenList(order.items.map((item) => `${item.quantity} ${item.name}`));
  return {
    title: `New order ${orderNumber(order.id)}`,
    body: [items, order.slot, how].filter(Boolean).join(" · "),
    voice: "new_order",
    speak: `नया ऑर्डर आया है। ${dishes}${order.slot ? `, ${order.slot} के लिए` : ""}।${order.fulfillment === "pickup" ? " कस्टमर खुद लेने आएगा।" : ""}`,
    data: { type: "order", orderId: order.id, url: "/orders" },
  };
}

export function kitchenCancelledMessage(orderId: string, note: string | null): PushMessage {
  return {
    title: `Order ${orderNumber(orderId)} cancelled`,
    body: `Don't prepare it.${note?.trim() ? ` ${note.trim()}` : ""}`,
    voice: "order_cancelled",
    speak: "एक ऑर्डर कैंसल हो गया है। उसे मत बनाइए।",
    data: { type: "order", orderId, url: "/orders" },
  };
}

// ---------- Sending ----------

const orderForPush = {
  id: true,
  status: true,
  fulfillment: true,
  customerId: true,
  partner: { select: { businessName: true, userId: true } },
  mealSlot: { select: { displayName: true } },
  items: { select: { nameSnapshot: true, quantity: true } },
} as const;

/** A paid order reached the kitchen. */
export function notifyNewOrder(orderId: string): Promise<void> {
  return quietly("new order", async () => {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: orderForPush });
    if (!order) return;
    await sendPush(
      [order.partner.userId],
      "partner",
      kitchenNewOrderMessage({
        id: order.id,
        fulfillment: order.fulfillment,
        slot: order.mealSlot?.displayName ?? null,
        items: order.items.map((item) => ({ name: item.nameSnapshot, quantity: item.quantity })),
      }),
    );
  });
}

/** Tells the customer where their order is now (accepted, cooking, out for delivery, cancelled…). */
export function notifyOrderStatus(orderId: string, extra: { note?: string | null; refundPaise?: number } = {}): Promise<void> {
  return quietly("order status", async () => {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: orderForPush });
    if (!order) return;
    const message = customerOrderMessage(
      {
        id: order.id,
        status: order.status,
        fulfillment: order.fulfillment,
        kitchen: order.partner.businessName,
        slot: order.mealSlot?.displayName ?? null,
      },
      extra,
    );
    if (message) await sendPush([order.customerId], "customer", message);
  });
}

/** The kitchen already had this order (it was paid), so it must hear that it was cancelled. */
export function notifyKitchenCancelled(orderId: string, note: string | null): Promise<void> {
  return quietly("kitchen cancellation", async () => {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { partner: { select: { userId: true } } } });
    if (order) await sendPush([order.partner.userId], "partner", kitchenCancelledMessage(orderId, note));
  });
}

/** A refund went out later than the cancellation (approved or sent again by an admin). */
export function notifyRefundSent(refundId: string): Promise<void> {
  return quietly("refund", async () => {
    const refund = await prisma.refund.findUnique({
      where: { id: refundId },
      select: { amountPaise: true, orderId: true, payment: { select: { order: { select: { customerId: true } } } } },
    });
    const customerId = refund?.payment.order?.customerId;
    if (!refund || !customerId) return;
    await sendPush([customerId], "customer", {
      title: "Refund sent",
      body: `${rupees(refund.amountPaise)} for order ${orderNumber(refund.orderId)} is on its way back to your original payment method. Banks usually take 5–7 working days.`,
      data: { type: "order", orderId: refund.orderId, url: `/order/${refund.orderId}` },
    });
  });
}

const TICKET_TEXT: Partial<Record<TicketStatus, string>> = {
  in_progress: "Our support team is looking into your ticket",
  resolved: "Your ticket is resolved",
  closed: "Your ticket is closed",
};

export function notifyTicketStatus(ticketId: string): Promise<void> {
  return quietly("ticket", async () => {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { status: true, subject: true, requesterId: true },
    });
    const title = ticket && TICKET_TEXT[ticket.status];
    if (!ticket || !title) return;
    await sendPush([ticket.requesterId], "customer", {
      title,
      body: `“${ticket.subject}”`,
      data: { type: "ticket", ticketId, url: "/support" },
    });
  });
}

const PARTNER_TEXT: Partial<Record<PartnerStatus, (name: string, reason: string | null) => Omit<PushMessage, "data">>> = {
  approved: (name) => ({
    title: "Your kitchen is approved",
    body: `${name} is live on MealMate. Customers nearby can now order from you.`,
  }),
  rejected: (_name, reason) => ({
    title: "Your kitchen needs changes",
    body: reason ? `Reason: ${reason}` : "Open the app to see what to change.",
  }),
  suspended: (name) => ({
    title: "Your kitchen is paused",
    body: `${name} is hidden from customers for now. Contact MealMate support for details.`,
  }),
  under_review: () => ({
    title: "Your kitchen is being reviewed",
    body: "We're checking your documents. We'll let you know soon.",
  }),
};

export function notifyPartnerStatus(partnerId: string): Promise<void> {
  return quietly("partner status", async () => {
    const partner = await prisma.kitchenPartner.findUnique({
      where: { id: partnerId },
      select: { status: true, businessName: true, rejectionReason: true, userId: true },
    });
    const text = partner && PARTNER_TEXT[partner.status]?.(partner.businessName, partner.rejectionReason);
    if (!partner || !text) return;
    await sendPush([partner.userId], "partner", { ...text, data: { type: "kitchen", url: "/" } });
  });
}

export function notifyMenuLive(menuId: string): Promise<void> {
  return quietly("menu", async () => {
    const menu = await prisma.menu.findUnique({
      where: { id: menuId },
      select: { title: true, partner: { select: { userId: true } } },
    });
    if (!menu) return;
    await sendPush([menu.partner.userId], "partner", {
      title: "Your menu is live",
      body: `“${menu.title}” is now visible to customers.`,
      data: { type: "menu", url: "/menu" },
    });
  });
}

/** MealMate support took down a dish photo, e.g. one that doesn't show the food. */
export function notifyDishPhotoRemoved(menuItemId: string, reason: string | null): Promise<void> {
  return quietly("dish photo", async () => {
    const item = await prisma.menuItem.findUnique({
      where: { id: menuItemId },
      select: { name: true, menu: { select: { partner: { select: { userId: true } } } } },
    });
    if (!item) return;
    await sendPush([item.menu.partner.userId], "partner", {
      title: "Dish photo removed",
      body: `MealMate removed the photo of ${item.name}.${reason?.trim() ? ` ${reason.trim()}` : ""} You can upload a new one.`,
      data: { type: "menu", url: "/menu" },
    });
  });
}

// ---------- Meal plans ----------

const shortDate = (date: Date) =>
  date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** A customer paid for a meal plan with this kitchen. */
export function notifyNewPlan(subscriptionId: string): Promise<void> {
  return quietly("new plan", async () => {
    const sub = await prisma.subscription.findUnique({
      where: { id: subscriptionId },
      select: {
        mealsTotal: true,
        mealSlot: true,
        startDate: true,
        customer: { select: { fullName: true } },
        partner: { select: { userId: true } },
      },
    });
    if (!sub) return;
    await sendPush([sub.partner.userId], "partner", {
      title: "New meal plan 🎉",
      body: `${sub.customer.fullName ?? "A customer"} subscribed to ${sub.mealsTotal} ${sub.mealSlot} meals, from ${shortDate(sub.startDate)}.`,
      voice: "new_plan",
      speak: `नया मील प्लान आया है। ${sub.customer.fullName ?? "एक कस्टमर"} ने ${sub.mealsTotal} दिन का ${sub.mealSlot} प्लान लिया है।`,
      data: { type: "plan", url: "/subscriptions" },
    });
  });
}

/** The customer paused, resumed or cancelled their plan: the kitchen's cooking list changes. */
export function notifyPlanChanged(subscriptionId: string, change: "paused" | "resumed" | "cancelled"): Promise<void> {
  return quietly("plan change", async () => {
    const sub = await prisma.subscription.findUnique({
      where: { id: subscriptionId },
      select: { mealSlot: true, customer: { select: { fullName: true } }, partner: { select: { userId: true } } },
    });
    if (!sub) return;
    const who = sub.customer.fullName ?? "A customer";
    const body = {
      paused: `${who} paused their ${sub.mealSlot} plan. Don't cook for them until they resume.`,
      resumed: `${who} resumed their ${sub.mealSlot} plan. Check your plan deliveries.`,
      cancelled: `${who} cancelled their ${sub.mealSlot} plan. Don't cook for them any more.`,
    }[change];
    await sendPush([sub.partner.userId], "partner", {
      title: `Meal plan ${change}`,
      body,
      data: { type: "plan", url: "/subscriptions" },
    });
  });
}

/** A plan meal is on its way, or couldn't be delivered. */
export function notifyPlanMeal(mealId: string): Promise<void> {
  return quietly("plan meal", async () => {
    const meal = await prisma.subscriptionMeal.findUnique({
      where: { id: mealId },
      select: {
        status: true,
        subscription: { select: { customerId: true, mealSlot: true, partner: { select: { businessName: true } } } },
      },
    });
    if (!meal) return;
    const { customerId, mealSlot, partner } = meal.subscription;
    const text =
      meal.status === "out_for_delivery"
        ? {
            title: "Your tiffin is on the way 🛵",
            body: `Today's ${mealSlot} from ${partner.businessName} is out for delivery.`,
            voice: "on_the_way" as const,
            speak: `आपका आज का टिफ़िन रास्ते में है। ${partner.businessName} से ${mealSlot} निकल चुका है।`,
          }
        : meal.status === "delivered"
          ? {
              title: "Tiffin delivered",
              body: `Today's ${mealSlot} from ${partner.businessName} has arrived. Enjoy!`,
              voice: "delivered" as const,
              speak: "आपका टिफ़िन डिलीवर हो गया है। खाने का मज़ा लीजिए!",
            }
          : meal.status === "missed"
            ? {
                title: "Today's tiffin couldn't be delivered",
                body: `${partner.businessName} couldn't deliver today's ${mealSlot}. Contact support if you need help.`,
              }
            : null;
    if (text) await sendPush([customerId], "customer", { ...text, data: { type: "plan", url: "/subscriptions" } });
  });
}
