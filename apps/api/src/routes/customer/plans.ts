import type { MealSlotCode, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { indiaToday } from "../../lib/cancellation.js";
import { distanceMeters } from "../../lib/geo.js";
import {
  COUNTED_MEAL_STATUSES,
  MAX_START_DAYS,
  addDays,
  dropOpenMeals,
  expireUnpaidPlans,
  fillPlan,
  firstOpenDate,
  isChangeable,
  isoDate,
  mealCutoff,
  quotePlan,
  slotCutoff,
  slotCutoffs,
  syncPlan,
  type SlotCutoff,
} from "../../lib/meal-plans.js";
import { notifyPlanChanged } from "../../lib/notifications.js";
import { getOpsPolicy } from "../../lib/ops-policy.js";
import { assertServiceable } from "../../lib/service-areas.js";
import {
  createRazorpayOrder,
  isAllowedReturnUrl,
  paymentProvider,
  reconcilePayment,
  signCheckoutToken,
} from "../../lib/payments.js";
import { prisma } from "../../lib/prisma.js";

const slotCode = z.enum(["breakfast", "lunch", "dinner"]);
const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");

export const createPlanSchema = z.object({
  partnerId: z.string().min(1),
  addressId: z.string().min(1),
  planType: z.enum(["weekly", "monthly"]),
  mealSlot: slotCode,
  /** The first day of meals; defaults to the first open day. */
  startDate: dateString.optional(),
  notes: z.string().trim().max(200).optional(),
});

export const planDaySchema = z.object({ date: dateString });
export const cancelPlanSchema = z.object({ reason: z.string().trim().max(200).optional() });
const startPaymentSchema = z.object({ returnUrl: z.string().min(1).max(300) });

const planInclude = {
  partner: { select: { id: true, businessName: true, contactPhone: true } },
  address: { select: { id: true, pgName: true, roomFlat: true, line1: true, landmark: true } },
  meals: { orderBy: { date: "asc" } },
  payments: { where: { status: "succeeded" }, select: { id: true }, take: 1 },
} satisfies Prisma.SubscriptionInclude;

type PlanRow = Prisma.SubscriptionGetPayload<{ include: typeof planInclude }>;
type Slots = Awaited<ReturnType<typeof slotCutoffs>>;

/** What the app shows for a plan: its days, and which of them can still be skipped. */
function planView(plan: PlanRow, slots: Slots, now = new Date()) {
  const slot = slots[plan.mealSlot];
  const meals = plan.meals.map((meal) => ({
    id: meal.id,
    date: isoDate(meal.date),
    status: meal.status,
    changeable: plan.status === "active" && isChangeable(meal.date, slot, now),
    cutoffAt: mealCutoff(meal.date, slot).toISOString(),
  }));
  const today = isoDate(indiaToday(now));
  const next = meals.find((m) => (m.status === "scheduled" || m.status === "out_for_delivery") && m.date >= today);
  const openMeals = meals.filter((m) => m.status === "scheduled" && m.changeable).length;
  return {
    id: plan.id,
    status: plan.status,
    planType: plan.planType,
    mealSlot: plan.mealSlot,
    slotName: slot.displayName,
    mealsTotal: plan.mealsTotal,
    mealsRemaining: plan.mealsRemaining,
    mealsDelivered: meals.filter((m) => m.status === "delivered").length,
    mealsSkipped: meals.filter((m) => m.status === "skipped").length,
    mealPricePaise: plan.mealPricePaise,
    pricePaise: plan.pricePaise,
    startDate: isoDate(plan.startDate),
    endDate: plan.endDate ? isoDate(plan.endDate) : null,
    notes: plan.notes,
    createdAt: plan.createdAt.toISOString(),
    kitchen: plan.partner,
    address: plan.address,
    meals,
    nextMeal: next ?? null,
    /** What cancelling now gives back: the meals not yet cooked. */
    refundablePaise: plan.payments.length > 0 ? openMeals * plan.mealPricePaise : 0,
  };
}

/** A paid plan of this customer (skip, pause and resume only work on those). */
async function loadPlan(id: string, customerId: string) {
  const plan = await prisma.subscription.findFirst({
    where: { id, customerId, payments: { some: { status: "succeeded" } } },
  });
  if (!plan) throw new AppError(404, "Meal plan not found", "NOT_FOUND");
  return plan;
}

async function sendPlan(res: import("express").Response, id: string, status = 200) {
  const [plan, slots] = await Promise.all([
    prisma.subscription.findUniqueOrThrow({ where: { id }, include: planInclude }),
    slotCutoffs(),
  ]);
  res.status(status).json(planView(plan, slots));
}

function cutoffText(slot: SlotCutoff) {
  const hour = slot.cutoffHour % 12 || 12;
  const time = `${hour}:${String(slot.cutoffMinute).padStart(2, "0")} ${slot.cutoffHour < 12 ? "AM" : "PM"}`;
  return slot.cutoffPrevDay ? `${time} the day before` : `${time} the same day`;
}

/**
 * Meal plans for the signed-in customer (mounted at /customer/plans, behind customer auth).
 * A plan is paid for before it starts; see lib/meal-plans.ts for how its days work.
 */
export function createCustomerPlansRouter(config: AppConfig): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    try {
      const customerId = req.authUser!.id;
      await expireUnpaidPlans(customerId);
      const [plans, slots] = await Promise.all([
        prisma.subscription.findMany({
          where: {
            customerId,
            // Plans waiting for payment, and paid ones (running or history). Unpaid ones from older app
            // versions never reached a kitchen, so they aren't shown.
            OR: [{ status: "pending_payment" }, { payments: { some: { status: "succeeded" } } }],
          },
          include: planInclude,
          orderBy: { createdAt: "desc" },
          take: 30,
        }),
        slotCutoffs(),
      ]);
      const now = new Date();
      res.json({
        plans: plans.map((plan) => planView(plan, slots, now)),
        slots: (Object.keys(slots) as MealSlotCode[]).map((code) => ({
          code,
          displayName: slots[code].displayName,
          firstDate: isoDate(firstOpenDate(slots[code], now)),
          changesUntil: cutoffText(slots[code]),
        })),
        maxStartDays: MAX_START_DAYS,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // Creates a plan waiting for payment; the app then opens POST /:id/pay.
  router.post("/", async (req, res) => {
    try {
      const body = createPlanSchema.parse(req.body);
      const customerId = req.authUser!.id;
      if (!paymentProvider(config)) {
        throw new AppError(503, "Online payment is not set up yet, so plans can't be bought.", "PAYMENTS_UNAVAILABLE");
      }
      const [address, partner, policy, slot] = await Promise.all([
        prisma.customerAddress.findFirst({ where: { id: body.addressId, userId: customerId } }),
        prisma.kitchenPartner.findFirst({ where: { id: body.partnerId, status: "approved" } }),
        getOpsPolicy(),
        slotCutoff(body.mealSlot),
      ]);
      if (!address || address.latitude === null || address.longitude === null) {
        throw new AppError(400, "Choose an address with a map location", "INVALID_ADDRESS");
      }
      if (!partner || partner.latitude === null || partner.longitude === null) {
        throw new AppError(404, "Kitchen partner not found", "PARTNER_NOT_FOUND");
      }
      if (!partner.offersPlans) {
        throw new AppError(400, `${partner.businessName} doesn't offer meal plans right now.`, "PLANS_UNAVAILABLE");
      }
      if (!partner.planSlots.includes(body.mealSlot)) {
        throw new AppError(400, `${partner.businessName} doesn't deliver ${body.mealSlot} plans.`, "INVALID_MEAL_SLOT");
      }
      // Same rule as orders: a plan is only for a kitchen within the service radius of the delivery address.
      const distance = distanceMeters(
        { latitude: address.latitude, longitude: address.longitude },
        { latitude: partner.latitude, longitude: partner.longitude },
      );
      if (distance > policy.serviceRadiusMeters) {
        throw new AppError(
          400,
          `This kitchen is ${distance} m away. You can subscribe to kitchens within ${policy.serviceRadiusMeters} m.`,
          "OUT_OF_RANGE",
        );
      }
      await assertServiceable(
        { latitude: address.latitude, longitude: address.longitude },
        { latitude: partner.latitude, longitude: partner.longitude },
      );

      const open = firstOpenDate(slot);
      const startDate = body.startDate ? new Date(`${body.startDate}T00:00:00Z`) : open;
      if (startDate < open || startDate > addDays(open, MAX_START_DAYS)) {
        throw new AppError(
          400,
          `Pick a start date between ${isoDate(open)} and ${isoDate(addDays(open, MAX_START_DAYS))}.`,
          "INVALID_START_DATE",
        );
      }

      await expireUnpaidPlans(customerId);
      const existing = await prisma.subscription.findFirst({
        // Plans from app versions before plans were paid for have no payment and no days: they don't count.
        where: {
          customerId,
          mealSlot: body.mealSlot,
          status: { in: ["active", "paused"] },
          payments: { some: { status: "succeeded" } },
        },
        include: { partner: { select: { businessName: true } } },
      });
      if (existing) {
        throw new AppError(
          409,
          `You already have a ${body.mealSlot} plan from ${existing.partner.businessName}. Pause or cancel it first.`,
          "PLAN_EXISTS",
        );
      }

      const quote = quotePlan(body.planType, partner.planMealPricePaise);
      const plan = await prisma.$transaction(async (tx) => {
        // Starting over replaces an unpaid plan for the same meal.
        await tx.subscription.updateMany({
          where: { customerId, mealSlot: body.mealSlot, status: "pending_payment" },
          data: { status: "cancelled", cancelledAt: new Date() },
        });
        return tx.subscription.create({
          data: {
            customerId,
            partnerId: partner.id,
            addressId: address.id,
            status: "pending_payment",
            planType: body.planType,
            mealSlot: body.mealSlot,
            mealsTotal: quote.meals,
            mealsRemaining: quote.meals,
            mealPricePaise: quote.mealPricePaise,
            pricePaise: quote.totalPaise,
            startDate,
            endDate: addDays(startDate, quote.meals - 1),
            notes: body.notes || null,
          },
        });
      });

      await writeAuditLog({
        actorId: customerId,
        action: "subscription.created",
        entityType: "subscription",
        entityId: plan.id,
        metadata: { planType: body.planType, mealSlot: body.mealSlot, totalPaise: quote.totalPaise },
        ip: req.ip,
      });
      await sendPlan(res, plan.id, 201);
    } catch (error) {
      sendError(res, error);
    }
  });

  // Starts (or resumes) paying for an unpaid plan: returns the checkout page to open in a browser.
  router.post("/:id/pay", async (req, res) => {
    try {
      const { returnUrl } = startPaymentSchema.parse(req.body);
      if (!isAllowedReturnUrl(returnUrl, config)) {
        throw new AppError(400, "Invalid return link", "INVALID_RETURN_URL");
      }
      const provider = paymentProvider(config);
      if (!provider) throw new AppError(503, "Online payment is not set up yet.", "PAYMENTS_UNAVAILABLE");
      const customerId = req.authUser!.id;
      await expireUnpaidPlans(customerId);
      const plan = await prisma.subscription.findFirst({
        where: { id: req.params.id as string, customerId },
        include: {
          payments: { orderBy: { createdAt: "desc" } },
          address: { select: { latitude: true, longitude: true } },
          partner: { select: { latitude: true, longitude: true } },
        },
      });
      if (!plan) throw new AppError(404, "Meal plan not found", "NOT_FOUND");
      if (plan.payments.some((p) => p.status === "succeeded")) {
        throw new AppError(409, "This plan is already paid.", "ALREADY_PAID");
      }
      if (plan.status !== "pending_payment") {
        throw new AppError(409, "This plan wasn't paid in time. Please choose it again.", "PLAN_NOT_PAYABLE");
      }
      // The area may have been switched off since the plan was chosen.
      const { address: to, partner: from } = plan;
      if (to?.latitude != null && to.longitude != null && from.latitude != null && from.longitude != null) {
        await assertServiceable({ latitude: to.latitude, longitude: to.longitude }, { latitude: from.latitude, longitude: from.longitude });
      }

      // One gateway order per plan, reused for retries, so it can never be paid twice.
      let payment = plan.payments.find((p) => p.provider === provider);
      if (!payment) {
        payment = await prisma.payment.create({
          data: { subscriptionId: plan.id, provider, amountPaise: plan.pricePaise, currency: "INR" },
        });
      } else if (payment.status === "failed") {
        payment = await prisma.payment.update({ where: { id: payment.id }, data: { status: "created" } });
      }
      if (provider === "razorpay" && !payment.providerOrderId) {
        const providerOrderId = await createRazorpayOrder(config, {
          amountPaise: payment.amountPaise,
          receipt: plan.id,
          subscriptionId: plan.id,
        });
        payment = await prisma.payment.update({ where: { id: payment.id }, data: { providerOrderId } });
      }
      const token = await signCheckoutToken(payment.id, returnUrl, config.JWT_SECRET);
      res.json({ paymentId: payment.id, provider, checkoutPath: `/payments/checkout/${token}` });
    } catch (error) {
      sendError(res, error);
    }
  });

  // Where a plan's payment stands; asks the gateway when its result hasn't arrived yet.
  router.get("/:id/payment", async (req, res) => {
    try {
      const where = { id: req.params.id as string, customerId: req.authUser!.id };
      const plan = await prisma.subscription.findFirst({
        where,
        include: { payments: { orderBy: { createdAt: "desc" }, take: 1 } },
      });
      if (!plan) throw new AppError(404, "Meal plan not found", "NOT_FOUND");
      const [payment] = plan.payments;
      if (payment && plan.status === "pending_payment") {
        await reconcilePayment(config, payment).catch((err) => console.error("Payment status check failed", err));
      }
      const fresh = await prisma.subscription.findFirstOrThrow({
        where,
        select: { status: true, payments: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true } } },
      });
      res.json({ planStatus: fresh.status, paymentStatus: fresh.payments[0]?.status ?? null });
    } catch (error) {
      sendError(res, error);
    }
  });

  // Skips one day; the plan gets a day added at its end.
  router.post("/:id/skip", async (req, res) => {
    try {
      const { date } = planDaySchema.parse(req.body);
      const plan = await loadPlan(req.params.id as string, req.authUser!.id);
      if (plan.status !== "active") throw new AppError(400, "Only a running plan's days can be skipped.", "PLAN_NOT_ACTIVE");
      const slot = await slotCutoff(plan.mealSlot);
      const day = new Date(`${date}T00:00:00Z`);
      const meal = await prisma.subscriptionMeal.findUnique({
        where: { subscriptionId_date: { subscriptionId: plan.id, date: day } },
      });
      if (!meal || meal.status !== "scheduled") throw new AppError(400, "There's no meal to skip that day.", "NO_MEAL");
      if (!isChangeable(day, slot)) {
        throw new AppError(400, "It's past the cut-off for that day; the kitchen is already cooking it.", "PAST_CUTOFF");
      }
      await prisma.$transaction(async (tx) => {
        await tx.subscriptionMeal.update({ where: { id: meal.id }, data: { status: "skipped" } });
        await fillPlan(tx, plan.id, firstOpenDate(slot));
      });
      await sendPlan(res, plan.id);
    } catch (error) {
      sendError(res, error);
    }
  });

  // Undoes a skip; the day added at the end goes away again.
  router.post("/:id/unskip", async (req, res) => {
    try {
      const { date } = planDaySchema.parse(req.body);
      const plan = await loadPlan(req.params.id as string, req.authUser!.id);
      if (plan.status !== "active") throw new AppError(400, "Only a running plan's days can be changed.", "PLAN_NOT_ACTIVE");
      const slot = await slotCutoff(plan.mealSlot);
      const day = new Date(`${date}T00:00:00Z`);
      const meal = await prisma.subscriptionMeal.findUnique({
        where: { subscriptionId_date: { subscriptionId: plan.id, date: day } },
      });
      if (!meal || meal.status !== "skipped") throw new AppError(400, "That day isn't skipped.", "NOT_SKIPPED");
      if (!isChangeable(day, slot)) {
        throw new AppError(400, "It's past the cut-off for that day, so it can't be brought back.", "PAST_CUTOFF");
      }
      await prisma.$transaction(async (tx) => {
        await tx.subscriptionMeal.update({ where: { id: meal.id }, data: { status: "scheduled" } });
        const last = await tx.subscriptionMeal.findFirst({
          where: { subscriptionId: plan.id, status: "scheduled", id: { not: meal.id }, date: { gt: day } },
          orderBy: { date: "desc" },
        });
        const counted = await tx.subscriptionMeal.count({
          where: { subscriptionId: plan.id, status: { in: COUNTED_MEAL_STATUSES } },
        });
        if (last && counted > plan.mealsTotal) await tx.subscriptionMeal.delete({ where: { id: last.id } });
        await syncPlan(tx, plan.id);
      });
      await sendPlan(res, plan.id);
    } catch (error) {
      sendError(res, error);
    }
  });

  // Stops meals from the next open day; the unused meals wait for a resume.
  router.post("/:id/pause", async (req, res) => {
    try {
      const plan = await loadPlan(req.params.id as string, req.authUser!.id);
      if (plan.status !== "active") throw new AppError(400, "Only a running plan can be paused.", "PLAN_NOT_ACTIVE");
      const slot = await slotCutoff(plan.mealSlot);
      await prisma.$transaction(async (tx) => {
        await tx.subscription.update({ where: { id: plan.id }, data: { status: "paused" } });
        await dropOpenMeals(tx, plan.id, slot);
        await syncPlan(tx, plan.id);
      });
      void notifyPlanChanged(plan.id, "paused");
      await sendPlan(res, plan.id);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/:id/resume", async (req, res) => {
    try {
      const plan = await loadPlan(req.params.id as string, req.authUser!.id);
      if (plan.status !== "paused") throw new AppError(400, "This plan isn't paused.", "PLAN_NOT_PAUSED");
      const slot = await slotCutoff(plan.mealSlot);
      await prisma.$transaction(async (tx) => {
        await tx.subscription.update({ where: { id: plan.id }, data: { status: "active" } });
        await fillPlan(tx, plan.id, firstOpenDate(slot));
      });
      void notifyPlanChanged(plan.id, "resumed");
      await sendPlan(res, plan.id);
    } catch (error) {
      sendError(res, error);
    }
  });

  // Ends a plan. An unpaid one is just dropped; a paid one's uncooked meals are refunded by the support team.
  router.post("/:id/cancel", async (req, res) => {
    try {
      const { reason } = cancelPlanSchema.parse(req.body ?? {});
      const customerId = req.authUser!.id;
      const plan = await prisma.subscription.findFirst({
        where: { id: req.params.id as string, customerId },
        include: planInclude,
      });
      if (!plan) throw new AppError(404, "Meal plan not found", "NOT_FOUND");
      if (!["pending_payment", "active", "paused"].includes(plan.status)) {
        throw new AppError(400, "This plan has already ended.", "PLAN_ENDED");
      }
      const wasRunning = plan.status !== "pending_payment";
      const slots = await slotCutoffs();
      const slot = slots[plan.mealSlot];
      const paid = plan.payments.length > 0;

      const refundPaise = await prisma.$transaction(async (tx) => {
        await tx.subscription.update({
          where: { id: plan.id },
          data: { status: "cancelled", cancelledAt: new Date() },
        });
        if (!wasRunning) return 0;
        await dropOpenMeals(tx, plan.id, slot);
        // Meals not delivered yet and not cooking: scheduled days still open were removed above,
        // and a paused plan's unused meals were never on the calendar.
        const used = await tx.subscriptionMeal.count({
          where: { subscriptionId: plan.id, status: { in: COUNTED_MEAL_STATUSES } },
        });
        const unused = Math.max(0, plan.mealsTotal - used);
        await syncPlan(tx, plan.id);
        const refund = paid ? unused * plan.mealPricePaise : 0;
        if (refund > 0) {
          await tx.supportTicket.create({
            data: {
              requesterId: customerId,
              subject: "Meal plan refund",
              priority: "high",
              body: [
                `Cancelled ${plan.mealsTotal}-meal ${plan.mealSlot} plan from ${plan.partner.businessName} (plan ${plan.id}).`,
                `Refund ${unused} unused meals × ₹${plan.mealPricePaise / 100} = ₹${refund / 100} to the original payment method.`,
                reason ? `Reason: ${reason}` : null,
              ]
                .filter(Boolean)
                .join("\n"),
            },
          });
        }
        return refund;
      });

      await writeAuditLog({
        actorId: customerId,
        action: "subscription.cancelled",
        entityType: "subscription",
        entityId: plan.id,
        metadata: { refundPaise, reason: reason ?? null },
        ip: req.ip,
      });
      if (wasRunning) void notifyPlanChanged(plan.id, "cancelled");
      res.json({ refundPaise });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
