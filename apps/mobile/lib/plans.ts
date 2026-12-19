import { colors, type IconName } from '@mealmate/ui';

import type { MealPlan, MealSlotCode, PlanMealStatus } from './api';

export const SLOT_ICONS: Record<MealSlotCode, IconName> = {
  breakfast: 'cafe-outline',
  lunch: 'sunny-outline',
  dinner: 'moon-outline',
};

export const SLOT_NAMES: Record<MealSlotCode, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };

type Look = { label: string; color: string; bg: string; icon: IconName };

export const PLAN_STATUS: Record<MealPlan['status'], Look> = {
  active: { label: 'Active', color: colors.brand, bg: colors.brandSoft, icon: 'checkmark-circle' },
  paused: { label: 'Paused', color: colors.accent, bg: colors.accentSoft, icon: 'pause-circle' },
  pending_payment: { label: 'Payment pending', color: colors.info, bg: colors.infoSoft, icon: 'card' },
  expired: { label: 'Completed', color: colors.muted, bg: colors.line, icon: 'trophy' },
  cancelled: { label: 'Cancelled', color: colors.danger, bg: colors.dangerSoft, icon: 'close-circle' },
};

export const MEAL_STATUS: Record<PlanMealStatus, Look> = {
  scheduled: { label: 'Coming up', color: colors.brand, bg: colors.brandSoft, icon: 'restaurant-outline' },
  skipped: { label: 'Skipped', color: colors.muted, bg: colors.line, icon: 'remove-circle-outline' },
  out_for_delivery: { label: 'On the way', color: colors.accent, bg: colors.accentSoft, icon: 'bicycle' },
  delivered: { label: 'Delivered', color: colors.onDark, bg: colors.brand, icon: 'checkmark' },
  missed: { label: 'Not delivered', color: colors.danger, bg: colors.dangerSoft, icon: 'alert' },
};

export const planName = (plan: Pick<MealPlan, 'planType'>) => (plan.planType === 'weekly' ? '7-day plan' : '30-day plan');

const DAY_MS = 24 * 60 * 60 * 1000;
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Today's date in India, "2026-12-18". */
export function todayIso(now = new Date()) {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export const addDaysIso = (iso: string, days: number) => new Date(asDate(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);

const part = (iso: string, options: Intl.DateTimeFormatOptions) =>
  asDate(iso).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });

/** "Sat" */
export const weekdayShort = (iso: string) => part(iso, { weekday: 'short' });
/** "20" */
export const dayOfMonth = (iso: string) => String(asDate(iso).getUTCDate());
/** "Sat, 20 Dec" */
export const shortDate = (iso: string) => part(iso, { weekday: 'short', day: 'numeric', month: 'short' });

/** "Today", "Tomorrow" or "Sat, 20 Dec". */
export function friendlyDay(iso: string, now = new Date()) {
  const today = todayIso(now);
  if (iso === today) return 'Today';
  if (iso === addDaysIso(today, 1)) return 'Tomorrow';
  return shortDate(iso);
}

/** "9:00 AM, Sat 20 Dec" for a cut-off moment. */
export function cutoffLabel(isoInstant: string) {
  const at = new Date(isoInstant);
  const time = at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const day = at.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  return `${time}, ${day}`;
}

/** Plans that still run (or wait to be paid), first; finished ones are history. */
export const isRunning = (plan: MealPlan) => ['active', 'paused', 'pending_payment'].includes(plan.status);
