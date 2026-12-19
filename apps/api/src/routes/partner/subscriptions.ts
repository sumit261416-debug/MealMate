import type { MealSlotCode, PlanMealStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { indiaToday } from "../../lib/cancellation.js";
import { AppError, sendError } from "../../lib/errors.js";
import {
  PLAN_MEAL_PRICE,
  isChangeable,
  isoDate,
  quotePlan,
  slotCutoffs,
  syncPlan,
} from "../../lib/meal-plans.js";
import { notifyPlanMeal } from "../../lib/notifications.js";
import { prisma } from "../../lib/prisma.js";

const SLOT_ORDER: MealSlotCode[] = ["breakfast", "lunch", "dinner"];

export const planSettingsSchema = z.object({
  offersPlans: z.boolean(),
  planMealPricePaise: z.number().int().min(PLAN_MEAL_PRICE.minPaise).max(PLAN_MEAL_PRICE.maxPaise),
  planThali: z.string().trim().max(200).nullable().optional(),
  planSlots: z.array(z.enum(["breakfast", "lunch", "dinner"])).min(1, "Pick at least one meal").max(3),
});

export const updatePlanMealSchema = z.object({
  status: z.enum(["out_for_delivery", "delivered", "missed"]),
});

/** What a kitchen can do next with a plan meal. */
const MEAL_NEXT: Record<PlanMealStatus, PlanMealStatus[]> = {
  scheduled: ["out_for_delivery", "delivered", "missed"],
  out_for_delivery: ["delivered", "missed"],
  skipped: [],
  delivered: [],
  missed: [],
};

const deliveryDateSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/** Meal plans for the signed-in kitchen: the day's plan deliveries, its subscribers, and its plan settings. */
export function createPartnerSubscriptionsRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const today = indiaToday();
      const subscriptions = await prisma.subscription.findMany({
        // Paid plans only: unpaid ones from older app versions never reached the kitchen.
        where: { partnerId, payments: { some: { status: "succeeded" } } },
        include: {
          customer: { select: { id: true, fullName: true, phone: true } },
          address: { select: { pgName: true, roomFlat: true, line1: true } },
          meals: {
            where: { date: { gte: today }, status: { in: ["scheduled", "out_for_delivery"] } },
            orderBy: { date: "asc" },
            take: 1,
            select: { date: true },
          },
        },
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      });

      const live = subscriptions.filter((s) => s.status === "active");
      res.json({
        summary: {
          activeCount: live.length,
          pausedCount: subscriptions.filter((s) => s.status === "paused").length,
          totalRemainingMeals: live.reduce((sum, s) => sum + s.mealsRemaining, 0),
        },
        items: subscriptions.map(({ meals, ...sub }) => ({
          ...sub,
          startDate: isoDate(sub.startDate),
          endDate: sub.endDate ? isoDate(sub.endDate) : null,
          nextMealDate: meals[0] ? isoDate(meals[0].date) : null,
        })),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // The plan meals to cook and deliver on one day (today by default), by meal slot.
  router.get("/deliveries", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const { date } = deliveryDateSchema.parse(req.query);
      const day = date ? new Date(`${date}T00:00:00Z`) : indiaToday();
      const [meals, slots] = await Promise.all([
        prisma.subscriptionMeal.findMany({
          where: { date: day, subscription: { partnerId, status: { in: ["active", "paused", "expired", "cancelled"] } } },
          include: {
            subscription: {
              select: {
                id: true,
                mealSlot: true,
                notes: true,
                mealsTotal: true,
                mealsRemaining: true,
                customer: { select: { fullName: true, phone: true } },
                address: { select: { pgName: true, roomFlat: true, line1: true, landmark: true, instructions: true } },
              },
            },
          },
          orderBy: { createdAt: "asc" },
        }),
        slotCutoffs(),
      ]);
      const now = new Date();
      res.json({
        date: isoDate(day),
        today: isoDate(indiaToday(now)),
        counts: {
          toCook: meals.filter((m) => m.status === "scheduled" || m.status === "out_for_delivery").length,
          delivered: meals.filter((m) => m.status === "delivered").length,
          skipped: meals.filter((m) => m.status === "skipped").length,
        },
        slots: SLOT_ORDER.map((code) => {
          const slotMeals = meals.filter((m) => m.subscription.mealSlot === code);
          return {
            code,
            displayName: slots[code].displayName,
            // Until the cut-off customers can still skip, so the count can drop.
            final: !isChangeable(day, slots[code], now),
            meals: slotMeals
              .filter((m) => m.status !== "skipped")
              .map((m) => ({
                id: m.id,
                status: m.status,
                // Days are only marked on or after the day itself.
                allowedTransitions: day <= indiaToday(now) ? MEAL_NEXT[m.status] : [],
                customer: m.subscription.customer,
                address: m.subscription.address,
                notes: m.subscription.notes,
                mealsRemaining: m.subscription.mealsRemaining,
                mealsTotal: m.subscription.mealsTotal,
              })),
            skipped: slotMeals.filter((m) => m.status === "skipped").length,
          };
        }).filter((slot) => slot.meals.length > 0 || slot.skipped > 0),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/meals/:id", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const { status } = updatePlanMealSchema.parse(req.body);
      const meal = await prisma.subscriptionMeal.findFirst({
        where: { id: req.params.id as string, subscription: { partnerId } },
      });
      if (!meal) throw new AppError(404, "Plan meal not found", "NOT_FOUND");
      if (meal.date > indiaToday()) throw new AppError(400, "You can mark this meal on its day.", "NOT_TODAY");
      if (!MEAL_NEXT[meal.status].includes(status)) {
        throw new AppError(400, `This meal is already ${meal.status.replaceAll("_", " ")}.`, "INVALID_TRANSITION");
      }
      await prisma.$transaction(async (tx) => {
        const updated = await tx.subscriptionMeal.updateMany({
          where: { id: meal.id, status: meal.status },
          data: { status },
        });
        if (updated.count === 0) throw new AppError(409, "This meal just changed. Refresh and try again.", "CONFLICT");
        await syncPlan(tx, meal.subscriptionId);
      });
      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "subscription_meal.updated",
        entityType: "subscription",
        entityId: meal.subscriptionId,
        metadata: { mealId: meal.id, from: meal.status, to: status },
        ip: req.ip,
      });
      void notifyPlanMeal(meal.id);
      res.json({ id: meal.id, status });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/settings", async (req, res) => {
    try {
      const partner = await prisma.kitchenPartner.findUniqueOrThrow({
        where: { id: req.authPartner!.id },
        select: { offersPlans: true, planMealPricePaise: true, planThali: true, planSlots: true },
      });
      res.json({
        ...partner,
        limits: PLAN_MEAL_PRICE,
        options: [quotePlan("weekly", partner.planMealPricePaise), quotePlan("monthly", partner.planMealPricePaise)],
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.put("/settings", async (req, res) => {
    try {
      const body = planSettingsSchema.parse(req.body);
      const partner = await prisma.kitchenPartner.update({
        where: { id: req.authPartner!.id },
        data: {
          offersPlans: body.offersPlans,
          planMealPricePaise: body.planMealPricePaise,
          planThali: body.planThali?.trim() || null,
          planSlots: SLOT_ORDER.filter((code) => body.planSlots.includes(code)),
        },
        select: { offersPlans: true, planMealPricePaise: true, planThali: true, planSlots: true },
      });
      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.plan_settings_updated",
        entityType: "kitchen_partner",
        entityId: req.authPartner!.id,
        metadata: { ...partner },
        ip: req.ip,
      });
      res.json({
        ...partner,
        limits: PLAN_MEAL_PRICE,
        options: [quotePlan("weekly", partner.planMealPricePaise), quotePlan("monthly", partner.planMealPricePaise)],
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}

/** Plan meals a kitchen cooks on a day, for the dashboard. */
export async function planMealsOn(partnerId: string, day: Date): Promise<number> {
  return prisma.subscriptionMeal.count({
    where: { date: day, status: { in: ["scheduled", "out_for_delivery", "delivered"] }, subscription: { partnerId } },
  });
}
