import { Router } from "express";
import { sendError } from "../../lib/errors.js";
import { indiaToday } from "../../lib/cancellation.js";
import { prisma } from "../../lib/prisma.js";
import { checkServiceArea } from "../../lib/service-areas.js";
import { planMealsOn } from "./subscriptions.js";

export function createPartnerDashboardRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;

      // Start of today (UTC / local midnight boundary)
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);

      const [
        partner,
        slots,
        openOrders,
        todayOrders,
        activeSubscriptions,
        dishCount,
        fssaiCount,
        planMealsToday,
      ] = await Promise.all([
        prisma.kitchenPartner.findUnique({
          where: { id: partnerId },
          select: {
            id: true,
            businessName: true,
            status: true,
            rejectionReason: true,
            latitude: true,
            longitude: true,
            isOpen: true,
          },
        }),
        prisma.mealSlot.findMany({
          where: { isActive: true },
          orderBy: { cutoffHour: "asc" },
        }),
        prisma.order.findMany({
          where: {
            partnerId,
            status: { in: ["placed", "accepted", "preparing", "ready", "out_for_delivery"] },
          },
          select: {
            id: true,
            status: true,
            mealSlotId: true,
            totalPaise: true,
            createdAt: true,
          },
        }),
        prisma.order.findMany({
          where: {
            partnerId,
            createdAt: { gte: startOfDay, lte: endOfDay },
            status: { notIn: ["draft", "cancelled", "pending_payment", "payment_failed"] },
          },
          select: {
            subtotalPaise: true,
            discountPaise: true,
            items: { select: { quantity: true } },
          },
        }),
        prisma.subscription.count({
          where: { partnerId, status: "active", payments: { some: { status: "succeeded" } } },
        }),
        prisma.menuItem.count({ where: { menu: { partnerId } } }),
        prisma.partnerDocument.count({ where: { partnerId, docType: "fssai" } }),
        planMealsOn(partnerId, indiaToday()),
      ]);

      const placedCount = openOrders.filter((o) => o.status === "placed").length;
      const preparingCount = openOrders.filter((o) => o.status === "preparing").length;
      const readyCount = openOrders.filter((o) => o.status === "ready").length;
      const acceptedCount = openOrders.filter((o) => o.status === "accepted").length;
      const outForDeliveryCount = openOrders.filter((o) => o.status === "out_for_delivery").length;

      const ordersBySlot = slots.map((slot) => {
        const slotOrders = openOrders.filter((o) => o.mealSlotId === slot.id);
        return {
          code: slot.code,
          displayName: slot.displayName,
          cutoffHour: slot.cutoffHour,
          cutoffMinute: slot.cutoffMinute,
          openOrders: slotOrders.length,
          needsAttention: slotOrders.filter((o) => o.status === "placed").length,
        };
      });

      const todayMealsCount = todayOrders.reduce(
        (sum, o) => sum + o.items.reduce((iSum, i) => iSum + i.quantity, 0),
        0,
      );
      const todayGrossPaise = todayOrders.reduce((sum, o) => sum + o.subtotalPaise - o.discountPaise, 0);

      // Whether customers can order from the kitchen's area right now (null until its location is set).
      const serviceArea =
        partner?.latitude != null && partner.longitude != null
          ? await checkServiceArea({ latitude: partner.latitude, longitude: partner.longitude })
          : null;

      res.json({
        partner,
        serviceArea,
        dishCount,
        hasFssai: fssaiCount > 0,
        counts: {
          needsAcceptance: placedCount,
          cooking: preparingCount,
          accepted: acceptedCount,
          readyForPickup: readyCount,
          outForDelivery: outForDeliveryCount,
          activeSubscriptions,
          planMealsToday,
          todayMealsCount,
          todayGrossPaise,
        },
        ordersBySlot,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
