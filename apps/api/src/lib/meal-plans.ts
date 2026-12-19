import type { MealSlot, MealSlotCode, PlanMealStatus, PlanType, Prisma } from "@prisma/client";
import { cancellationDeadline, indiaToday } from "./cancellation.js";
import { prisma } from "./prisma.js";

/**
 * Meal plans: a customer pays once for 7 or 30 daily meals from one nearby kitchen, in one meal slot.
 * Each day's meal is a `SubscriptionMeal` row. Until the slot's order cut-off the customer can skip a day,
 * which adds a day at the end, so no paid meal is lost. Pausing removes the days still open; resuming
 * adds them back from the next open day. The kitchen marks each day out for delivery, delivered or missed.
 */

export const PLAN_MEALS: Record<PlanType, number> = { weekly: 7, monthly: 30 };
/** Monthly plans are this much cheaper per meal. */
export const MONTHLY_DISCOUNT_PERCENT = 10;
/** What a kitchen can charge for one plan meal: ₹40 – ₹500. */
export const PLAN_MEAL_PRICE = { minPaise: 4000, maxPaise: 50_000 };
/** How far ahead a plan can start. */
export const MAX_START_DAYS = 14;

/** Meals that count towards the plan (a skipped day is replaced by a later one). */
export const COUNTED_MEAL_STATUSES: PlanMealStatus[] = ["scheduled", "out_for_delivery", "delivered", "missed"];
const USED_MEAL_STATUSES: PlanMealStatus[] = ["delivered", "missed"];

export type PlanQuote = {
  planType: PlanType;
  meals: number;
  mealPricePaise: number;
  totalPaise: number;
  /** Against buying the same meals at the kitchen's plan price one by one. */
  savingsPaise: number;
};

