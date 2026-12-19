import assert from "node:assert/strict";
import test from "node:test";
import { customerOrderMessage, kitchenCancelledMessage, kitchenNewOrderMessage, spokenList } from "./notifications.js";
import { deliveryFor, isExpoPushToken } from "./push.js";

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
    voice: "order_accepted",
    speak: "Ghar Ka Khana ने आपका ऑर्डर एक्सेप्ट कर लिया है। खाना जल्दी बनना शुरू होगा।",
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

test("phones with voice alerts get the recorded line and the sentence to read aloud", () => {
  const message = kitchenNewOrderMessage({
    id: order.id,
    fulfillment: "delivery",
    slot: "Lunch",
    items: [
      { name: "Rajma Chawal", quantity: 2 },
      { name: "Lassi", quantity: 1 },
    ],
  });
  assert.equal(message.speak, "नया ऑर्डर आया है। 2 Rajma Chawal और 1 Lassi, Lunch के लिए।");

  const voice = deliveryFor(message, true);
  assert.equal(voice.channelId, "voice_new_order");
  assert.equal(voice.sound, "new_order.wav");
  assert.equal(voice.data.speak, message.speak);
  assert.equal(voice.data.url, "/orders");

  const quiet = deliveryFor(message, false);
  assert.equal(quiet.channelId, "orders");
  assert.equal(quiet.sound, "default");
  assert.equal(quiet.data.speak, undefined);

  // Status changes without a recorded line still use the usual sound.
  const cooking = customerOrderMessage({ ...order, status: "preparing" })!;
  assert.equal(deliveryFor(cooking, true).channelId, "orders");
  assert.equal(customerOrderMessage({ ...order, status: "accepted" })?.voice, "order_accepted");

  assert.equal(spokenList(["1 A", "1 B", "1 C", "1 D", "1 E"]), "1 A, 1 B, 1 C और 2 और आइटम");
});

test("only Expo push tokens are accepted", () => {
  assert.ok(isExpoPushToken("ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]"));
  assert.ok(isExpoPushToken("ExpoPushToken[xxxxxxxxxxxxxxxxxxxxxx]"));
  assert.ok(!isExpoPushToken("ExponentPushToken[]"));
  assert.ok(!isExpoPushToken("f0b3c1d2e4a5"));
  assert.ok(!isExpoPushToken("ExponentPushToken[abc def ghi jkl]"));
});
