import { RefundStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { notifyRefundSent } from "../../lib/notifications.js";
import { issueRefund, syncPaymentWithRefunds } from "../../lib/payments.js";
import { prisma } from "../../lib/prisma.js";

export const listSchema = z.object({
  status: z.nativeEnum(RefundStatus).optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const decideSchema = z.object({
  decision: z.enum(["approved", "rejected", "processed"]),
  decisionNote: z.string().max(500).optional(),
});

export function createRefundsRouter(config: AppConfig): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const query = listSchema.parse(req.query);
      const where = {
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? {
              OR: [
                { orderId: { contains: query.q } },
                { reason: { contains: query.q, mode: "insensitive" as const } },
                { id: { contains: query.q } },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.refund.count({ where }),
        prisma.refund.findMany({
          where,
          include: {
            payment: {
              select: {
                id: true,
                amountPaise: true,
                status: true,
                provider: true,
                providerRef: true,
                order: {
                  select: {
                    id: true,
                    status: true,
                    totalPaise: true,
                    customer: {
                      select: { id: true, email: true, fullName: true },
                    },
                  },
                },
              },
            },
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

  router.patch("/:id/decision", async (req, res) => {
    try {
      const body = decideSchema.parse(req.body);
      const refund = await prisma.refund.findUnique({
        where: { id: req.params.id },
        include: { payment: true },
      });
      if (!refund) {
        throw new AppError(404, "Refund not found", "NOT_FOUND");
      }

      if (body.decision === "approved" && refund.status !== "requested") {
        throw new AppError(400, "Only requested refunds can be approved", "INVALID_STATE");
      }
      if (body.decision === "rejected" && refund.status !== "requested") {
        throw new AppError(400, "Only requested refunds can be rejected", "INVALID_STATE");
      }
      if (
        body.decision === "processed" &&
        refund.status !== "approved" &&
        refund.status !== "requested"
      ) {
        throw new AppError(
          400,
          "Only approved/requested refunds can be marked processed",
          "INVALID_STATE",
        );
      }
      if (body.decision === "rejected" && !body.decisionNote?.trim()) {
        throw new AppError(400, "Rejection note is required", "VALIDATION_ERROR");
      }
      if (body.decision !== "rejected") {
        const others = await prisma.refund.aggregate({
          where: { paymentId: refund.paymentId, id: { not: refund.id }, status: { in: ["approved", "processed"] } },
          _sum: { amountPaise: true },
        });
        const left = refund.payment.amountPaise - (others._sum.amountPaise ?? 0);
        if (refund.amountPaise > left) {
          throw new AppError(
            400,
            `This would refund more than the customer paid: only ₹${(Math.max(0, left) / 100).toFixed(2)} of this payment is left to refund.`,
            "REFUND_TOO_LARGE",
          );
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        // Only if nobody decided it meanwhile, so one refund is never sent twice.
        const decided = await tx.refund.updateMany({
          where: { id: refund.id, status: refund.status },
          data: {
            status: body.decision,
            decisionNote: body.decisionNote?.trim() || null,
            decidedById: req.authUser!.id,
            decidedAt: new Date(),
          },
        });
        if (decided.count === 0) {
          throw new AppError(409, "Someone else just decided this refund. Refresh the list.", "REFUND_CHANGED");
        }

        await syncPaymentWithRefunds(tx, refund.paymentId);

        return tx.refund.findUniqueOrThrow({ where: { id: refund.id } });
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: `refund.${body.decision}`,
        entityType: "refund",
        entityId: updated.id,
        metadata: {
          from: refund.status,
          to: updated.status,
          amountPaise: refund.amountPaise,
        },
        ip: req.ip,
      });

      if (body.decision === "approved") {
        // Approving sends the money back through the gateway right away when it can.
        if ((await issueRefund(config, updated.id, "admin_approval")) === "processed") void notifyRefundSent(updated.id);
        res.json(await prisma.refund.findUniqueOrThrow({ where: { id: updated.id } }));
        return;
      }
      if (body.decision === "processed") void notifyRefundSent(updated.id);
      res.json(updated);
    } catch (error) {
      sendError(res, error);
    }
  });

  /** Tries the gateway again for an approved refund it didn't take the first time. */
  router.post("/:id/send", async (req, res) => {
    try {
      const refund = await prisma.refund.findUnique({
        where: { id: req.params.id },
        include: { payment: { select: { provider: true } } },
      });
      if (!refund) {
        throw new AppError(404, "Refund not found", "NOT_FOUND");
      }
      if (refund.status !== "approved") {
        throw new AppError(400, "Only approved refunds can be sent", "INVALID_STATE");
      }

      const result = await issueRefund(config, refund.id, "admin_retry");
      if (result !== "processed") {
        await writeAuditLog({
          actorId: req.authUser!.id,
          action: "refund.send_failed",
          entityType: "refund",
          entityId: refund.id,
          metadata: { provider: refund.payment.provider, amountPaise: refund.amountPaise },
          ip: req.ip,
        });
        throw new AppError(
          502,
          refund.payment.provider !== "razorpay"
            ? "This payment can't be refunded automatically. Refund it by hand and mark it processed."
            : config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET
              ? "Razorpay didn't take this refund. Check the Razorpay dashboard and the API logs, try again later, or refund by hand and mark it processed."
              : "Razorpay keys aren't set on this server, so it can't send refunds. Refund it by hand and mark it processed.",
          "REFUND_NOT_SENT",
        );
      }
      void notifyRefundSent(refund.id);
      res.json(await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } }));
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
