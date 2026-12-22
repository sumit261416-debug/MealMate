import { Router } from "express";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { activeKitchenOffer, dishPrice, endOfIndiaDay, OFFER_LIMITS, validOfferPrice } from "../../lib/offers.js";
import { prisma } from "../../lib/prisma.js";

/** A kitchen offer: % off the food in every order, optionally capped, above a minimum, until a date. */
export const kitchenOfferSchema = z.object({
  percent: z.coerce.number().int().min(OFFER_LIMITS.minPercent).max(OFFER_LIMITS.maxPercent),
  maxDiscountPaise: z.coerce.number().int().min(OFFER_LIMITS.minCapPaise).max(OFFER_LIMITS.maxCapPaise).nullable().default(null),
  minOrderPaise: z.coerce.number().int().min(0).max(OFFER_LIMITS.maxMinOrderPaise).default(0),
  /** Last day of the offer (India time), YYYY-MM-DD. null: until the kitchen stops it. */
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable().default(null),
});

const NO_OFFER = { offerPercent: null, offerMaxPaise: null, offerMinOrderPaise: 0, offerEndsAt: null };

export function createPartnerOffersRouter(): Router {
  const router = Router();

  /** The kitchen offer (running or not) and the dishes on offer. */
  router.get("/", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const [kitchen, items] = await Promise.all([
        prisma.kitchenPartner.findUniqueOrThrow({
          where: { id: partnerId },
          select: { offerPercent: true, offerMaxPaise: true, offerMinOrderPaise: true, offerEndsAt: true },
        }),
        prisma.menuItem.findMany({
          where: { menu: { partnerId }, offerPricePaise: { not: null } },
          select: { id: true, name: true, pricePaise: true, offerPricePaise: true, isAvailable: true },
          orderBy: { name: "asc" },
        }),
      ]);
      res.json({
        offer: activeKitchenOffer(kitchen),
        /** An offer that ran out: the kitchen can start it again. */
        endedOffer:
          kitchen.offerPercent && !activeKitchenOffer(kitchen)
            ? { percent: kitchen.offerPercent, maxDiscountPaise: kitchen.offerMaxPaise, minOrderPaise: kitchen.offerMinOrderPaise, endsAt: kitchen.offerEndsAt?.toISOString() ?? null }
            : null,
        dishOffers: items
          .filter((item) => validOfferPrice(item) !== null)
          .map((item) => ({ ...item, savePercent: Math.round((1 - dishPrice(item) / item.pricePaise) * 100) })),
        limits: OFFER_LIMITS,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  /** Starts or changes the kitchen offer. Customers see it at once. */
  router.put("/", async (req, res) => {
    try {
      const body = kitchenOfferSchema.parse(req.body);
      let offerEndsAt: Date | null = null;
      if (body.endsOn) {
        offerEndsAt = endOfIndiaDay(body.endsOn);
        const days = (offerEndsAt.getTime() - Date.now()) / 86_400_000;
        if (Number.isNaN(days) || days <= 0) throw new AppError(400, "Pick an end date from today onwards", "INVALID_END_DATE");
        if (days > OFFER_LIMITS.maxDays + 1) {
          throw new AppError(400, `An offer can run for at most ${OFFER_LIMITS.maxDays} days`, "INVALID_END_DATE");
        }
      }
      const kitchen = await prisma.kitchenPartner.update({
        where: { id: req.authPartner!.id },
        data: {
          offerPercent: body.percent,
          offerMaxPaise: body.maxDiscountPaise,
          offerMinOrderPaise: body.minOrderPaise,
          offerEndsAt,
        },
        select: { offerPercent: true, offerMaxPaise: true, offerMinOrderPaise: true, offerEndsAt: true },
      });
      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.offer.updated",
        entityType: "kitchen_partner",
        entityId: req.authPartner!.id,
        metadata: { ...body },
        ip: req.ip,
      });
      res.json({ offer: activeKitchenOffer(kitchen) });
    } catch (error) {
      sendError(res, error);
    }
  });

  /** Stops the kitchen offer. Orders already placed keep their discount. */
  router.delete("/", async (req, res) => {
    try {
      await prisma.kitchenPartner.update({ where: { id: req.authPartner!.id }, data: NO_OFFER });
      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.offer.stopped",
        entityType: "kitchen_partner",
        entityId: req.authPartner!.id,
        ip: req.ip,
      });
      res.json({ offer: null });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
