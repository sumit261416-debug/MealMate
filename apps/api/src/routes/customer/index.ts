import { FulfillmentType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { ACTIVE_ORDER_STATUSES, ERASED_USER } from "../../lib/account.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { boundingBox, distanceMeters, pointSchema } from "../../lib/geo.js";
import { getCustomerContent } from "../../lib/customer-content.js";
import { getOpsPolicy } from "../../lib/ops-policy.js";
import { prisma } from "../../lib/prisma.js";
import { createRequireAuth, requireRoles } from "../../middleware/auth.js";

/** Kitchen details a customer sees once they have ordered (needed for pickup). */
const orderedKitchenSelect = {
  id: true,
  businessName: true,
  contactPhone: true,
  address: true,
  latitude: true,
  longitude: true,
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
      const policy = await getOpsPolicy();

      const kitchens = await prisma.kitchenPartner.findMany({
        where: { status: "approved", isOpen: true, ...boundingBox(origin, policy.serviceRadiusMeters) },
        select: {
          id: true,
          businessName: true,
          latitude: true,
          longitude: true,
          offersDelivery: true,
          offersPickup: true,
          menus: {
            where: { isPublished: true },
            include: {
              items: { where: { isAvailable: true }, orderBy: { createdAt: "asc" } },
            },
          },
        },
      });

      res.json({
        radiusMeters: policy.serviceRadiusMeters,
        deliveryFeePaise: policy.deliveryFeePaise,
        platformFeePaise: policy.platformFeePaise,
        kitchens: kitchens
          // The bounding box only matches rows with coordinates.
          .map(({ latitude, longitude, ...kitchen }) => ({
            ...kitchen,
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
          isDefault: body.isDefault,
        },
      });

      res.status(201).json(address);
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
        },
      });

      if (!order) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
      }

      res.json(order);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/orders", requireAuth, requireCustomer, async (req, res) => {
    try {
      const body = placeOrderSchema.parse(req.body);
      const customerId = req.authUser!.id;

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

      // Calculate subtotal
      let subtotalPaise = 0;
      const orderItemsData = body.items.map((reqItem) => {
        const item = itemPriceMap.get(reqItem.menuItemId)!;
        const linePricePaise = item.pricePaise * reqItem.quantity;
        subtotalPaise += linePricePaise;
        return {
          menuItemId: item.id,
          nameSnapshot: item.name,
          pricePaiseSnapshot: item.pricePaise,
          quantity: reqItem.quantity,
        };
      });

      const deliveryFeePaise = body.fulfillment === "delivery" ? policy.deliveryFeePaise : 0;
      const platformFeePaise = policy.platformFeePaise;
      const totalPaise = subtotalPaise + deliveryFeePaise + platformFeePaise;

      const deliveryDate = body.deliveryDate ? new Date(body.deliveryDate) : new Date();

      // Create order transaction
      const order = await prisma.$transaction(async (tx) => {
        const newOrder = await tx.order.create({
          data: {
            customerId,
            partnerId: partner.id,
            addressId: address.id,
            mealSlotId: mealSlot.id,
            status: "placed",
            fulfillment: body.fulfillment,
            distanceMeters: distance,
            subtotalPaise,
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
                toStatus: "placed",
                note: "Order confirmed by customer",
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

  // 5. Account deletion (required by the app stores). Customers with order, subscription,
  // ticket or review history keep those records, so the account is deactivated and
  // personal data (profile, addresses) erased instead of the row being removed.
  router.delete("/account", requireAuth, requireRoles("customer"), async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const [activeOrderCount, user] = await Promise.all([
        prisma.order.count({ where: { customerId: userId, status: { in: ACTIVE_ORDER_STATUSES } } }),
        prisma.user.findUniqueOrThrow({
          where: { id: userId },
          select: { _count: { select: { orders: true, subscriptions: true, supportTickets: true, reviews: true } } },
        }),
      ]);
      if (activeOrderCount > 0) {
        throw new AppError(400, "Wait for your orders in progress to finish before deleting your account.", "ACTIVE_ORDERS");
      }

      const hasHistory = Object.values(user._count).some((count) => count > 0);
      if (hasHistory) {
        await prisma.$transaction([
          prisma.customerAddress.deleteMany({ where: { userId } }),
          prisma.subscription.updateMany({
            where: { customerId: userId, status: { in: ["pending_payment", "active", "paused"] } },
            data: { status: "cancelled" },
          }),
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

  // 6. Subscriptions (Weekly / Monthly Plans)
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

  router.post("/subscriptions", requireAuth, requireCustomer, async (req, res) => {
    try {
      const body = createSubscriptionSchema.parse(req.body);
      const customerId = req.authUser!.id;

      const partner = await prisma.kitchenPartner.findFirst({
        where: { id: body.partnerId, status: "approved" },
      });
      if (!partner) {
        throw new AppError(404, "Kitchen partner not found", "PARTNER_NOT_FOUND");
      }

      const totalMeals = body.planType === "weekly" ? 7 : 30;
      const pricePerMealPaise = 9900; // ₹99
      const totalPaise = totalMeals * pricePerMealPaise;

      const startDate = new Date(body.startDate);
      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + (body.planType === "weekly" ? 7 : 30));

      const sub = await prisma.subscription.create({
        data: {
          customerId,
          partnerId: partner.id,
          status: "active",
          startDate,
          endDate,
          mealsTotal: totalMeals,
          mealsRemaining: totalMeals,
          pricePaise: totalPaise,
        },
      });

      await writeAuditLog({
        actorId: customerId,
        action: "subscription.created",
        entityType: "subscription",
        entityId: sub.id,
        metadata: { totalMeals, planType: body.planType },
        ip: req.ip,
      });

      res.status(201).json(sub);
    } catch (error) {
      sendError(res, error);
    }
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
