import { MealSlotCode, ServiceAreaKind } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { getOpsPolicy, opsPolicySchema } from "../../lib/ops-policy.js";
import { prisma } from "../../lib/prisma.js";
import { AREA_RADIUS_LIMITS, areaPointSchema, checkPoint, inArea, loadAreas } from "../../lib/service-areas.js";

export const areaSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_-]+$/i, "Code must be alphanumeric"),
  kind: z.nativeEnum(ServiceAreaKind).default("city"),
  city: z.string().trim().max(80).nullish(),
  state: z.string().trim().max(80).nullish(),
  latitude: areaPointSchema.shape.latitude,
  longitude: areaPointSchema.shape.longitude,
  radiusMeters: z.number().int().min(AREA_RADIUS_LIMITS.min).max(AREA_RADIUS_LIMITS.max),
  pausedMessage: z.string().trim().max(200).nullish(),
  description: z.string().max(500).nullish(),
  isActive: z.boolean().optional(),
});

/** Old areas have no centre, so an update may still leave it out. */
const areaUpdateSchema = areaSchema
  .partial()
  .extend({ kind: z.nativeEnum(ServiceAreaKind).optional() });

export const slotUpdateSchema = z.object({
  displayName: z.string().min(2).max(60).optional(),
  cutoffHour: z.number().int().min(0).max(23).optional(),
  cutoffMinute: z.number().int().min(0).max(59).optional(),
  cutoffPrevDay: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export function createServiceConfigRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    try {
      const [serviceAreas, mealSlots, policy, kitchens, orderCounts] = await Promise.all([
        prisma.serviceArea.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
        prisma.mealSlot.findMany({ orderBy: { code: "asc" } }),
        getOpsPolicy(),
        prisma.kitchenPartner.findMany({
          where: { status: "approved", latitude: { not: null }, longitude: { not: null } },
          select: { id: true, businessName: true, latitude: true, longitude: true },
        }),
        prisma.order.groupBy({ by: ["serviceAreaId"], _count: { _all: true }, where: { serviceAreaId: { not: null } } }),
      ]);
      const orders = new Map(orderCounts.map((row) => [row.serviceAreaId, row._count._all]));
      const kitchenPoints = kitchens.map((k) => ({ latitude: k.latitude!, longitude: k.longitude! }));
      // For the admin map: every approved kitchen, and whether customers can order from it.
      const kitchenPins = kitchens.map((k, i) => ({
        id: k.id,
        businessName: k.businessName,
        ...kitchenPoints[i]!,
        serviceable: checkPoint(serviceAreas, kitchenPoints[i]!).serviceable,
      }));
      // Approved kitchens that can't take orders because of where they are.
      const blockedKitchens = kitchenPins.filter((pin) => !pin.serviceable).length;

      res.json({
        serviceAreas: serviceAreas.map((area) => ({
          ...area,
          kitchenCount: kitchenPoints.filter((point) => inArea(area, point)).length,
          orderCount: orders.get(area.id) ?? 0,
        })),
        // No area with a centre: MealMate runs everywhere.
        restricted: serviceAreas.some((area) => area.latitude !== null && area.longitude !== null),
        blockedKitchens,
        kitchens: kitchenPins,
        mealSlots,
        policy,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // What a customer or kitchen at this point would see.
  router.get("/check", async (req, res) => {
    try {
      const point = z
        .object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) })
        .parse(req.query);
      res.json(checkPoint(await loadAreas(), { latitude: point.lat, longitude: point.lng }));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/areas", async (req, res) => {
    try {
      const body = areaSchema.parse(req.body);
      const code = body.code.toLowerCase();
      if (await prisma.serviceArea.findUnique({ where: { code } })) {
        throw new AppError(409, `An area with code "${code}" already exists.`, "AREA_EXISTS");
      }
      const isActive = body.isActive ?? true;
      const created = await prisma.serviceArea.create({
        data: {
          ...body,
          code,
          city: body.city || (body.kind === "city" ? body.name : null),
          state: body.state || null,
          pausedMessage: body.pausedMessage || null,
          description: body.description || null,
          isActive,
          pausedAt: isActive ? null : new Date(),
        },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "service_area.create",
        entityType: "service_area",
        entityId: created.id,
        metadata: { name: created.name, isActive },
        ip: req.ip,
      });

      res.status(201).json(created);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/areas/:id", async (req, res) => {
    try {
      const body = areaUpdateSchema.parse(req.body);
      const existing = await prisma.serviceArea.findUnique({
        where: { id: req.params.id },
      });
      if (!existing) {
        throw new AppError(404, "Service area not found", "NOT_FOUND");
      }
      const code = body.code?.toLowerCase();
      if (code && code !== existing.code && (await prisma.serviceArea.findUnique({ where: { code } }))) {
        throw new AppError(409, `An area with code "${code}" already exists.`, "AREA_EXISTS");
      }
      const switched = body.isActive !== undefined && body.isActive !== existing.isActive;

      const updated = await prisma.serviceArea.update({
        where: { id: existing.id },
        data: {
          ...body,
          ...(code !== undefined ? { code } : {}),
          ...(body.city !== undefined ? { city: body.city || null } : {}),
          ...(body.state !== undefined ? { state: body.state || null } : {}),
          ...(body.pausedMessage !== undefined ? { pausedMessage: body.pausedMessage || null } : {}),
          ...(body.description !== undefined ? { description: body.description || null } : {}),
          ...(switched ? { pausedAt: body.isActive ? null : new Date() } : {}),
        },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: switched ? (updated.isActive ? "service_area.resume" : "service_area.pause") : "service_area.update",
        entityType: "service_area",
        entityId: updated.id,
        metadata: { name: updated.name, ...body },
        ip: req.ip,
      });

      res.json(updated);
    } catch (error) {
      sendError(res, error);
    }
  });

  // Only an area no order was placed in can be deleted; switch the others off instead.
  router.delete("/areas/:id", async (req, res) => {
    try {
      const existing = await prisma.serviceArea.findUnique({
        where: { id: req.params.id },
        include: { _count: { select: { orders: true } } },
      });
      if (!existing) {
        throw new AppError(404, "Service area not found", "NOT_FOUND");
      }
      if (existing._count.orders > 0) {
        throw new AppError(
          409,
          `${existing.name} has ${existing._count.orders} ${existing._count.orders === 1 ? "order" : "orders"}, so it can't be deleted. Switch it off instead.`,
          "AREA_IN_USE",
        );
      }
      await prisma.$transaction([
        prisma.customerAddress.updateMany({ where: { serviceAreaId: existing.id }, data: { serviceAreaId: null } }),
        prisma.serviceArea.delete({ where: { id: existing.id } }),
      ]);

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "service_area.delete",
        entityType: "service_area",
        entityId: existing.id,
        metadata: { name: existing.name },
        ip: req.ip,
      });

      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/slots/:code", async (req, res) => {
    try {
      const code = z.nativeEnum(MealSlotCode).parse(req.params.code);
      const body = slotUpdateSchema.parse(req.body);
      const existing = await prisma.mealSlot.findUnique({ where: { code } });
      if (!existing) {
        throw new AppError(404, "Meal slot not found", "NOT_FOUND");
      }

      const updated = await prisma.mealSlot.update({
        where: { code },
        data: body,
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "meal_slot.update",
        entityType: "meal_slot",
        entityId: updated.id,
        metadata: body,
        ip: req.ip,
      });

      res.json(updated);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.put("/policy", async (req, res) => {
    try {
      const body = opsPolicySchema.partial().parse(req.body);
      const merged = { ...(await getOpsPolicy()), ...body };

      const saved = await prisma.appSetting.upsert({
        where: { key: "ops_policy" },
        create: { key: "ops_policy", value: merged },
        update: { value: merged },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "ops_policy.update",
        entityType: "app_setting",
        entityId: saved.id,
        metadata: merged,
        ip: req.ip,
      });

      res.json(saved.value);
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
