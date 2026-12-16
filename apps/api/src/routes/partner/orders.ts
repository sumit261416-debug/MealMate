import { MealSlotCode, OrderStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { allowedKitchenTransitions } from "../../lib/order-transitions.js";
import { notifyOrderStatus } from "../../lib/notifications.js";
import { KITCHEN_HIDDEN_STATUSES, UNPAID_ORDER_STATUSES } from "../../lib/payments.js";
import { prisma } from "../../lib/prisma.js";

export const listSchema = z.object({
  // Comma-separated, e.g. "placed,accepted,preparing,ready" for the live queue.
  status: z
    .string()
    .transform((value) => value.split(","))
    .pipe(z.array(z.nativeEnum(OrderStatus)))
    .optional(),
  slot: z.nativeEnum(MealSlotCode).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const statusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
  note: z.string().max(250).optional(),
});

/**
 * Orders the kitchen ever received. Unpaid orders stay with the customer until the payment is confirmed,
 * and the ones cancelled or expired before payment never reach the kitchen at all.
 */
const kitchenVisible = {
  status: { notIn: KITCHEN_HIDDEN_STATUSES },
  NOT: {
    status: "cancelled" as const,
    statusHistory: { some: { toStatus: "cancelled" as const, fromStatus: { in: UNPAID_ORDER_STATUSES } } },
  },
};

/** Who cancelled the order and why, from its history, so the kitchen knows not to cook it. */
const cancellationEntry = {
  where: { toStatus: "cancelled" as const },
  select: { note: true, createdAt: true },
  orderBy: { createdAt: "desc" as const },
  take: 1,
};

export function createPartnerOrdersRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const query = listSchema.parse(req.query);

      const where = {
        partnerId,
        ...kitchenVisible,
        status: { notIn: KITCHEN_HIDDEN_STATUSES, ...(query.status ? { in: query.status } : {}) },
        ...(query.slot ? { mealSlot: { code: query.slot } } : {}),
      };

      const [total, items] = await Promise.all([
        prisma.order.count({ where }),
        prisma.order.findMany({
          where,
          include: {
            items: true,
            statusHistory: cancellationEntry,
            mealSlot: { select: { code: true, displayName: true } },
            address: {
              select: {
                label: true,
                pgName: true,
                roomFlat: true,
                line1: true,
                landmark: true,
                instructions: true,
                latitude: true,
                longitude: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);

      const formatted = items.map(({ statusHistory, ...o }) => ({
        ...o,
        cancellation: o.status === "cancelled" ? (statusHistory[0] ?? null) : null,
        allowedTransitions: allowedKitchenTransitions(o),
      }));

      res.json({
        page: query.page,
        pageSize: query.pageSize,
        total,
        items: formatted,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/:id", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const order = await prisma.order.findFirst({
        where: { id: req.params.id, partnerId, ...kitchenVisible },
        include: {
          items: true,
          mealSlot: true,
          address: true,
          statusHistory: { orderBy: { createdAt: "asc" } },
        },
      });

      if (!order) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
      }

      res.json({
        ...order,
        allowedTransitions: allowedKitchenTransitions(order),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/:id/status", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const body = statusSchema.parse(req.body);

      const existing = await prisma.order.findFirst({
        where: { id: req.params.id, partnerId, ...kitchenVisible },
      });

      if (!existing) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
      }
      if (existing.status === "cancelled") {
        throw new AppError(409, "This order was cancelled. Don't prepare it.", "ORDER_CANCELLED");
      }

      const allowed = allowedKitchenTransitions(existing);
      if (!allowed.includes(body.status)) {
        throw new AppError(
          400,
          `Kitchen cannot transition order from '${existing.status}' to '${body.status}'. Allowed: ${allowed.join(", ") || "none"}`,
          "INVALID_KITCHEN_TRANSITION",
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        // Only if nobody changed it meanwhile: the customer may have just cancelled it.
        const moved = await tx.order.updateMany({
          where: { id: existing.id, status: existing.status },
          data: { status: body.status },
        });
        if (moved.count === 0) {
          const now = await tx.order.findUnique({ where: { id: existing.id }, select: { status: true } });
          throw now?.status === "cancelled"
            ? new AppError(409, "The customer just cancelled this order. Don't prepare it.", "ORDER_CANCELLED")
            : new AppError(409, "This order just changed. Pull to refresh.", "ORDER_CHANGED");
        }
        const order = await tx.order.findUniqueOrThrow({ where: { id: existing.id } });

        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: existing.status,
            toStatus: body.status,
            note: body.note?.trim() || `Kitchen ${body.status}`,
            actorId: req.authUser!.id,
          },
        });

        return order;
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: `partner.order.${body.status}`,
        entityType: "order",
        entityId: updated.id,
        metadata: {
          partnerId,
          from: existing.status,
          to: updated.status,
        },
        ip: req.ip,
      });

      void notifyOrderStatus(updated.id);
      res.json({
        ...updated,
        allowedTransitions: allowedKitchenTransitions(updated),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