export function quotePlan(planType: PlanType, kitchenMealPricePaise: number): PlanQuote {
  const meals = PLAN_MEALS[planType];
  // Whole rupees, so prices read cleanly.
  const mealPricePaise =
    planType === "monthly"
      ? Math.round((kitchenMealPricePaise * (100 - MONTHLY_DISCOUNT_PERCENT)) / 100 / 100) * 100
      : kitchenMealPricePaise;
  return {
    planType,
    meals,
    mealPricePaise,
    totalPaise: mealPricePaise * meals,
    savingsPaise: (kitchenMealPricePaise - mealPricePaise) * meals,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);
/** "2026-12-18" for a `@db.Date` value. */
export const isoDate = (date: Date) => date.toISOString().slice(0, 10);

export type SlotCutoff = Pick<MealSlot, "cutoffHour" | "cutoffMinute" | "cutoffPrevDay">;

/** Used when the meal slot rows are missing, matching the seeded slots. */
export const DEFAULT_CUTOFFS: Record<MealSlotCode, SlotCutoff> = {
  breakfast: { cutoffHour: 21, cutoffMinute: 0, cutoffPrevDay: true },
  lunch: { cutoffHour: 9, cutoffMinute: 0, cutoffPrevDay: false },
  dinner: { cutoffHour: 15, cutoffMinute: 0, cutoffPrevDay: false },
};

/** The last moment the meal on `date` can be skipped: the slot's order cut-off. */
export function mealCutoff(date: Date, slot: SlotCutoff): Date {
  return cancellationDeadline(date, slot, 0)!;
}

export function isChangeable(date: Date, slot: SlotCutoff, now = new Date()): boolean {
  return now < mealCutoff(date, slot);
}

/** The first day whose meal the kitchen can still plan for. */
export function firstOpenDate(slot: SlotCutoff, now = new Date()): Date {
  let date = indiaToday(now);
  while (!isChangeable(date, slot, now)) date = addDays(date, 1);
  return date;
}

/** `count` days from `from` on, leaving out days the plan already has. */
export function freeDates(from: Date, count: number, taken: Iterable<string>): Date[] {
  const used = new Set(taken);
  const dates: Date[] = [];
  for (let date = from; dates.length < count; date = addDays(date, 1)) {
    if (!used.has(isoDate(date))) dates.push(date);
  }
  return dates;
}

export async function slotCutoff(code: MealSlotCode, db: Prisma.TransactionClient = prisma): Promise<SlotCutoff> {
  const slot = await db.mealSlot.findUnique({ where: { code } });
  return slot ?? DEFAULT_CUTOFFS[code];
}

export async function slotCutoffs(): Promise<Record<MealSlotCode, SlotCutoff & { displayName: string }>> {
  const rows = await prisma.mealSlot.findMany();
  const names: Record<MealSlotCode, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
  const result = {} as Record<MealSlotCode, SlotCutoff & { displayName: string }>;
  for (const code of Object.keys(DEFAULT_CUTOFFS) as MealSlotCode[]) {
    const row = rows.find((r) => r.code === code);
    result[code] = row ?? { ...DEFAULT_CUTOFFS[code], displayName: names[code] };
  }
  return result;
}

/**
 * Adds days until the plan has all its meals, from `from` on, then updates its counts.
 * Call inside a transaction, after skipping a day, resuming, or activating a plan.
 */
export async function fillPlan(tx: Prisma.TransactionClient, subscriptionId: string, from: Date): Promise<void> {
  const sub = await tx.subscription.findUniqueOrThrow({
    where: { id: subscriptionId },
    select: { mealsTotal: true, meals: { select: { date: true, status: true } } },
  });
  const counted = sub.meals.filter((m) => COUNTED_MEAL_STATUSES.includes(m.status)).length;
  const missing = sub.mealsTotal - counted;
  if (missing > 0) {
    const dates = freeDates(from, missing, sub.meals.map((m) => isoDate(m.date)));
    await tx.subscriptionMeal.createMany({ data: dates.map((date) => ({ subscriptionId, date })) });
  }
  await syncPlan(tx, subscriptionId);
}

/** Recounts the meals left and the last day; a plan with every meal used is finished (`expired`). */
export async function syncPlan(tx: Prisma.TransactionClient, subscriptionId: string): Promise<void> {
  const sub = await tx.subscription.findUniqueOrThrow({
    where: { id: subscriptionId },
    select: { status: true, mealsTotal: true, meals: { select: { date: true, status: true } } },
  });
  const used = sub.meals.filter((m) => USED_MEAL_STATUSES.includes(m.status)).length;
  const counted = sub.meals.filter((m) => COUNTED_MEAL_STATUSES.includes(m.status));
  const last = counted.reduce<Date | null>((max, m) => (!max || m.date > max ? m.date : max), null);
  const remaining = Math.max(0, sub.mealsTotal - used);
  await tx.subscription.update({
    where: { id: subscriptionId },
    data: {
      mealsRemaining: remaining,
      ...(last ? { endDate: last } : {}),
      ...(remaining === 0 && sub.status === "active" ? { status: "expired" } : {}),
    },
  });
}

/** Removes the days that are still open (not yet past their cut-off). Returns how many. */
export async function dropOpenMeals(
  tx: Prisma.TransactionClient,
  subscriptionId: string,
  slot: SlotCutoff,
  now = new Date(),
): Promise<number> {
  const { count } = await tx.subscriptionMeal.deleteMany({
    where: { subscriptionId, status: { in: ["scheduled", "skipped"] }, date: { gte: firstOpenDate(slot, now) } },
  });
  return count;
}

/**
 * Turns a paid plan on: its days start on the chosen start date, or the first open day if that has passed.
 * Returns false when the plan was not waiting for payment.
 */
export async function activatePlan(tx: Prisma.TransactionClient, subscriptionId: string, now = new Date()): Promise<boolean> {
  const sub = await tx.subscription.findUnique({
    where: { id: subscriptionId },
    include: { _count: { select: { meals: true } } },
  });
  // A payment can arrive after an unpaid plan was dropped (e.g. a slow UPI confirmation): the customer
  // paid, so the plan starts anyway.
  const droppedUnpaid = sub?.status === "cancelled" && sub._count.meals === 0;
  if (!sub || (sub.status !== "pending_payment" && !droppedUnpaid)) return false;
  const slot = await slotCutoff(sub.mealSlot, tx);
  const open = firstOpenDate(slot, now);
  const start = sub.startDate > open ? sub.startDate : open;
  await tx.subscription.update({
    where: { id: sub.id },
    data: { status: "active", startDate: start, cancelledAt: null },
  });
  await fillPlan(tx, sub.id, start);
  return true;
}

/** Unpaid plans are dropped after this long. */
export const PLAN_PAYMENT_WINDOW_MS = 30 * 60 * 1000;

export async function expireUnpaidPlans(customerId: string, now = new Date()): Promise<void> {
  await prisma.subscription.updateMany({
    where: {
      customerId,
      status: "pending_payment",
      createdAt: { lt: new Date(now.getTime() - PLAN_PAYMENT_WINDOW_MS) },
    },
    data: { status: "cancelled", cancelledAt: now },
  });
}
