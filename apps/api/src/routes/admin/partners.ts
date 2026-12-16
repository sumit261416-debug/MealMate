import { PartnerStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { boundingBox, distanceMeters, type Point } from "../../lib/geo.js";
import { getOpsPolicy } from "../../lib/ops-policy.js";
import { createResetCode, RESET_CODE_TTL_MINUTES } from "../../lib/password-reset.js";
import { notifyPartnerStatus } from "../../lib/notifications.js";
import { prisma } from "../../lib/prisma.js";
import { signDocumentAccessToken } from "../../lib/signed-docs.js";
import { apiOrigin, withImageUrl } from "../../lib/dish-photos.js";

/** Admin status changes. Partners move draft/rejected → submitted themselves from the partner app. */
const PARTNER_TRANSITIONS: Partial<Record<PartnerStatus, PartnerStatus[]>> = {
  submitted: ["under_review", "approved", "rejected"],
  under_review: ["approved", "rejected"],
  approved: ["suspended"],
  suspended: ["approved"],
};

/** Distinct customers with a saved address within the radius — helps admins judge demand before approving. */
async function countCustomersNear(point: Point, radiusMeters: number): Promise<number> {
  const addresses = await prisma.customerAddress.findMany({
    where: boundingBox(point, radiusMeters),
    select: { userId: true, latitude: true, longitude: true },
  });
  const nearby = addresses.filter(
    (a) => distanceMeters(point, { latitude: a.latitude!, longitude: a.longitude! }) <= radiusMeters,
  );
  return new Set(nearby.map((a) => a.userId)).size;
}

export const listSchema = z.object({
  q: z.string().max(100).optional(),
  // "pending" covers both review states, matching the dashboard's pending count.
  status: z.union([z.nativeEnum(PartnerStatus), z.literal("pending")]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const statusSchema = z.object({
  status: z.enum([
    "under_review",
    "approved",
    "rejected",
    "suspended",
  ]),
  rejectionReason: z.string().max(500).optional(),
});

export function createPartnersRouter(config: AppConfig): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const query = listSchema.parse(req.query);
      const where = {
        ...(query.status === "pending"
          ? { status: { in: ["submitted", "under_review"] as PartnerStatus[] } }
          : query.status
            ? { status: query.status }
            : {}),
        ...(query.q
          ? {
              OR: [
                { businessName: { contains: query.q, mode: "insensitive" as const } },
                { contactEmail: { contains: query.q, mode: "insensitive" as const } },
                { contactPhone: { contains: query.q } },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.kitchenPartner.count({ where }),
        prisma.kitchenPartner.findMany({
          where,
          include: {
            user: { select: { id: true, email: true, phone: true, fullName: true } },
            serviceAreas: { include: { serviceArea: true } },
            _count: { select: { menus: true, orders: true } },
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
        items,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/:id", async (req, res) => {
    try {
      const partner = await prisma.kitchenPartner.findUnique({
        where: { id: req.params.id },
        include: {
          user: { select: { id: true, email: true, phone: true, fullName: true } },
          serviceAreas: { include: { serviceArea: true } },
          menus: { include: { items: true } },
          documents: {
            select: {
              id: true,
              docType: true,
              originalName: true,
              mimeType: true,
              createdAt: true,
            },
          },
        },
      });
      if (!partner) {
        throw new AppError(404, "Partner not found", "NOT_FOUND");
      }

      const { serviceRadiusMeters } = await getOpsPolicy();
      const nearbyCustomers =
        partner.latitude === null || partner.longitude === null
          ? null
          : await countCustomersNear(
              { latitude: partner.latitude, longitude: partner.longitude },
              serviceRadiusMeters,
            );

      const origin = apiOrigin(req);
      res.json({
        ...partner,
        menus: partner.menus.map((menu) => ({ ...menu, items: menu.items.map((item) => withImageUrl(item, origin)) })),
        serviceRadiusMeters,
        nearbyCustomers,
        allowedStatuses: PARTNER_TRANSITIONS[partner.status] ?? [],
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/:id/documents/:docId/access", async (req, res) => {
    try {
      const doc = await prisma.partnerDocument.findFirst({
        where: { id: req.params.docId, partnerId: req.params.id },
      });
      if (!doc) {
        throw new AppError(404, "Document not found", "NOT_FOUND");
      }

      const token = await signDocumentAccessToken({
        documentId: doc.id,
        partnerId: doc.partnerId,
        actorId: req.authUser!.id,
        secret: config.JWT_SECRET,
        expiresIn: "5m",
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner_document.access_granted",
        entityType: "partner_document",
        entityId: doc.id,
        metadata: { partnerId: doc.partnerId, expiresIn: "5m" },
        ip: req.ip,
      });

      res.json({
        token,
        expiresInSeconds: 300,
        viewPath: `/v1/admin/documents/view?token=${encodeURIComponent(token)}`,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // The code is shown to the admin once, to read out on a call to the registered number.
  router.post("/:id/password-reset-code", async (req, res) => {
    try {
      const partner = await prisma.kitchenPartner.findUnique({
        where: { id: req.params.id },
        select: { id: true, userId: true },
      });
      if (!partner) {
        throw new AppError(404, "Partner not found", "NOT_FOUND");
      }
      const code = await createResetCode("partner", partner.userId);

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.password_reset_code",
        entityType: "kitchen_partner",
        entityId: partner.id,
        ip: req.ip,
      });

      res.status(201).json({ code, expiresInMinutes: RESET_CODE_TTL_MINUTES });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/:id/status", async (req, res) => {
    try {
      const body = statusSchema.parse(req.body);
      if (body.status === "rejected" && !body.rejectionReason?.trim()) {
        throw new AppError(400, "Rejection reason is required", "VALIDATION_ERROR");
      }

      const existing = await prisma.kitchenPartner.findUnique({
        where: { id: req.params.id },
      });
      if (!existing) {
        throw new AppError(404, "Partner not found", "NOT_FOUND");
      }
      if (!(PARTNER_TRANSITIONS[existing.status] ?? []).includes(body.status)) {
        throw new AppError(
          400,
          `Cannot change a kitchen from ${existing.status} to ${body.status}`,
          "INVALID_TRANSITION",
        );
      }
      if (body.status === "approved" && (existing.latitude === null || existing.longitude === null)) {
        throw new AppError(
          400,
          "Kitchen location is missing. The partner must set it in the partner app before approval.",
          "LOCATION_REQUIRED",
        );
      }

      const updated = await prisma.kitchenPartner.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          rejectionReason:
            body.status === "rejected" ? body.rejectionReason!.trim() : null,
        },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.status_change",
        entityType: "kitchen_partner",
        entityId: updated.id,
        metadata: {
          from: existing.status,
          to: updated.status,
        },
        ip: req.ip,
      });
      void notifyPartnerStatus(updated.id);

      res.json(updated);
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
