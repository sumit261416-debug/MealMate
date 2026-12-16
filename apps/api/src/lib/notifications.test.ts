import assert from "node:assert/strict";
import test from "node:test";
import { customerOrderMessage, kitchenCancelledMessage, kitchenNewOrderMessage } from "./notifications.js";
import { isExpoPushToken } from "./push.js";

const order = {
  id: "cmxn9p51100050jax60fzuc3d",
  fulfillment: "delivery" as const,
  kitchen: "Ghar Ka Khana",
  slot: "Lunch",
};

test("customers hear about each step of their order, and tapping opens it", () => {
  const accepted = customerOrderMessage({ ...order, status: "accepted" });
  assert.deepEqual(accepted, {
    title: "Order accepted",
    body: "Ghar Ka Khana accepted your lunch. Cooking starts soon.",
    data: { type: "order", orderId: order.id, url: `/order/${order.id}` },
  });
  assert.equal(customerOrderMessage({ ...order, status: "out_for_delivery" })?.title, "Out for delivery");
  assert.equal(customerOrderMessage({ ...order, status: "ready", fulfillment: "pickup" })?.title, "Ready for pickup");
  assert.equal(customerOrderMessage({ ...order, status: "delivered", fulfillment: "pickup" })?.title, "Order picked up");
  // Steps the customer takes themselves need no notification.
  assert.equal(customerOrderMessage({ ...order, status: "pending_payment" }), null);
  assert.equal(customerOrderMessage({ ...order, status: "payment_failed" }), null);
});

test("a cancelled order says why and what comes back", () => {
  assert.equal(
    customerOrderMessage({ ...order, status: "cancelled" }, { note: "Kitchen closed today", refundPaise: 10_900 })?.body,
    "Kitchen closed today. ₹109 will be refunded to your original payment method.",
  );
  assert.equal(
    customerOrderMessage({ ...order, status: "cancelled" })?.body,
    "Your order #FZUC3D was cancelled.",
  );
});

test("kitchens see what to cook, and that a cancelled order must not be cooked", () => {
  const message = kitchenNewOrderMessage({
    id: order.id,
    fulfillment: "pickup",
    slot: "Dinner",
    items: [
      { name: "Classic Veg Thali", quantity: 2 },
      { name: "Paneer Butter Masala Meal", quantity: 1 },
    ],
  });
  assert.equal(message.title, "New order #FZUC3D");
  assert.equal(message.body, "2× Classic Veg Thali, 1× Paneer Butter Masala Meal · Dinner · Self pickup");
  assert.equal(message.data?.url, "/orders");

  const long = kitchenNewOrderMessage({ ...order, items: Array.from({ length: 10 }, () => ({ name: "Masala Dosa Combo", quantity: 1 })) });
  assert.ok(long.body.length < 140);

  assert.equal(kitchenCancelledMessage(order.id, "Cancelled by customer: Plans changed").body, "Don't prepare it. Cancelled by customer: Plans changed");
});

test("only Expo push tokens are accepted", () => {
  assert.ok(isExpoPushToken("ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]"));
  assert.ok(isExpoPushToken("ExpoPushToken[xxxxxxxxxxxxxxxxxxxxxx]"));
  assert.ok(!isExpoPushToken("ExponentPushToken[]"));
  assert.ok(!isExpoPushToken("f0b3c1d2e4a5"));
  assert.ok(!isExpoPushToken("ExponentPushToken[abc def ghi jkl]"));
});
