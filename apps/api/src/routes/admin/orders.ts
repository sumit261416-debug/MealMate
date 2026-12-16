import { OrderStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { writeAuditLog } from "../../lib/audit.js";
import { sendError, AppError } from "../../lib/errors.js";
import {
  allowedAdminTransitions,
  canAdminTransition,
} from "../../lib/order-transitions.js";
import { notifyKitchenCancelled, notifyNewOrder, notifyOrderStatus } from "../../lib/notifications.js";
import { KITCHEN_HIDDEN_STATUSES, issueRefunds, openCancellationRefunds } from "../../lib/payments.js";
import { prisma } from "../../lib/prisma.js";

export const listSchema = z.object({
  q: z.string().max(100).optional(),
  status: z.nativeEnum(OrderStatus).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const statusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
  note: z.string().max(500).optional(),
});

export function createOrdersRouter(config: AppConfig): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const query = listSchema.parse(req.query);
      const where = {
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? {
              OR: [
                { id: { contains: query.q } },
                {
                  customer: {
                    email: { contains: query.q, mode: "insensitive" as const },
                  },
                },
                {
                  partner: {
                    businessName: {
                      contains: query.q,
                      mode: "insensitive" as const,
                    },
                  },
                },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.order.count({ where }),
        prisma.order.findMany({
          where,
          select: {
            id: true,
            status: true,
            totalPaise: true,
            deliveryDate: true,
            createdAt: true,
            customer: {
              select: { id: true, email: true, fullName: true, phone: true },
            },
            partner: { select: { id: true, businessName: true } },
            mealSlot: { select: { code: true, displayName: true } },
            serviceArea: { select: { name: true, code: true } },
          },
          orderBy: { createdAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);

      res.json({ page: query.page, pageSize: query.pageSize, total, items });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/:id", async (req, res) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: {
          customer: {
            select: { id: true, email: true, fullName: true, phone: true },
          },
          partner: { select: { id: true, businessName: true, status: true } },
          address: true,
          mealSlot: true,
          serviceArea: true,
          items: true,
          statusHistory: { orderBy: { createdAt: "asc" } },
          payments: {
            select: {
              id: true,
              status: true,
              amountPaise: true,
              currency: true,
              provider: true,
              providerRef: true,
              createdAt: true,
              refunds: {
                select: { id: true, status: true, amountPaise: true, decisionNote: true, createdAt: true },
                orderBy: { createdAt: "asc" },
              },
            },
          },
          deliveryTask: true,
        },
      });
      if (!order) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
      }
      res.json({
        ...order,
        allowedTransitions: allowedAdminTransitions(order.status),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/:id/status", async (req, res) => {
    try {
      const body = statusSchema.parse(req.body);
      const existing = await prisma.order.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
      }
      if (!canAdminTransition(existing.status, body.status)) {
        throw new AppError(
          400,
          `Cannot move order from ${existing.status} to ${body.status}`,
          "INVALID_TRANSITION",
        );
      }

      const cancelling = body.status === "cancelled";
      // The customer sees the note on a cancelled order.
      const note = body.note?.trim() || (cancelling ? "Cancelled by MealMate support" : "admin override");
      const { updated, refund } = await prisma.$transaction(async (tx) => {
        const moved = await tx.order.updateMany({
          where: { id: existing.id, status: existing.status },
          data: { status: body.status },
        });
        if (moved.count === 0) {
          throw new AppError(409, "This order just changed. Reload it and try again.", "ORDER_CHANGED");
        }
        await tx.orderStatusHistory.create({
          data: {
            orderId: existing.id,
            fromStatus: existing.status,
            toStatus: body.status,
            note,
            actorId: req.authUser!.id,
          },
        });
        // Cancelling a paid order gives the customer their money back.
        const refund = cancelling
          ? await openCancellationRefunds(tx, existing.id, note, {
              note: "Approved automatically: order cancelled by an admin",
              decidedById: req.authUser!.id,
            })
          : { refundIds: [], amountPaise: 0 };
        const updated = await tx.order.findUniqueOrThrow({ where: { id: existing.id } });
        return { updated, refund };
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "order.status_override",
        entityType: "order",
        entityId: updated.id,
        metadata: { from: existing.status, to: body.status, ...(refund.refundIds.length ? { refundPaise: refund.amountPaise } : {}) },
        ip: req.ip,
      });

      // Sent through the gateway now; a refund it doesn't take stays approved on the Refunds page.
      const refundStatus = refund.refundIds.length
        ? await issueRefunds(config, refund.refundIds, "admin_cancellation")
        : null;

      void notifyOrderStatus(updated.id, cancelling ? { note, refundPaise: refund.amountPaise } : {});
      if (body.status === "placed") void notifyNewOrder(updated.id);
      // The kitchen only hears about orders it had: paid ones.
      if (cancelling && !KITCHEN_HIDDEN_STATUSES.includes(existing.status)) void notifyKitchenCancelled(updated.id, note);

      res.json({
        ...updated,
        allowedTransitions: allowedAdminTransitions(updated.status),
        refund: refundStatus ? { amountPaise: refund.amountPaise, status: refundStatus } : null,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
