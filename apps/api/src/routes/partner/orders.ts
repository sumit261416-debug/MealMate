import { MealSlotCode, OrderStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { allowedKitchenTransitions } from "../../lib/order-transitions.js";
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

export function createPartnerOrdersRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const query = listSchema.parse(req.query);

      const where = {
        partnerId,
        ...(query.status ? { status: { in: query.status } } : {}),
        ...(query.slot ? { mealSlot: { code: query.slot } } : {}),
      };

      const [total, items] = await Promise.all([
        prisma.order.count({ where }),
        prisma.order.findMany({
          where,
          include: {
            items: true,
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

      const formatted = items.map((o) => ({
        ...o,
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
        where: { id: req.params.id, partnerId },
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
        where: { id: req.params.id, partnerId },
      });

      if (!existing) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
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
        const order = await tx.order.update({
          where: { id: existing.id },
          data: { status: body.status },
        });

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
