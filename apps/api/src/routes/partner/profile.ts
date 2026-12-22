import { Router } from "express";
import { z } from "zod";
import { ACTIVE_ORDER_STATUSES, ERASED_USER } from "../../lib/account.js";
import { RESET_TICKET_SUBJECT } from "../../lib/password-reset.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { pointSchema } from "../../lib/geo.js";
import { prisma } from "../../lib/prisma.js";
import { checkServiceArea } from "../../lib/service-areas.js";
import { deletePrivateFile } from "../../lib/storage.js";
import { removeDishPhotoFile } from "../../lib/dish-photos.js";

export const updateProfileSchema = z.object({
  businessName: z.string().min(2).max(100).optional(),
  contactEmail: z.string().email().max(255).optional(),
  contactPhone: z.string().min(8).max(20).optional(),
  address: z.string().min(5).max(300).optional(),
  location: pointSchema.optional(),
  offersDelivery: z.boolean().optional(),
  offersPickup: z.boolean().optional(),
  isOpen: z.boolean().optional(),
});

export function createPartnerProfileRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;

      const partner = await prisma.kitchenPartner.findUnique({
        where: { id: partnerId },
        include: {
          user: {
            select: { id: true, fullName: true, email: true, phone: true },
          },
          serviceAreas: {
            include: { serviceArea: true },
          },
          documents: {
            select: {
              id: true,
              docType: true,
              originalName: true,
              mimeType: true,
              createdAt: true,
            },
          },
          _count: {
            select: { orders: true, menus: true },
          },
        },
      });

      const serviceArea =
        partner?.latitude != null && partner.longitude != null
          ? await checkServiceArea({ latitude: partner.latitude, longitude: partner.longitude })
          : null;
      res.json(partner && { ...partner, serviceArea });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/submit", async (req, res) => {
    try {
      const partner = req.authPartner!;
      if (partner.status !== "draft" && partner.status !== "rejected") {
        throw new AppError(400, "Your kitchen has already been submitted.", "INVALID_STATE");
      }
      if (partner.latitude === null || partner.longitude === null) {
        throw new AppError(400, "Pin your kitchen location before submitting.", "LOCATION_REQUIRED");
      }
      const [dishCount, fssaiCount] = await Promise.all([
        prisma.menuItem.count({ where: { menu: { partnerId: partner.id } } }),
        prisma.partnerDocument.count({ where: { partnerId: partner.id, docType: "fssai" } }),
      ]);
      if (dishCount === 0) {
        throw new AppError(400, "Add at least one dish before submitting.", "MENU_REQUIRED");
      }
      if (fssaiCount === 0) {
        throw new AppError(400, "Upload your FSSAI certificate before submitting.", "DOCUMENT_REQUIRED");
      }

      const updated = await prisma.kitchenPartner.update({
        where: { id: partner.id },
        data: { status: "submitted", rejectionReason: null },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.submitted",
        entityType: "kitchen_partner",
        entityId: partner.id,
        metadata: { from: partner.status },
        ip: req.ip,
      });

      res.json(updated);
    } catch (error) {
      sendError(res, error);
    }
  });

  // In-app account deletion (required by the app stores). Kitchens with orders
  // keep their order history, so the account is deactivated and personal data erased.
  router.delete("/", async (req, res) => {
    try {
      const partner = req.authPartner!;
      const userId = req.authUser!.id;
      const [documents, photos, orderCount, activeOrderCount, planCount, livePlanCount] = await Promise.all([
        prisma.partnerDocument.findMany({ where: { partnerId: partner.id }, select: { storageKey: true } }),
        prisma.menuItem.findMany({
          where: { menu: { partnerId: partner.id }, imageKey: { not: null } },
          select: { imageKey: true },
        }),
        prisma.order.count({ where: { partnerId: partner.id } }),
        prisma.order.count({ where: { partnerId: partner.id, status: { in: ACTIVE_ORDER_STATUSES } } }),
        prisma.subscription.count({ where: { partnerId: partner.id } }),
        prisma.subscription.count({ where: { partnerId: partner.id, status: { in: ["active", "paused"] } } }),
      ]);
      if (activeOrderCount > 0) {
        throw new AppError(400, "Complete your orders in progress before deleting your account.", "ACTIVE_ORDERS");
      }
      if (livePlanCount > 0) {
        throw new AppError(400, "Finish your customers' running meal plans before deleting your account.", "ACTIVE_PLANS");
      }

      // Password reset requests would otherwise block deleting the user.
      await prisma.supportTicket.deleteMany({ where: { requesterId: userId, subject: RESET_TICKET_SUBJECT.partner } });
      await prisma.otpCode.deleteMany({ where: { purpose: "password_reset", target: userId } });
      // Order and plan history keeps the kitchen's row.
      const hasHistory = orderCount + planCount > 0;
      if (!hasHistory) {
        await prisma.user.delete({ where: { id: userId } });
      } else {
        await prisma.$transaction([
          prisma.partnerDocument.deleteMany({ where: { partnerId: partner.id } }),
          prisma.menu.updateMany({ where: { partnerId: partner.id }, data: { isPublished: false } }),
          // Dish photos are public files: they go with the account.
          prisma.menuItem.updateMany({ where: { menu: { partnerId: partner.id } }, data: { imageKey: null } }),
          prisma.kitchenPartner.update({
            where: { id: partner.id },
            data: {
              status: "suspended",
              contactEmail: null,
              contactPhone: null,
              address: null,
              latitude: null,
              longitude: null,
            },
          }),
          // The phones stop getting notifications for the erased account.
          prisma.pushDevice.deleteMany({ where: { userId } }),
          prisma.user.update({ where: { id: userId }, data: ERASED_USER }),
        ]);
      }
      await Promise.all(documents.map((doc) => deletePrivateFile(doc.storageKey)));
      photos.forEach((photo) => removeDishPhotoFile(photo.imageKey));

      await writeAuditLog({
        actorId: hasHistory ? userId : null,
        action: "partner.account_deleted",
        entityType: "kitchen_partner",
        entityId: partner.id,
        metadata: { erased: hasHistory ? "personal_data" : "account", orderCount, planCount },
        ip: req.ip,
      });

      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/", async (req, res) => {
    try {
      const partner = req.authPartner!;
      const partnerId = partner.id;
      const body = updateProfileSchema.parse(req.body);

      // Admin verifies the location before approval, so it is locked afterwards.
      if ((body.location || body.address) && partner.status === "approved") {
        throw new AppError(
          403,
          "Your kitchen location is verified. Contact MealMate support to change it.",
          "LOCATION_LOCKED",
        );
      }
      if (!(body.offersDelivery ?? partner.offersDelivery) && !(body.offersPickup ?? partner.offersPickup)) {
        throw new AppError(400, "Keep at least one of delivery or pickup turned on.", "VALIDATION_ERROR");
      }

      const updated = await prisma.kitchenPartner.update({
        where: { id: partnerId },
        data: {
          ...(body.businessName ? { businessName: body.businessName.trim() } : {}),
          ...(body.contactEmail ? { contactEmail: body.contactEmail.trim().toLowerCase() } : {}),
          ...(body.contactPhone ? { contactPhone: body.contactPhone.trim() } : {}),
          ...(body.address ? { address: body.address.trim() } : {}),
          ...body.location,
          offersDelivery: body.offersDelivery,
          offersPickup: body.offersPickup,
          isOpen: body.isOpen,
        },
        include: {
          serviceAreas: { include: { serviceArea: true } },
          documents: true,
        },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.profile.updated",
        entityType: "kitchen_partner",
        entityId: partnerId,
        metadata: body,
        ip: req.ip,
      });

      res.json(updated);
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
