import { OrderStatus, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { notifyOrderStatus } from "../../lib/notifications.js";
import { prisma } from "../../lib/prisma.js";

const DELIVERY_STATUSES = ["unassigned", "assigned", "picked_up", "delivered", "failed"] as const;
type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** Rider task flow. `assigned` → `assigned` is a reassignment to another rider. */
const DELIVERY_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  unassigned: ["assigned"],
  assigned: ["assigned", "picked_up", "failed", "unassigned"],
  picked_up: ["delivered", "failed"],
  failed: ["assigned", "unassigned"],
  delivered: [],
};

const NEEDS_RIDER: DeliveryStatus[] = ["assigned", "picked_up", "delivered"];

/** Orders a rider can still be sent for. */
const DELIVERABLE_ORDER_STATUSES: OrderStatus[] = [
  "placed",
  "accepted",
  "preparing",
  "ready",
  "out_for_delivery",
];

const allowedStatuses = (status: string): DeliveryStatus[] =>
  DELIVERY_TRANSITIONS[status as DeliveryStatus] ?? [];

export const listSchema = z.object({
  status: z.enum(DELIVERY_STATUSES).optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const updateSchema = z.object({
  assigneeName: z.string().trim().min(2).max(120).optional(),
  status: z.enum(DELIVERY_STATUSES).optional(),
  podNote: z.string().trim().max(500).optional(),
});

export const createSchema = z.object({
  orderId: z.string().cuid(),
  assigneeName: z.string().trim().min(2).max(120).optional(),
});

/**
 * Keeps the order in step with its rider: picked up → out for delivery, delivered → delivered.
 * Only moves orders forward from the states a rider can act on; anything else is left alone.
 */
async function syncOrderWithRider(
  tx: Prisma.TransactionClient,
  orderId: string,
  delivery: DeliveryStatus,
  actorId: string,
): Promise<OrderStatus | null> {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
  if (!order) return null;

  const steps: OrderStatus[] =
    delivery === "picked_up" && order.status === "ready"
      ? ["out_for_delivery"]
      : delivery === "delivered" && order.status === "ready"
        ? ["out_for_delivery", "delivered"]
        : delivery === "delivered" && order.status === "out_for_delivery"
          ? ["delivered"]
          : [];
  if (steps.length === 0) return null;

  let from = order.status;
  for (const to of steps) {
    await tx.orderStatusHistory.create({
      data: { orderId, fromStatus: from, toStatus: to, note: `Rider ${delivery.replace("_", " ")}`, actorId },
    });
    from = to;
  }
  await tx.order.update({ where: { id: orderId }, data: { status: from } });
  return from;
}

export function createDeliveriesRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const query = listSchema.parse(req.query);
      const where = {
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? {
              OR: [
                { assigneeName: { contains: query.q, mode: "insensitive" as const } },
                { orderId: { contains: query.q } },
                {
                  order: {
                    partner: {
                      businessName: {
                        contains: query.q,
                        mode: "insensitive" as const,
                      },
                    },
                  },
                },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.deliveryTask.count({ where }),
        prisma.deliveryTask.findMany({
          where,
          include: {
            order: {
              select: {
                id: true,
                status: true,
                totalPaise: true,
                deliveryDate: true,
                customer: {
                  select: { fullName: true, phone: true, email: true },
                },
                partner: { select: { businessName: true } },
                mealSlot: { select: { displayName: true, code: true } },
                address: {
                  select: {
                    line1: true,
                    pgName: true,
                    roomFlat: true,
                    landmark: true,
                  },
                },
              },
            },
          },
          orderBy: { updatedAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);

      res.json({
        page: query.page,
        pageSize: query.pageSize,
        total,
        items: items.map((task) => ({ ...task, allowedStatuses: allowedStatuses(task.status) })),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/", async (req, res) => {
    try {
      const body = createSchema.parse(req.body);
      const order = await prisma.order.findUnique({ where: { id: body.orderId } });
      if (!order) {
        throw new AppError(404, "Order not found", "NOT_FOUND");
      }
      if (order.fulfillment !== "delivery") {
        throw new AppError(400, "This is a self-pickup order; it has no delivery", "INVALID_STATE");
      }
      if (!DELIVERABLE_ORDER_STATUSES.includes(order.status)) {
        throw new AppError(400, `A ${order.status} order cannot be sent for delivery`, "INVALID_STATE");
      }

      const existing = await prisma.deliveryTask.findUnique({
        where: { orderId: body.orderId },
      });
      if (existing) {
        throw new AppError(409, "Delivery task already exists", "CONFLICT");
      }

      const created = await prisma.deliveryTask.create({
        data: {
          orderId: body.orderId,
          assigneeName: body.assigneeName ?? null,
          status: body.assigneeName ? "assigned" : "unassigned",
        },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "delivery.create",
        entityType: "delivery_task",
        entityId: created.id,
        metadata: { orderId: body.orderId, assigneeName: created.assigneeName },
        ip: req.ip,
      });

      res.status(201).json({ ...created, allowedStatuses: allowedStatuses(created.status) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/:id", async (req, res) => {
    try {
      const body = updateSchema.parse(req.body);
      const existing = await prisma.deliveryTask.findUnique({
        where: { id: req.params.id },
      });
      if (!existing) {
        throw new AppError(404, "Delivery task not found", "NOT_FOUND");
      }

      // A rider name on its own means "assign / reassign".
      const next = body.status ?? (body.assigneeName ? "assigned" : undefined);
      if (!next) {
        throw new AppError(400, "Send a status or a rider name", "VALIDATION_ERROR");
      }
      if (!allowedStatuses(existing.status).includes(next)) {
        throw new AppError(
          400,
          `Cannot move a delivery from ${existing.status} to ${next}`,
          "INVALID_TRANSITION",
        );
      }

      const assigneeName = next === "unassigned" ? null : (body.assigneeName ?? existing.assigneeName);
      if (NEEDS_RIDER.includes(next) && !assigneeName) {
        throw new AppError(400, "Assign a rider first", "VALIDATION_ERROR");
      }

      const actorId = req.authUser!.id;
      const { updated, orderStatus } = await prisma.$transaction(async (tx) => {
        const task = await tx.deliveryTask.update({
          where: { id: existing.id },
          data: {
            assigneeName,
            status: next,
            ...(body.podNote !== undefined ? { podNote: body.podNote || null } : {}),
          },
        });
        return { updated: task, orderStatus: await syncOrderWithRider(tx, task.orderId, next, actorId) };
      });

      await writeAuditLog({
        actorId,
        action: next === existing.status ? "delivery.reassign" : `delivery.${next}`,
        entityType: "delivery_task",
        entityId: updated.id,
        metadata: {
          from: existing.status,
          to: next,
          assigneeName: updated.assigneeName,
          ...(orderStatus ? { orderStatus } : {}),
        },
        ip: req.ip,
      });

      if (orderStatus) void notifyOrderStatus(updated.orderId);
      res.json({ ...updated, allowedStatuses: allowedStatuses(updated.status), orderStatus });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
