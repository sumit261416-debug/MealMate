import { FulfillmentType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { ACTIVE_ORDER_STATUSES, ERASED_USER } from "../../lib/account.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { cancellationFor, indiaToday } from "../../lib/cancellation.js";
import { notifyKitchenCancelled } from "../../lib/notifications.js";
import { boundingBox, distanceMeters, pointSchema } from "../../lib/geo.js";
import { getCustomerContent } from "../../lib/customer-content.js";
import { getOpsPolicy } from "../../lib/ops-policy.js";
import {
  PAYMENT_WINDOW_MS,
  UNPAID_ORDER_STATUSES,
  createRazorpayOrder,
  expireUnpaidOrders,
  isAllowedReturnUrl,
  issueRefunds,
  openCancellationRefunds,
  paymentProvider,
  refundablePaise,
  reconcilePayment,
  signCheckoutToken,
} from "../../lib/payments.js";
import { RESET_TICKET_SUBJECT } from "../../lib/password-reset.js";
import { apiOrigin, withImageUrl } from "../../lib/dish-photos.js";
import { prisma } from "../../lib/prisma.js";
import { createRequireAuth, requireRoles } from "../../middleware/auth.js";
import { createCustomerPlansRouter } from "./plans.js";
import { activeKitchenOffer, dishPrice, kitchenDiscount, validOfferPrice } from "../../lib/offers.js";
import { quotePlan } from "../../lib/meal-plans.js";
import { assertServiceable, checkPoint, loadAreas } from "../../lib/service-areas.js";

/** Kitchen details a customer sees once they have ordered: to call it, find it, or pick up. */
const orderedKitchenSelect = {
  id: true,
  businessName: true,
  contactPhone: true,
  contactEmail: true,
  address: true,
  latitude: true,
  longitude: true,
  offersDelivery: true,
  offersPickup: true,
  isOpen: true,
} as const;

export const nearbySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export const createAddressSchema = pointSchema.extend({
  label: z.string().max(50).default("PG / Hostel"),
  pgName: z.string().max(100).optional(),
  roomFlat: z.string().max(50).optional(),
  line1: z.string().min(3).max(200),
  line2: z.string().max(200).optional(),
  landmark: z.string().max(100).optional(),
  instructions: z.string().max(300).optional(),
  isDefault: z.boolean().default(true),
});

export const placeOrderSchema = z.object({
  partnerId: z.string().min(1),
  addressId: z.string().min(1),
  mealSlotId: z.string().min(1),
  fulfillment: z.nativeEnum(FulfillmentType),
  deliveryDate: z.string().optional(), // ISO date or defaults to today
  notes: z.string().max(300).optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .min(1),
});

export const startPaymentSchema = z.object({
  // Where the payment page sends the customer when it is done, e.g. mealmate://payment-result.
  returnUrl: z.string().min(1).max(300),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

export const createSubscriptionSchema = z.object({
  partnerId: z.string().min(1),
  addressId: z.string().min(1),
  mealSlotId: z.string().min(1),
  planType: z.enum(["weekly", "monthly"]), // 7 meals vs 30 meals
  startDate: z.string(), // ISO date
  notes: z.string().max(300).optional(),
});

export const createTicketSchema = z.object({
  subject: z.string().trim().min(3).max(120),
  body: z.string().trim().min(10).max(2000),
  orderId: z.string().min(1).optional(),
});

/** Open tickets a customer can hold at once, so one account cannot flood the support queue. */
const MAX_OPEN_TICKETS = 5;

export function createCustomerRouter(config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);
  const requireCustomer = requireRoles("customer", "admin");

  // ==========================================
  // Public / Semi-Public Discovery Endpoints
  // ==========================================

  // 1. Meal Slots
  router.get("/meal-slots", async (_req, res) => {
    try {
      const slots = await prisma.mealSlot.findMany({
        where: { isActive: true },
        orderBy: { cutoffHour: "asc" },
      });
      res.json(slots);
    } catch (error) {
      sendError(res, error);
    }
  });

  // 2. Kitchens within the service radius of a point. The kitchen's exact
  // location and contacts are only shared after an order is placed.
  router.get("/kitchens", async (req, res) => {
    try {
      const { lat, lng } = nearbySchema.parse(req.query);
      const origin = { latitude: lat, longitude: lng };
      const mediaOrigin = apiOrigin(req);
      const [policy, areas] = await Promise.all([getOpsPolicy(), loadAreas()]);
      // Is MealMate running here? When not, the app shows why instead of kitchens.
      const serviceArea = checkPoint(areas, origin);
      const fees = {
        radiusMeters: policy.serviceRadiusMeters,
        deliveryFeePaise: policy.deliveryFeePaise,
        platformFeePaise: policy.platformFeePaise,
        serviceArea,
      };
      if (!serviceArea.serviceable) {
        res.json({ ...fees, kitchens: [] });
        return;
      }

      const kitchens = await prisma.kitchenPartner.findMany({
        where: { status: "approved", isOpen: true, ...boundingBox(origin, policy.serviceRadiusMeters) },
        select: {
          id: true,
          businessName: true,
          latitude: true,
          longitude: true,
          offersDelivery: true,
          offersPickup: true,
          offersPlans: true,
          planMealPricePaise: true,
          planThali: true,
          planSlots: true,
          offerPercent: true,
          offerMaxPaise: true,
          offerMinOrderPaise: true,
          offerEndsAt: true,
          menus: {
            where: { isPublished: true },
            include: {
              items: { where: { isAvailable: true }, orderBy: { createdAt: "asc" } },
            },
          },
        },
      });

      res.json({
        ...fees,
        kitchens: kitchens
          // A kitchen in a paused area (e.g. just across a closed city's edge) can't take orders.
          .filter((kitchen) => checkPoint(areas, { latitude: kitchen.latitude!, longitude: kitchen.longitude! }).serviceable)
          // The bounding box only matches rows with coordinates.
          .map(({ latitude, longitude, menus, offersPlans, planMealPricePaise, planThali, planSlots, offerPercent, offerMaxPaise, offerMinOrderPaise, offerEndsAt, ...kitchen }) => ({
            ...kitchen,
            // The kitchen's running offer on the whole order, if any.
            offer: activeKitchenOffer({ offerPercent, offerMaxPaise, offerMinOrderPaise, offerEndsAt }),
            // What this kitchen's meal plans cost (null when it doesn't sell plans).
            plans: offersPlans
              ? {
                  thali: planThali,
                  slots: planSlots,
                  options: [quotePlan("weekly", planMealPricePaise), quotePlan("monthly", planMealPricePaise)],
                }
              : null,
            menus: menus.map((menu) => ({
              ...menu,
              items: menu.items.map((item) => withImageUrl({ ...item, offerPricePaise: validOfferPrice(item) }, mediaOrigin)),
            })),
            distanceMeters: distanceMeters(origin, { latitude: latitude!, longitude: longitude! }),
          }))
          .filter((kitchen) => kitchen.distanceMeters <= policy.serviceRadiusMeters)
          .sort((a, b) => a.distanceMeters - b.distanceMeters),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // ==========================================
  // Protected Customer Endpoints
  // ==========================================

  // 3. Addresses (PG / Hostel friendly)
  router.get("/addresses", requireAuth, requireCustomer, async (req, res) => {
    try {
      const addresses = await prisma.customerAddress.findMany({
        where: { userId: req.authUser!.id },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      });
      res.json(addresses);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/addresses", requireAuth, requireCustomer, async (req, res) => {
    try {
      const body = createAddressSchema.parse(req.body);
      const areaCheck = checkPoint(await loadAreas(), body);

      // If set as default, remove isDefault from previous addresses
      if (body.isDefault) {
        await prisma.customerAddress.updateMany({
          where: { userId: req.authUser!.id },
          data: { isDefault: false },
        });
      }

      const address = await prisma.customerAddress.create({
        data: {
          userId: req.authUser!.id,
          label: body.label,
          pgName: body.pgName?.trim() || null,
          roomFlat: body.roomFlat?.trim() || null,
          line1: body.line1.trim(),
          line2: body.line2?.trim() || null,
          landmark: body.landmark?.trim() || null,
          instructions: body.instructions?.trim() || null,
          latitude: body.latitude,
          longitude: body.longitude,
          serviceAreaId: areaCheck.area?.id ?? null,
          isDefault: body.isDefault,
        },
      });

      // The address is saved either way; the app warns when MealMate isn't running there yet.
      res.status(201).json({ ...address, serviceArea: areaCheck });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.delete("/addresses/:id", requireAuth, requireCustomer, async (req, res) => {
    try {
      const addressId = req.params.id as string;
      const address = await prisma.customerAddress.findFirst({
        where: { id: addressId, userId: req.authUser!.id },
      });
      if (!address) {
        throw new AppError(404, "Address not found", "NOT_FOUND");
      }
      const planUsingIt = await prisma.subscription.count({
        where: { addressId: address.id, status: { in: ["active", "paused"] } },
      });
      if (planUsingIt > 0) {
        throw new AppError(
          400,
          "Your meal plan is delivered to this address. Cancel the plan, or let it finish, before removing it.",
          "ADDRESS_IN_USE",
        );
      }

      await prisma.customerAddress.delete({
        where: { id: address.id },
      });

      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 4. Orders
  router.get("/orders", requireAuth, requireCustomer, async (req, res) => {
    try {
      await expireUnpaidOrders(req.authUser!.id);
      const orders = await prisma.order.findMany({
        where: { customerId: req.authUser!.id },
        include: {
          items: true,
          mealSlot: true,
          address: true,
          partner: { select: orderedKitchenSelect },
        },
        orderBy: { createdAt: "desc" },
      });
      res.json(orders);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/orders/:id", requireAuth, requireCustomer, async (req, res) => {
    try {
      const orderId = req.params.id as string;
      const order = await prisma.order.findFirst({
        where: { id: orderId, customerId: req.authUser!.id },
        include: {
          items: true,
          mealSlot: true,
          address: true,
          partner: { select: orderedKitchenSelect },
          statusHistory: {
            orderBy: { createdAt: "asc" },
          },
          payments: {
            orderBy: { createdAt: "desc" },
            select: {
              provider: true,
              providerRef: true,
              status: true,
              amountPaise: true,
              createdAt: true,
              updatedAt: true,
              refunds: { select: { amountPaise: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" } },
            },
          },
        },
      });

      if (!order) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
      }

      res.json({ ...order, cancellation: cancellationFor(order, refundablePaise(order.payments), await getOpsPolicy()) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/orders", requireAuth, requireCustomer, async (req, res) => {
    try {
      const body = placeOrderSchema.parse(req.body);
      const customerId = req.authUser!.id;
      if (!paymentProvider(config)) {
        throw new AppError(503, "Online payment is not set up yet, so orders can't be placed.", "PAYMENTS_UNAVAILABLE");
      }

      const [address, partner, mealSlot, policy] = await Promise.all([
        prisma.customerAddress.findFirst({ where: { id: body.addressId, userId: customerId } }),
        prisma.kitchenPartner.findFirst({ where: { id: body.partnerId, status: "approved" } }),
        prisma.mealSlot.findFirst({ where: { id: body.mealSlotId, isActive: true } }),
        getOpsPolicy(),
      ]);
      if (!address || address.latitude === null || address.longitude === null) {
        throw new AppError(400, "Choose an address with a map location", "INVALID_ADDRESS");
      }
      if (!partner || partner.latitude === null || partner.longitude === null) {
        throw new AppError(404, "Kitchen partner not found or not active", "PARTNER_NOT_FOUND");
      }
      if (!partner.isOpen) {
        throw new AppError(400, "This kitchen is closed right now. Please try another kitchen.", "KITCHEN_CLOSED");
      }
      if (!mealSlot) {
        throw new AppError(400, "This meal slot is not available", "INVALID_MEAL_SLOT");
      }

      const distance = distanceMeters(
        { latitude: address.latitude, longitude: address.longitude },
        { latitude: partner.latitude, longitude: partner.longitude },
      );
      if (distance > policy.serviceRadiusMeters) {
        throw new AppError(
          400,
          `This kitchen is ${distance} m away. You can order from kitchens within ${policy.serviceRadiusMeters} m.`,
          "OUT_OF_RANGE",
        );
      }
      const serviceAreaId = await assertServiceable(
        { latitude: address.latitude, longitude: address.longitude },
        { latitude: partner.latitude, longitude: partner.longitude },
      );
      if (!(body.fulfillment === "delivery" ? partner.offersDelivery : partner.offersPickup)) {
        throw new AppError(400, `This kitchen does not offer ${body.fulfillment}`, "FULFILLMENT_UNAVAILABLE");
      }

      // Fetch items and verify they belong to this partner
      const itemIds = body.items.map((i) => i.menuItemId);
      const menuItems = await prisma.menuItem.findMany({
        where: {
          id: { in: itemIds },
          isAvailable: true,
          menu: { partnerId: partner.id, isPublished: true },
        },
      });

      if (menuItems.length !== body.items.length) {
        throw new AppError(400, "One or more selected dishes are no longer available", "ITEMS_UNAVAILABLE");
      }

      const itemPriceMap = new Map(menuItems.map((m) => [m.id, m]));

      // Food subtotal at today's prices, with dish offers.
      let subtotalPaise = 0;
      const orderItemsData = body.items.map((reqItem) => {
        const item = itemPriceMap.get(reqItem.menuItemId)!;
        const price = dishPrice(item);
        subtotalPaise += price * reqItem.quantity;
        return {
          menuItemId: item.id,
          nameSnapshot: item.name,
          pricePaiseSnapshot: price,
          originalPricePaise: price < item.pricePaise ? item.pricePaise : null,
          quantity: reqItem.quantity,
        };
      });

      // The kitchen's offer comes off the food only, never the fees.
      const offer = activeKitchenOffer(partner);
      const discountPaise = kitchenDiscount(offer, subtotalPaise);
      const deliveryFeePaise = body.fulfillment === "delivery" ? policy.deliveryFeePaise : 0;
      const platformFeePaise = policy.platformFeePaise;
      const totalPaise = subtotalPaise - discountPaise + deliveryFeePaise + platformFeePaise;

      const deliveryDate = body.deliveryDate ? new Date(body.deliveryDate) : indiaToday();

      // Create order transaction
      const order = await prisma.$transaction(async (tx) => {
        const newOrder = await tx.order.create({
          data: {
            customerId,
            partnerId: partner.id,
            addressId: address.id,
            serviceAreaId,
            mealSlotId: mealSlot.id,
            // The kitchen sees it once it is paid (see POST /orders/:id/pay).
            status: "pending_payment",
            fulfillment: body.fulfillment,
            distanceMeters: distance,
            subtotalPaise,
            discountPaise,
            offerLabel: discountPaise > 0 ? offer!.label : null,
            deliveryFeePaise,
            platformFeePaise,
            totalPaise,
            deliveryDate,
            notes: body.notes?.trim() || null,
            items: {
              create: orderItemsData,
            },
            statusHistory: {
              create: {
                fromStatus: null,
                toStatus: "pending_payment",
                note: "Order confirmed by customer, waiting for payment",
              },
            },
          },
          include: {
            items: true,
            mealSlot: true,
            address: true,
            partner: { select: orderedKitchenSelect },
          },
        });

        return newOrder;
      });

      await writeAuditLog({
        actorId: customerId,
        action: "order.created",
        entityType: "order",
        entityId: order.id,
        metadata: { totalPaise, partnerId: partner.id },
        ip: req.ip,
      });

      res.status(201).json(order);
    } catch (error) {
      sendError(res, error);
    }
  });

  // Starts (or resumes) paying for an unpaid order: returns the checkout page to open in a browser.
  router.post("/orders/:id/pay", requireAuth, requireCustomer, async (req, res) => {
    try {
      const { returnUrl } = startPaymentSchema.parse(req.body);
      if (!isAllowedReturnUrl(returnUrl, config)) {
        throw new AppError(400, "Invalid return link", "INVALID_RETURN_URL");
      }
      const provider = paymentProvider(config);
      if (!provider) {
        throw new AppError(503, "Online payment is not set up yet.", "PAYMENTS_UNAVAILABLE");
      }
      const order = await prisma.order.findFirst({
        where: { id: req.params.id as string, customerId: req.authUser!.id },
        include: {
          payments: { orderBy: { createdAt: "desc" } },
          address: { select: { latitude: true, longitude: true } },
          partner: { select: { latitude: true, longitude: true } },
        },
      });
      if (!order) throw new AppError(404, "Order not found", "NOT_FOUND");
      if (order.payments.some((p) => p.status === "succeeded")) {
        throw new AppError(409, "This order is already paid.", "ALREADY_PAID");
      }
      if (!UNPAID_ORDER_STATUSES.includes(order.status)) {
        throw new AppError(409, "This order can't be paid any more. Please place it again.", "ORDER_NOT_PAYABLE");
      }
      if (Date.now() - order.createdAt.getTime() > PAYMENT_WINDOW_MS) {
        await expireUnpaidOrders(order.customerId);
        throw new AppError(409, "This order wasn't paid in time. Please place it again.", "ORDER_EXPIRED");
      }
      // The area may have been switched off since the order was placed.
      const { address: to, partner: from } = order;
      if (to?.latitude != null && to.longitude != null && from.latitude != null && from.longitude != null) {
        await assertServiceable({ latitude: to.latitude, longitude: to.longitude }, { latitude: from.latitude, longitude: from.longitude });
      }

      // One gateway order per MealMate order, reused for retries, so it can never be paid twice.
      let payment = order.payments.find((p) => p.provider === provider && p.status !== "refunded");
      if (!payment) {
        payment = await prisma.payment.create({
          data: { orderId: order.id, provider, amountPaise: order.totalPaise, currency: "INR" },
        });
      }
      if (order.status === "payment_failed" || payment.status === "failed") {
        // Trying again after a failed attempt.
        const retry = payment;
        await prisma.$transaction(async (tx) => {
          await tx.payment.updateMany({ where: { id: retry.id, status: "failed" }, data: { status: "created" } });
          const reopened = await tx.order.updateMany({
            where: { id: order.id, status: "payment_failed" },
            data: { status: "pending_payment" },
          });
          if (reopened.count > 0) {
            await tx.orderStatusHistory.create({
              data: { orderId: order.id, fromStatus: "payment_failed", toStatus: "pending_payment", note: "Trying payment again" },
            });
          }
        });
      }
      if (provider === "razorpay" && !payment.providerOrderId) {
        const providerOrderId = await createRazorpayOrder(config, {
          amountPaise: payment.amountPaise,
          receipt: order.id,
          orderId: order.id,
        });
        payment = await prisma.payment.update({ where: { id: payment.id }, data: { providerOrderId } });
      }

      const token = await signCheckoutToken(payment.id, returnUrl, config.JWT_SECRET);
      res.json({ paymentId: payment.id, provider, checkoutPath: `/payments/checkout/${token}` });
    } catch (error) {
      sendError(res, error);
    }
  });

  // Where an order's payment stands. Asks the gateway when the result hasn't arrived yet
  // (e.g. the customer closed the payment page right after paying).
  router.get("/orders/:id/payment", requireAuth, requireCustomer, async (req, res) => {
    try {
      const where = { id: req.params.id as string, customerId: req.authUser!.id };
      const order = await prisma.order.findFirst({
        where,
        include: { payments: { orderBy: { createdAt: "desc" }, take: 1 } },
      });
      if (!order) throw new AppError(404, "Order not found", "NOT_FOUND");
      const [payment] = order.payments;
      if (payment && UNPAID_ORDER_STATUSES.includes(order.status)) {
        await reconcilePayment(config, payment).catch((err) => console.error("Payment status check failed", err));
      }
      const fresh = await prisma.order.findFirst({
        where,
        select: {
          status: true,
          totalPaise: true,
          payments: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, provider: true } },
        },
      });
      res.json({
        orderStatus: fresh!.status,
        paymentStatus: fresh!.payments[0]?.status ?? null,
        totalPaise: fresh!.totalPaise,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // Cancel an order, as the cancellation policy allows (see lib/cancellation.ts). Paid orders are
  // refunded in full to the original payment method straight away.
  router.post("/orders/:id/cancel", requireAuth, requireCustomer, async (req, res) => {
    try {
      const { reason } = cancelOrderSchema.parse(req.body ?? {});
      const customerId = req.authUser!.id;
      const order = await prisma.order.findFirst({
        where: { id: req.params.id as string, customerId },
        include: { mealSlot: true, payments: { include: { refunds: true } } },
      });
      if (!order) throw new AppError(404, "Order not found", "NOT_FOUND");
      const cancellation = cancellationFor(order, refundablePaise(order.payments), await getOpsPolicy());
      if (!cancellation.allowed) {
        throw new AppError(409, cancellation.reason ?? "This order can't be cancelled.", "ORDER_NOT_CANCELLABLE");
      }
      const note = `Cancelled by customer${reason ? `: ${reason}` : ""}`;

      const refund = await prisma.$transaction(async (tx) => {
        const cancelled = await tx.order.updateMany({
          where: { id: order.id, status: order.status },
          data: { status: "cancelled" },
        });
        if (cancelled.count === 0) throw new AppError(409, "This order just changed. Pull to refresh.", "ORDER_CHANGED");
        await tx.orderStatusHistory.create({
          data: { orderId: order.id, fromStatus: order.status, toStatus: "cancelled", note, actorId: customerId },
        });
        return openCancellationRefunds(tx, order.id, note, {
          note: "Approved automatically: cancelled within the cancellation policy",
        });
      });

      await writeAuditLog({
        actorId: customerId,
        action: "order.cancelled_by_customer",
        entityType: "order",
        entityId: order.id,
        metadata: { from: order.status, reason: reason ?? null, refundPaise: refund.amountPaise },
        ip: req.ip,
      });

      if (!UNPAID_ORDER_STATUSES.includes(order.status)) void notifyKitchenCancelled(order.id, note);
      res.json({
        success: true,
        refund: refund.refundIds.length
          ? { amountPaise: refund.amountPaise, status: await issueRefunds(config, refund.refundIds, "customer_cancellation") }
          : null,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 5. Account deletion (required by the app stores). Customers with order, subscription,
  // ticket or review history keep those records, so the account is deactivated and
  // personal data (profile, addresses) erased instead of the row being removed.
  router.delete("/account", requireAuth, requireRoles("customer"), async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const activeOrderCount = await prisma.order.count({
        where: { customerId: userId, status: { in: ACTIVE_ORDER_STATUSES } },
      });
      if (activeOrderCount > 0) {
        throw new AppError(400, "Wait for your orders in progress to finish before deleting your account.", "ACTIVE_ORDERS");
      }

      // Password reset requests hold the name and email, are not history, and would block deleting the user.
      await prisma.supportTicket.deleteMany({ where: { requesterId: userId, subject: RESET_TICKET_SUBJECT.customer } });
      await prisma.otpCode.deleteMany({ where: { purpose: "password_reset", target: userId } });
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { _count: { select: { orders: true, subscriptions: true, supportTickets: true, reviews: true } } },
      });

      const hasHistory = Object.values(user._count).some((count) => count > 0);
      if (hasHistory) {
        await prisma.$transaction([
          prisma.customerAddress.deleteMany({ where: { userId } }),
          // Kitchens stop cooking plan meals for the account.
          prisma.subscriptionMeal.deleteMany({ where: { subscription: { customerId: userId }, status: "scheduled" } }),
          prisma.subscription.updateMany({
            where: { customerId: userId, status: { in: ["pending_payment", "active", "paused"] } },
            data: { status: "cancelled" },
          }),
          // The phones stop getting notifications for the erased account.
          prisma.pushDevice.deleteMany({ where: { userId } }),
          prisma.user.update({ where: { id: userId }, data: ERASED_USER }),
        ]);
      } else {
        await prisma.user.delete({ where: { id: userId } });
      }

      await writeAuditLog({
        actorId: hasHistory ? userId : null,
        action: "customer.account_deleted",
        entityType: "user",
        entityId: userId,
        metadata: { erased: hasHistory ? "personal_data" : "account" },
        ip: req.ip,
      });

      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 6. Meal plans (see ./plans.ts). /subscriptions below is kept for app versions before plans were paid.
  router.use("/plans", requireAuth, requireCustomer, createCustomerPlansRouter(config));

  // Subscriptions (Weekly / Monthly Plans), as older app versions use them
  router.get("/subscriptions", requireAuth, requireCustomer, async (req, res) => {
    try {
      const subs = await prisma.subscription.findMany({
        where: { customerId: req.authUser!.id },
        orderBy: { createdAt: "desc" },
      });
      res.json(subs);
    } catch (error) {
      sendError(res, error);
    }
  });

  // Older app versions started plans here without paying, and kitchens never saw them. Plans are now
  // bought with POST /plans; those versions get a message to update.
  router.post("/subscriptions", requireAuth, requireCustomer, async (_req, res) => {
    sendError(
      res,
      new AppError(410, "Meal plans have a new home. Please update the MealMate app to buy a plan.", "APP_UPDATE_REQUIRED"),
    );
  });

  // 7. Account info pages (content edited by admins) and support tickets.
  // The content is public: the privacy policy page shows the support contact from it.
  router.get("/content", async (_req, res) => {
    try {
      const [content, policy] = await Promise.all([getCustomerContent(), getOpsPolicy()]);
      res.json({
        ...content,
        policy: {
          cancellationCutoffMinutes: policy.cancellationCutoffMinutes,
          refundWindowHours: policy.refundWindowHours,
        },
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/support/tickets", requireAuth, requireCustomer, async (req, res) => {
    try {
      const tickets = await prisma.supportTicket.findMany({
        where: { requesterId: req.authUser!.id },
        select: {
          id: true,
          subject: true,
          body: true,
          status: true,
          orderId: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      res.json(tickets);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/support/tickets", requireAuth, requireCustomer, async (req, res) => {
    try {
      const body = createTicketSchema.parse(req.body);
      const customerId = req.authUser!.id;

      if (body.orderId) {
        const order = await prisma.order.findFirst({
          where: { id: body.orderId, customerId },
          select: { id: true },
        });
        if (!order) {
          throw new AppError(404, "Order not found", "NOT_FOUND");
        }
      }

      const openCount = await prisma.supportTicket.count({
        where: { requesterId: customerId, status: { in: ["open", "in_progress"] } },
      });
      if (openCount >= MAX_OPEN_TICKETS) {
        throw new AppError(
          429,
          `You already have ${MAX_OPEN_TICKETS} open tickets. Please wait for our team to respond.`,
          "TOO_MANY_OPEN_TICKETS",
        );
      }

      const ticket = await prisma.supportTicket.create({
        data: {
          requesterId: customerId,
          subject: body.subject,
          body: body.body,
          orderId: body.orderId,
        },
        select: {
          id: true,
          subject: true,
          body: true,
          status: true,
          orderId: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await writeAuditLog({
        actorId: customerId,
        action: "support_ticket.create",
        entityType: "support_ticket",
        entityId: ticket.id,
        ip: req.ip,
      });

      res.status(201).json(ticket);
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
