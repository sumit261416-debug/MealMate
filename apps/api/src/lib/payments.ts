import { createHmac, timingSafeEqual } from "node:crypto";
import type { OrderStatus, Payment, PaymentStatus, Prisma, Refund } from "@prisma/client";
import { SignJWT, jwtVerify } from "jose";
import type { AppConfig } from "../config.js";
import { writeAuditLog } from "./audit.js";
import { AppError } from "./errors.js";
import { activatePlan } from "./meal-plans.js";
import { notifyNewOrder, notifyNewPlan } from "./notifications.js";
import { prisma } from "./prisma.js";

/**
 * Online payment for one-time orders and meal plans (a payment has either `orderId` or `subscriptionId`).
 *
 * The app opens a checkout page served by this API in an in-app browser. Razorpay (or, in
 * development without keys, a test page that takes no money) collects the payment and posts the
 * result back here. Only a verified result moves the order from `pending_payment` to `placed`, so
 * kitchens never see unpaid orders. Razorpay webhooks and a status check settle payments whose
 * result never came back to the page.
 */

export type PaymentProvider = "razorpay" | "demo_gateway";

/** How long after ordering a customer can start paying; older unpaid orders are cancelled. */
export const PAYMENT_WINDOW_MS = 30 * 60 * 1000;

export const UNPAID_ORDER_STATUSES: OrderStatus[] = ["pending_payment", "payment_failed"];
/** Orders a kitchen can see: anything that was paid for. */
export const KITCHEN_HIDDEN_STATUSES: OrderStatus[] = ["draft", ...UNPAID_ORDER_STATUSES];

const OPEN_PAYMENT_STATUSES = ["created", "requires_action", "failed"] as const;

export function paymentProvider(config: AppConfig): PaymentProvider | null {
  if (config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET) return "razorpay";
  // Fake payments are never allowed in production.
  return config.NODE_ENV === "production" ? null : "demo_gateway";
}

// ---------- Checkout links ----------

const encoder = new TextEncoder();
const CHECKOUT_AUDIENCE = "mealmate-checkout";

/**
 * Where the page sends the customer when it is done. Only links back into the app are allowed;
 * Expo Go links (exp://) only outside production.
 */
export function isAllowedReturnUrl(url: string, config: AppConfig): boolean {
  // mealmate-test: the test build of the app (APP_VARIANT=test), which talks to a laptop API.
  const schemes = config.NODE_ENV === "production" ? ["mealmate"] : ["mealmate", "mealmate-test", "exp", "exps"];
  const match = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url);
  return !!match && schemes.includes(match[1].toLowerCase()) && url.length <= 300;
}

/** A short-lived link to pay one payment; the browser that opens it has no app session. */
export function signCheckoutToken(paymentId: string, returnUrl: string, secret: string): Promise<string> {
  return new SignJWT({ ret: returnUrl })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(paymentId)
    .setIssuedAt()
    .setExpirationTime("30m")
    .setIssuer("mealmate-api")
    .setAudience(CHECKOUT_AUDIENCE)
    .sign(encoder.encode(secret));
}

export async function verifyCheckoutToken(
  token: string,
  secret: string,
): Promise<{ paymentId: string; returnUrl: string }> {
  try {
    const { payload } = await jwtVerify(token, encoder.encode(secret), {
      algorithms: ["HS256"],
      issuer: "mealmate-api",
      audience: CHECKOUT_AUDIENCE,
    });
    if (!payload.sub || typeof payload.ret !== "string") throw new Error("bad payload");
    return { paymentId: payload.sub, returnUrl: payload.ret };
  } catch {
    throw new AppError(401, "This payment link has expired. Go back to the app and try again.", "CHECKOUT_EXPIRED");
  }
}

export type PaymentResult = "success" | "failed" | "cancelled";

export function returnLink(returnUrl: string, orderId: string, status: PaymentResult): string {
  const join = returnUrl.includes("?") ? "&" : "?";
  return `${returnUrl}${join}status=${status}&orderId=${encodeURIComponent(orderId)}`;
}

// ---------- Razorpay ----------

const RAZORPAY_API = "https://api.razorpay.com/v1";

function razorpayAuth(config: AppConfig): string {
  return `Basic ${Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString("base64")}`;
}

