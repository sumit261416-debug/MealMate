import { Router } from "express";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { createResetCode, RESET_CODE_TTL_MINUTES } from "../../lib/password-reset.js";
import { prisma } from "../../lib/prisma.js";

export const listSchema = z.object({
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export function createCustomersRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const query = listSchema.parse(req.query);
      const where = {
        roles: { some: { role: "customer" as const } },
        ...(query.q
          ? {
              OR: [
                { email: { contains: query.q, mode: "insensitive" as const } },
                { phone: { contains: query.q } },
                { fullName: { contains: query.q, mode: "insensitive" as const } },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          select: {
            id: true,
            email: true,
            phone: true,
            fullName: true,
            isActive: true,
            createdAt: true,
            _count: { select: { orders: true, addresses: true } },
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

  // The code is shown to the admin once, to read out on a call to the registered number.
  router.post("/:id/password-reset-code", async (req, res) => {
    try {
      const customer = await prisma.user.findFirst({
        where: { id: req.params.id, roles: { some: { role: "customer" } } },
        select: { id: true },
      });
      if (!customer) {
        throw new AppError(404, "Customer not found", "NOT_FOUND");
      }
      const code = await createResetCode("customer", customer.id);

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "customer.password_reset_code",
        entityType: "user",
        entityId: customer.id,
        ip: req.ip,
      });

      res.status(201).json({ code, expiresInMinutes: RESET_CODE_TTL_MINUTES });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
