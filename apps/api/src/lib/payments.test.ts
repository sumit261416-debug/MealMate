import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import type { AppConfig } from "../config.js";
import {
  isAllowedReturnUrl,
  isValidCheckoutSignature,
  isValidWebhookSignature,
  paymentProvider,
  paymentStatusAfterRefunds,
  refundablePaise,
  returnLink,
  signCheckoutToken,
  verifyCheckoutToken,
} from "./payments.js";

const base: AppConfig = {
  NODE_ENV: "development",
  PORT: 4000,
  DATABASE_URL: "unused",
  JWT_SECRET: "x".repeat(32),
  CORS_ORIGINS: "",
  DISH_PHOTO_MODEL: "unused",
  GEMINI_MODEL: "unused",
  corsOrigins: [],
};
const razorpay: AppConfig = {
  ...base,
  RAZORPAY_KEY_ID: "rzp_test_key",
  RAZORPAY_KEY_SECRET: "key-secret",
  RAZORPAY_WEBHOOK_SECRET: "webhook-secret",
};
const production: AppConfig = { ...base, NODE_ENV: "production" };

test("the test checkout is never used in production", () => {
  assert.equal(paymentProvider(base), "demo_gateway");
  assert.equal(paymentProvider(production), null);
  assert.equal(paymentProvider({ ...production, RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" }), "razorpay");
  assert.equal(paymentProvider({ ...production, RAZORPAY_KEY_ID: "k" }), null);
});

test("the payment page only sends people back into the app", () => {
  assert.ok(isAllowedReturnUrl("mealmate://payment-result", production));
  assert.ok(isAllowedReturnUrl("exp://127.0.0.1:8081/--/payment-result", base));
  assert.ok(!isAllowedReturnUrl("exp://127.0.0.1:8081/--/payment-result", production));
  assert.ok(isAllowedReturnUrl("mealmate-test://payment-result", base));
  assert.ok(!isAllowedReturnUrl("mealmate-test://payment-result", production));
  assert.ok(!isAllowedReturnUrl("https://example.com/", base));
  assert.ok(!isAllowedReturnUrl("javascript://alert(1)", base));
  assert.ok(!isAllowedReturnUrl(`mealmate://${"a".repeat(300)}`, base));
});

test("return links carry the result", () => {
  assert.equal(returnLink("mealmate://payment-result", "o1", "success"), "mealmate://payment-result?status=success&orderId=o1");
  assert.equal(returnLink("exp://h/--/p?x=1", "o1", "failed"), "exp://h/--/p?x=1&status=failed&orderId=o1");
});

test("checkout links are signed and can't be reused for other secrets", async () => {
  const token = await signCheckoutToken("pay_1", "mealmate://payment-result", base.JWT_SECRET);
  assert.deepEqual(await verifyCheckoutToken(token, base.JWT_SECRET), {
    paymentId: "pay_1",
    returnUrl: "mealmate://payment-result",
  });
  await assert.rejects(verifyCheckoutToken(token, "y".repeat(32)), { code: "CHECKOUT_EXPIRED" });
  await assert.rejects(verifyCheckoutToken(`${token}x`, base.JWT_SECRET), { code: "CHECKOUT_EXPIRED" });
});

test("Razorpay checkout signatures are checked", () => {
  const signature = createHmac("sha256", "key-secret").update("order_1|pay_1").digest("hex");
  assert.ok(isValidCheckoutSignature(razorpay, "order_1", "pay_1", signature));
  assert.ok(!isValidCheckoutSignature(razorpay, "order_2", "pay_1", signature));
  assert.ok(!isValidCheckoutSignature(razorpay, "order_1", "pay_1", "0".repeat(64)));
  assert.ok(!isValidCheckoutSignature(base, "order_1", "pay_1", signature));
});

test("Razorpay webhook signatures are checked against the raw body", () => {
  const body = Buffer.from('{"event":"payment.captured"}');
  const signature = createHmac("sha256", "webhook-secret").update(body).digest("hex");
  assert.ok(isValidWebhookSignature(razorpay, body, signature));
  assert.ok(!isValidWebhookSignature(razorpay, Buffer.from('{"event":"payment.failed"}'), signature));
  assert.ok(!isValidWebhookSignature(base, body, signature));
});

test("a cancellation refunds only what is still paid", () => {
  const paid = { status: "succeeded" as const, amountPaise: 12_400 };
  assert.equal(refundablePaise([{ ...paid, refunds: [] }]), 12_400);
  // A refund request still waiting for a decision is replaced, not added on top.
  assert.equal(refundablePaise([{ ...paid, refunds: [{ status: "requested", amountPaise: 2_000 }] }]), 12_400);
  assert.equal(
    refundablePaise([
      {
        status: "partially_refunded",
        amountPaise: 12_400,
        refunds: [
          { status: "processed", amountPaise: 2_000 },
          { status: "rejected", amountPaise: 5_000 },
        ],
      },
    ]),
    10_400,
  );
  assert.equal(refundablePaise([{ status: "refunded", amountPaise: 12_400, refunds: [] }]), 0);
  assert.equal(refundablePaise([{ status: "created", amountPaise: 12_400, refunds: [] }]), 0);
});

test("a payment's status follows its refunds", () => {
  assert.equal(paymentStatusAfterRefunds(10_000, []), "succeeded");
  assert.equal(paymentStatusAfterRefunds(10_000, [{ status: "approved", amountPaise: 10_000 }]), "refund_pending");
  assert.equal(paymentStatusAfterRefunds(10_000, [{ status: "rejected", amountPaise: 10_000 }]), "succeeded");
  assert.equal(paymentStatusAfterRefunds(10_000, [{ status: "processed", amountPaise: 4_000 }]), "partially_refunded");
  assert.equal(
    paymentStatusAfterRefunds(10_000, [
      { status: "processed", amountPaise: 4_000 },
      { status: "processed", amountPaise: 6_000 },
    ]),
    "refunded",
  );
});