async function razorpay<T>(config: AppConfig, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${RAZORPAY_API}${path}`, {
      ...init,
      headers: { Authorization: razorpayAuth(config), "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AppError(502, "Payment service is not responding. Please try again.", "PAYMENT_GATEWAY_ERROR");
  }
  const data = (await response.json().catch(() => null)) as T & { error?: { description?: string } };
  if (!response.ok) {
    console.error("Razorpay request failed", path, response.status, data?.error?.description);
    throw new AppError(502, "Could not start the payment. Please try again.", "PAYMENT_GATEWAY_ERROR");
  }
  return data;
}

export async function createRazorpayOrder(
  config: AppConfig,
  input: { amountPaise: number; receipt: string; orderId?: string; subscriptionId?: string },
): Promise<string> {
  const order = await razorpay<{ id: string }>(config, "/orders", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amountPaise,
      currency: "INR",
      receipt: input.receipt,
      notes: input.subscriptionId
        ? { mealmate_plan_id: input.subscriptionId }
        : { mealmate_order_id: input.orderId ?? input.receipt },
    }),
  });
  return order.id;
}

type RazorpayPayment = { id: string; order_id: string; status: string; amount: number };

/** The settled outcome of a Razorpay order, read from Razorpay itself. */
export async function fetchRazorpayOutcome(
  config: AppConfig,
  providerOrderId: string,
): Promise<{ status: "succeeded"; paymentRef: string } | { status: "failed"; paymentRef: string } | null> {
  const { items } = await razorpay<{ items: RazorpayPayment[] }>(
    config,
    `/orders/${encodeURIComponent(providerOrderId)}/payments`,
  );
  const captured = items.find((p) => p.status === "captured");
  if (captured) return { status: "succeeded", paymentRef: captured.id };
  // Still waiting on any attempt (e.g. an authorised payment about to be captured): not settled yet.
  if (items.some((p) => p.status === "created" || p.status === "authorized")) return null;
  const failed = items.find((p) => p.status === "failed");
  return failed ? { status: "failed", paymentRef: failed.id } : null;
}

function safeEqualHex(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checkout signature: HMAC-SHA256 of "order_id|payment_id" with the key secret. */
export function isValidCheckoutSignature(
  config: AppConfig,
  providerOrderId: string,
  paymentRef: string,
  signature: string,
): boolean {
  if (!config.RAZORPAY_KEY_SECRET) return false;
  const expected = createHmac("sha256", config.RAZORPAY_KEY_SECRET)
    .update(`${providerOrderId}|${paymentRef}`)
    .digest("hex");
  return safeEqualHex(expected, signature);
}

/** Webhook signature: HMAC-SHA256 of the raw request body with the webhook secret. */
export function isValidWebhookSignature(config: AppConfig, rawBody: Buffer, signature: string): boolean {
  if (!config.RAZORPAY_WEBHOOK_SECRET) return false;
  const expected = createHmac("sha256", config.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature);
}

// ---------- Settling ----------

export type Settlement =
  | { status: "succeeded"; paymentRef: string }
  | { status: "failed"; paymentRef?: string | null; reason?: string };

/**
 * Records a payment result once. A success places the order; a failure lets the customer retry.
 * Safe to call again with the same result (page redirect, webhook and status check can all report it).
 */
export async function settlePayment(paymentId: string, result: Settlement, source: string): Promise<void> {
  let placedOrderId: string | null = null;
  let startedPlanId: string | null = null;
  const changed = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: { order: { select: { id: true, status: true } } },
    });
    if (payment?.subscriptionId) {
      // A meal plan: a success starts it; a failure leaves it waiting for payment, so the customer can retry.
      const open = result.status === "succeeded" ? [...OPEN_PAYMENT_STATUSES] : (["created", "requires_action"] as const);
      const updated = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: [...open] } },
        data:
          result.status === "succeeded"
            ? { status: "succeeded", providerRef: result.paymentRef }
            : { status: "failed", ...(result.paymentRef ? { providerRef: result.paymentRef } : {}) },
      });
      if (updated.count === 0) return false;
      if (result.status === "succeeded" && (await activatePlan(tx, payment.subscriptionId))) {
        startedPlanId = payment.subscriptionId;
      }
      return true;
    }
    if (!payment?.order) return false;
    const order = payment.order;

    if (result.status === "succeeded") {
      // A failed attempt can still be followed by a successful one on the same gateway order.
      const updated = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: [...OPEN_PAYMENT_STATUSES] } },
        data: { status: "succeeded", providerRef: result.paymentRef },
      });
      if (updated.count === 0) return false;

      const placed = await tx.order.updateMany({
        where: { id: order.id, status: { in: UNPAID_ORDER_STATUSES } },
        data: { status: "placed" },
      });
      if (placed.count > 0) {
        await tx.orderStatusHistory.create({
          data: { orderId: order.id, fromStatus: order.status, toStatus: "placed", note: "Payment received" },
        });
        placedOrderId = order.id;
      } else if (order.status === "cancelled") {
        // Paid after the order was cancelled (e.g. the payment window ran out): queue a refund.
        await tx.refund.create({
          data: {
            paymentId: payment.id,
            orderId: order.id,
            amountPaise: payment.amountPaise,
            reason: "Payment arrived after the order was cancelled",
          },
        });
        await tx.payment.update({ where: { id: payment.id }, data: { status: "refund_pending" } });
      }
      return true;
    }

    const updated = await tx.payment.updateMany({
      where: { id: payment.id, status: { in: ["created", "requires_action"] } },
      data: { status: "failed", ...(result.paymentRef ? { providerRef: result.paymentRef } : {}) },
    });
    if (updated.count === 0) return false;
    const failed = await tx.order.updateMany({
      where: { id: order.id, status: "pending_payment" },
      data: { status: "payment_failed" },
    });
    if (failed.count > 0) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: "pending_payment",
          toStatus: "payment_failed",
          note: result.reason ? `Payment failed: ${result.reason.slice(0, 200)}` : "Payment failed",
        },
      });
    }
    return true;
  });

  if (changed) {
    await writeAuditLog({
      action: result.status === "succeeded" ? "payment.succeeded" : "payment.failed",
      entityType: "payment",
      entityId: paymentId,
      metadata: { source, ...(result.paymentRef ? { providerRef: result.paymentRef } : {}) },
    });
  }
  if (placedOrderId) void notifyNewOrder(placedOrderId);
  if (startedPlanId) void notifyNewPlan(startedPlanId);
}

/** Asks Razorpay for the result of a payment the app is still waiting on, and records it. */
export async function reconcilePayment(config: AppConfig, payment: Payment): Promise<void> {
  if (payment.provider !== "razorpay" || !payment.providerOrderId) return;
  if (!["created", "requires_action", "failed"].includes(payment.status)) return;
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) return;
  const outcome = await fetchRazorpayOutcome(config, payment.providerOrderId);
  if (!outcome) return;
  if (outcome.status === "failed" && payment.status === "failed") return;
  await settlePayment(payment.id, outcome, "status_check");
}

/**
 * Cancels this customer's unpaid orders whose payment window has run out, so they don't wait in
 * "Payment pending" forever. A payment that still arrives later is queued for a refund.
 */
export async function expireUnpaidOrders(customerId: string): Promise<void> {
  const stale = await prisma.order.findMany({
    where: {
      customerId,
      status: { in: UNPAID_ORDER_STATUSES },
      createdAt: { lt: new Date(Date.now() - PAYMENT_WINDOW_MS) },
      payments: { none: { status: "succeeded" } },
    },
    select: { id: true, status: true },
  });
  for (const order of stale) {
    await prisma.$transaction(async (tx) => {
      const cancelled = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: "cancelled" },
      });
      if (cancelled.count === 0) return;
      await tx.orderStatusHistory.create({
        data: { orderId: order.id, fromStatus: order.status, toStatus: "cancelled", note: "Not paid in time" },
      });
    });
  }
}

/**
 * Sends an approved refund back through the gateway. If the gateway doesn't take it, the refund
 * stays `approved` for an admin to finish from the refunds page.
 */
export async function issueRefund(config: AppConfig, refundId: string, source: string): Promise<"processed" | "approved"> {
  const refund = await prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true } });
  if (!refund) return "approved";
  if (refund.status === "processed") return "processed";
  if (refund.status !== "approved") return "approved";
  const { payment } = refund;

  let note: string;
  if (payment.provider === "demo_gateway") {
    note = "Test payment, no money to send back";
  } else if (payment.provider === "razorpay" && payment.providerRef && config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET) {
    try {
      const result = await razorpay<{ id: string }>(config, `/payments/${encodeURIComponent(payment.providerRef)}/refund`, {
        method: "POST",
        body: JSON.stringify({
          amount: refund.amountPaise,
          notes: { mealmate_order_id: refund.orderId, mealmate_refund_id: refund.id },
        }),
      });
      note = `Razorpay refund ${result.id}`;
    } catch (error) {
      console.error("Razorpay refund failed", refund.id, error);
      return "approved";
    }
  } else {
    return "approved";
  }

  await prisma.$transaction(async (tx) => {
    await tx.refund.update({
      where: { id: refund.id },
      data: { status: "processed", decisionNote: `${refund.decisionNote ?? ""} · ${note}`.replace(/^ · /, ""), decidedAt: new Date() },
    });
    await syncPaymentWithRefunds(tx, payment.id);
  });
  await writeAuditLog({
    action: "refund.processed",
    entityType: "refund",
    entityId: refund.id,
    metadata: { source, amountPaise: refund.amountPaise, note },
  });
  return "processed";
}

/** issueRefund for several refunds: "processed" only if the gateway took all of them. */
export async function issueRefunds(config: AppConfig, refundIds: string[], source: string): Promise<"processed" | "approved"> {
  let all: "processed" | "approved" = "processed";
  for (const id of refundIds) {
    if ((await issueRefund(config, id, source)) !== "processed") all = "approved";
  }
  return all;
}

/** Payments that still hold some of the customer's money. */
const CAPTURED_PAYMENT_STATUSES: PaymentStatus[] = ["succeeded", "refund_pending", "partially_refunded"];

type RefundablePayment = Pick<Payment, "status" | "amountPaise"> & { refunds: Pick<Refund, "status" | "amountPaise">[] };

/** What the customer still has paid on a payment: the amount less refunds already approved or made. */
function remainingPaise(payment: RefundablePayment): number {
  if (!CAPTURED_PAYMENT_STATUSES.includes(payment.status)) return 0;
  const refunded = payment.refunds
    .filter((r) => r.status === "approved" || r.status === "processed")
    .reduce((sum, r) => sum + r.amountPaise, 0);
  return Math.max(0, payment.amountPaise - refunded);
}

/** What cancelling the order would give back. */
export function refundablePaise(payments: RefundablePayment[]): number {
  return payments.reduce((sum, payment) => sum + remainingPaise(payment), 0);
}

/** A payment's status from its refunds: refunded in full, waiting on one, partly refunded, or untouched. */
export function paymentStatusAfterRefunds(
  amountPaise: number,
  refunds: Pick<Refund, "status" | "amountPaise">[],
): PaymentStatus {
  const processed = refunds.filter((r) => r.status === "processed").reduce((sum, r) => sum + r.amountPaise, 0);
  if (processed >= amountPaise) return "refunded";
  if (refunds.some((r) => r.status === "requested" || r.status === "approved")) return "refund_pending";
  return processed > 0 ? "partially_refunded" : "succeeded";
}

export async function syncPaymentWithRefunds(tx: Prisma.TransactionClient, paymentId: string): Promise<void> {
  const payment = await tx.payment.findUniqueOrThrow({
    where: { id: paymentId },
    select: { amountPaise: true, refunds: { select: { status: true, amountPaise: true } } },
  });
  await tx.payment.update({
    where: { id: paymentId },
    data: { status: paymentStatusAfterRefunds(payment.amountPaise, payment.refunds) },
  });
}

/**
 * Call inside the transaction that cancels an order. Refunds whatever the customer still has paid on it as
 * approved refunds, and closes refund requests the full refund replaces, so nothing is paid back twice.
 * Then call issueRefund for each id once the transaction has committed.
 */
export async function openCancellationRefunds(
  tx: Prisma.TransactionClient,
  orderId: string,
  reason: string,
  decision: { note: string; decidedById?: string },
): Promise<{ refundIds: string[]; amountPaise: number }> {
  const payments = await tx.payment.findMany({
    where: { orderId, status: { in: CAPTURED_PAYMENT_STATUSES } },
    include: { refunds: { select: { status: true, amountPaise: true } } },
  });
  const refundIds: string[] = [];
  let amountPaise = 0;
  for (const payment of payments) {
    await tx.refund.updateMany({
      where: { paymentId: payment.id, status: "requested" },
      data: {
        status: "rejected",
        decisionNote: "Closed: the order was cancelled and refunded in full",
        decidedById: decision.decidedById ?? null,
        decidedAt: new Date(),
      },
    });
    const remaining = remainingPaise(payment);
    if (remaining > 0) {
      const refund = await tx.refund.create({
        data: {
          paymentId: payment.id,
          orderId,
          amountPaise: remaining,
          reason,
          status: "approved",
          decisionNote: decision.note,
          decidedById: decision.decidedById ?? null,
          decidedAt: new Date(),
        },
      });
      refundIds.push(refund.id);
      amountPaise += remaining;
    }
    await syncPaymentWithRefunds(tx, payment.id);
  }
  return { refundIds, amountPaise };
}
