import { randomBytes } from "node:crypto";
import express, { Router, type Response } from "express";
import type { AppConfig } from "../config.js";
import { AppError } from "../lib/errors.js";
import {
  UNPAID_ORDER_STATUSES,
  isValidCheckoutSignature,
  isValidWebhookSignature,
  returnLink,
  settlePayment,
  verifyCheckoutToken,
  type PaymentResult,
} from "../lib/payments.js";
import { prisma } from "../lib/prisma.js";

/**
 * Pages and callbacks the payment browser talks to. Mounted before CORS and the JSON parser:
 * the gateway posts forms and signed raw JSON from its own origin.
 */
export function createPaymentsRouter(config: AppConfig): Router {
  const router = Router();

  router.get("/checkout/:token", async (req, res) => {
    try {
      const { paymentId, returnUrl } = await verifyCheckoutToken(req.params.token, config.JWT_SECRET);
      const payment = await prisma.payment.findUnique({
        where: { id: paymentId },
        include: {
          order: {
            select: {
              id: true,
              status: true,
              partner: { select: { businessName: true } },
              customer: { select: { fullName: true, email: true, phone: true } },
            },
          },
          subscription: {
            select: {
              id: true,
              status: true,
              mealsTotal: true,
              mealSlot: true,
              partner: { select: { businessName: true } },
              customer: { select: { fullName: true, email: true, phone: true } },
            },
          },
        },
      });
      // What is being paid for: an order, or a meal plan.
      const target = payment?.order
        ? {
            id: payment.order.id,
            payable: UNPAID_ORDER_STATUSES.includes(payment.order.status),
            kitchen: payment.order.partner.businessName,
            customer: payment.order.customer,
            label: `Order #${payment.order.id.slice(-6).toUpperCase()}`,
          }
        : payment?.subscription
          ? {
              id: payment.subscription.id,
              payable: payment.subscription.status === "pending_payment",
              kitchen: payment.subscription.partner.businessName,
              customer: payment.subscription.customer,
              label: `${payment.subscription.mealsTotal}-meal ${payment.subscription.mealSlot} plan`,
            }
          : null;
      if (!payment || !target) throw new AppError(404, "This payment was not found.", "NOT_FOUND");

      if (payment.status === "succeeded") return res.redirect(303, returnLink(returnUrl, target.id, "success"));
      if (!target.payable) {
        return res.redirect(303, returnLink(returnUrl, target.id, "cancelled"));
      }

      const summary = {
        amount: `₹${(payment.amountPaise / 100).toFixed(payment.amountPaise % 100 ? 2 : 0)}`,
        orderNo: target.label,
        kitchen: target.kitchen,
        cancelUrl: returnLink(returnUrl, target.id, "cancelled"),
        callbackPath: req.originalUrl.split("?")[0].replace("/checkout/", "/callback/"),
      };

      if (payment.provider === "razorpay") {
        if (!payment.providerOrderId || !config.RAZORPAY_KEY_ID) {
          throw new AppError(503, "Online payment is not available right now.", "PAYMENTS_UNAVAILABLE");
        }
        return sendRazorpayPage(res, summary, {
          key: config.RAZORPAY_KEY_ID,
          order_id: payment.providerOrderId,
          amount: payment.amountPaise,
          currency: payment.currency,
          name: "MealMate",
          description: `${summary.orderNo} · ${summary.kitchen}`,
          prefill: {
            name: target.customer.fullName ?? undefined,
            email: target.customer.email ?? undefined,
            contact: target.customer.phone ?? undefined,
          },
          theme: { color: "#0f7a4c" },
        });
      }
      if (payment.provider === "demo_gateway" && config.NODE_ENV !== "production") {
        return sendDemoPage(res, summary);
      }
      throw new AppError(503, "Online payment is not available right now.", "PAYMENTS_UNAVAILABLE");
    } catch (error) {
      sendErrorPage(res, error);
    }
  });

  // The gateway (or the test page) posts the result here, then the customer goes back to the app.
  router.post(
    "/callback/:token",
    express.urlencoded({ extended: false, limit: "20kb" }),
    async (req, res) => {
      try {
        const { paymentId, returnUrl } = await verifyCheckoutToken(req.params.token, config.JWT_SECRET);
        const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
        const targetId = payment?.orderId ?? payment?.subscriptionId;
        if (!payment || !targetId) throw new AppError(404, "This payment was not found.", "NOT_FOUND");
        const body = (req.body ?? {}) as Record<string, string | undefined>;
        let result: PaymentResult = "cancelled";

        if (payment.provider === "razorpay") {
          const paymentRef = body.razorpay_payment_id;
          const signature = body.razorpay_signature;
          if (paymentRef && signature) {
            const valid =
              body.razorpay_order_id === payment.providerOrderId &&
              isValidCheckoutSignature(config, payment.providerOrderId!, paymentRef, signature);
            if (valid) {
              await settlePayment(payment.id, { status: "succeeded", paymentRef }, "checkout");
              result = "success";
            } else {
              // Never trust an unsigned success; the app asks Razorpay for the real result.
              console.warn("Razorpay checkout signature mismatch", payment.id);
              result = "failed";
            }
          } else if (body["error[code]"]) {
            const meta = parseJson(body["error[metadata]"]);
            if (!meta?.order_id || meta.order_id === payment.providerOrderId) {
              await settlePayment(
                payment.id,
                { status: "failed", paymentRef: meta?.payment_id, reason: body["error[description]"] },
                "checkout",
              );
            }
            result = "failed";
          }
        } else if (payment.provider === "demo_gateway" && config.NODE_ENV !== "production") {
          if (body.outcome === "success") {
            const paymentRef = `pay_demo_${randomBytes(7).toString("hex")}`;
            await settlePayment(payment.id, { status: "succeeded", paymentRef }, "demo_checkout");
            result = "success";
          } else if (body.outcome === "failure") {
            await settlePayment(payment.id, { status: "failed", reason: "Test payment declined" }, "demo_checkout");
            result = "failed";
          }
        } else {
          throw new AppError(400, "This payment can't be completed here.", "INVALID_PAYMENT");
        }

        // Report what was recorded, e.g. a repeated post after the payment already succeeded.
        const final = await prisma.payment.findUnique({ where: { id: payment.id }, select: { status: true } });
        if (final?.status === "succeeded") result = "success";
        res.redirect(303, returnLink(returnUrl, targetId, result));
      } catch (error) {
        sendErrorPage(res, error);
      }
    },
  );

  // Razorpay → Settings → Webhooks: payment.captured, payment.failed, order.paid.
  router.post("/webhooks/razorpay", express.raw({ type: () => true, limit: "1mb" }), async (req, res) => {
    const signature = req.get("x-razorpay-signature");
    if (!signature || !Buffer.isBuffer(req.body) || !isValidWebhookSignature(config, req.body, signature)) {
      res.status(400).json({ error: "Invalid signature", code: "INVALID_SIGNATURE" });
      return;
    }
    try {
      const event = JSON.parse(req.body.toString("utf8")) as {
        event?: string;
        payload?: {
          payment?: {
            entity?: { id: string; order_id?: string; amount?: number; error_description?: string };
          };
        };
      };
      const entity = event.payload?.payment?.entity;
      const payment = entity?.order_id
        ? await prisma.payment.findUnique({ where: { providerOrderId: entity.order_id } })
        : null;
      if (entity && payment) {
        if (event.event === "payment.captured" || event.event === "order.paid") {
          if (entity.amount === payment.amountPaise) {
            await settlePayment(payment.id, { status: "succeeded", paymentRef: entity.id }, "webhook");
          } else {
            console.error("Razorpay amount mismatch", payment.id, entity.amount, payment.amountPaise);
          }
        } else if (event.event === "payment.failed") {
          await settlePayment(
            payment.id,
            { status: "failed", paymentRef: entity.id, reason: entity.error_description },
            "webhook",
          );
        }
      }
      res.json({ ok: true });
    } catch (error) {
      console.error("Razorpay webhook failed", error);
      // A 5xx makes Razorpay retry later.
      res.status(500).json({ error: "Webhook failed", code: "WEBHOOK_FAILED" });
    }
  });

  return router;
}

function parseJson(value: string | undefined): { order_id?: string; payment_id?: string } | null {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// ---------- Pages ----------

type Summary = { amount: string; orderNo: string; kitchen: string; cancelUrl: string; callbackPath: string };

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** JSON that is safe inside a <script> element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const PAGE_STYLE = `
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f7f3ec;color:#16211b}
  .card{width:100%;max-width:380px;background:#fff;border-radius:20px;padding:24px;box-shadow:0 6px 14px rgba(59,47,26,.08)}
  .brand{font-weight:800;color:#0f7a4c;font-size:15px;letter-spacing:.2px}
  .muted{color:#6f7c73;font-size:13px;margin:4px 0 0}
  .amount{font-size:34px;font-weight:800;margin:18px 0 2px}
  .title{font-size:20px;font-weight:800;margin:18px 0 2px}
  button,.link{display:block;width:100%;border:0;border-radius:12px;padding:14px;font-size:15px;font-weight:800;
    text-align:center;text-decoration:none;cursor:pointer;margin-top:12px}
  .pay{background:#0f7a4c;color:#fff}
  .fail{background:#fdecec;color:#dc2626}
  .link{background:transparent;color:#6f7c73;font-weight:700}
  .note{background:#fff3d6;color:#8a4b00;border-radius:10px;padding:10px 12px;font-size:12px;font-weight:600;margin-top:16px}
`;

function page(res: Response, nonce: string, title: string, body: string, csp: string) {
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style nonce="${nonce}">${PAGE_STYLE}</style></head>
<body><main class="card">${body}</main></body></html>`);
}

function orderLines(summary: Summary) {
  return `<p class="brand">MealMate</p>
    <p class="amount">${escapeHtml(summary.amount)}</p>
    <p class="muted">${escapeHtml(summary.orderNo)} · ${escapeHtml(summary.kitchen)}</p>`;
}

function sendRazorpayPage(res: Response, summary: Summary, options: Record<string, unknown>) {
  const nonce = randomBytes(16).toString("base64");
  // Razorpay Checkout loads its own frames, scripts and payment-app links, so this page only
  // keeps the protections that don't interfere with it.
  res.removeHeader("Cross-Origin-Opener-Policy");
  page(
    res,
    nonce,
    "Pay securely · MealMate",
    `${orderLines(summary)}
    <button class="pay" id="pay" type="button">Pay ${escapeHtml(summary.amount)}</button>
    <a class="link" href="${escapeHtml(summary.cancelUrl)}">Cancel</a>
    <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
    <script nonce="${nonce}">
      var options = ${scriptJson(options)};
      options.callback_url = new URL(${scriptJson(summary.callbackPath)}, location.href).href;
      options.redirect = true;
      options.modal = { ondismiss: function () { location.href = ${scriptJson(summary.cancelUrl)}; } };
      function open() { new Razorpay(options).open(); }
      document.getElementById("pay").addEventListener("click", open);
      if (window.Razorpay) open();
    </script>`,
    "base-uri 'none'; object-src 'none'; frame-ancestors 'none'",
  );
}

function sendDemoPage(res: Response, summary: Summary) {
  const nonce = randomBytes(16).toString("base64");
  // The app's own scheme (mealmate:, mealmate-test:, exp:), already checked when the payment started.
  const appScheme = new URL(summary.cancelUrl).protocol;
  page(
    res,
    nonce,
    "Test payment · MealMate",
    `${orderLines(summary)}
    <p class="note">Test mode — no real money is taken. Add Razorpay keys to the API to take real payments.</p>
    <form method="post" action="${escapeHtml(summary.callbackPath)}">
      <button class="pay" name="outcome" value="success" type="submit">Pay ${escapeHtml(summary.amount)}</button>
      <button class="fail" name="outcome" value="failure" type="submit">Simulate a failed payment</button>
    </form>
    <a class="link" href="${escapeHtml(summary.cancelUrl)}">Cancel</a>`,
    // form-action also covers the redirect back into the app after the form is sent.
    `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self' ${appScheme}; base-uri 'none'; frame-ancestors 'none'`,
  );
}

function sendErrorPage(res: Response, error: unknown) {
  const status = error instanceof AppError ? error.statusCode : 500;
  const message = error instanceof AppError ? error.message : "Something went wrong. Go back to the app and try again.";
  if (!(error instanceof AppError)) console.error("Payment page failed", error);
  const nonce = randomBytes(16).toString("base64");
  res.status(status);
  page(
    res,
    nonce,
    "Payment · MealMate",
    `<p class="brand">MealMate</p><p class="title">Payment not available</p>
    <p class="muted">${escapeHtml(message)}</p><p class="muted">Close this window to go back to the app.</p>`,
    `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
  );
}
