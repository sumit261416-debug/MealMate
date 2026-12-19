import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { BottomSheet, Button, colors, enter, layout, radius, shadow, Tap, useSheet } from '@mealmate/ui';

import { CustomerService, payForPlan, type MealPlan, type PlanMeal } from '@/lib/api';
import { rupees, SLOT_TIMES } from '@/lib/orders';
import {
  cutoffLabel,
  dayOfMonth,
  friendlyDay,
  MEAL_STATUS,
  PLAN_STATUS,
  planName,
  shortDate,
  SLOT_ICONS,
  todayIso,
  weekdayShort,
} from '@/lib/plans';

type Props = {
  plan: MealPlan;
  index: number;
  /** The plan changed on the server: show this copy (or reload everything when undefined). */
  onChanged: (plan?: MealPlan) => void;
};

/** One of the customer's running plans: progress, the coming days, and what they can do with it. */
export function PlanCard({ plan, index, onChanged }: Props) {
  const alert = useSheet();
  const [day, setDay] = useState<PlanMeal>();
  const [busy, setBusy] = useState<string>();
  const status = PLAN_STATUS[plan.status];
  const today = todayIso();
  const upcoming = plan.meals.filter((m) => m.date >= today);
  const done = plan.mealsTotal - plan.mealsRemaining;
  const progress = plan.mealsTotal ? done / plan.mealsTotal : 0;

  async function run(what: string, action: () => Promise<MealPlan | void>) {
    setBusy(what);
    try {
      const fresh = await action();
      onChanged(fresh ?? undefined);
    } catch (e) {
      alert("That didn't work", e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(undefined);
    }
  }

  function pay() {
    void run('pay', async () => {
      const outcome = await payForPlan(plan.id);
      if (outcome === 'paid') {
        alert('Your plan is on! 🎉', startedMessage(plan), [{ text: 'Great' }], { icon: 'checkmark' });
      } else if (outcome === 'processing') {
        alert('Confirming your payment', "Your bank is still confirming it. We'll start the plan as soon as it does.");
      } else if (outcome === 'failed') {
        alert('Payment failed', 'No money was taken. You can try again.');
      } else if (outcome === 'closed') {
        alert('Plan expired', "This plan wasn't paid in time. Please choose it again below.");
      }
    });
  }

  function pause() {
    alert(
      'Pause this plan?',
      `No tiffins from the next open day. Your ${plan.mealsRemaining} meals left stay safe; resume whenever you're back.`,
      [
        { text: 'Keep it running', style: 'cancel' },
        { text: 'Pause plan', onPress: () => void run('pause', () => CustomerService.pausePlan(plan.id)) },
      ],
      { icon: 'pause', tone: 'warning' },
    );
  }

  function cancel() {
    if (plan.status === 'pending_payment') {
      void run('cancel', async () => {
        await CustomerService.cancelPlan(plan.id);
      });
      return;
    }
    const refund = plan.refundablePaise;
    alert(
      'Cancel this plan?',
      refund > 0
        ? `${rupees(refund)} for the meals not cooked yet goes back to your original payment method within 5–7 working days.`
        : 'Meals already being cooked will still be delivered.',
      [
        { text: 'Keep my plan', style: 'cancel' },
        {
          text: 'Cancel plan',
          style: 'destructive',
          onPress: () =>
            void run('cancel', async () => {
              const { refundPaise } = await CustomerService.cancelPlan(plan.id);
              alert(
                'Plan cancelled',
                refundPaise > 0
                  ? `We've asked for your ${rupees(refundPaise)} refund. You'll see it under Help & support.`
                  : 'Your plan has ended.',
              );
            }),
        },
      ],
    );
  }

  return (
    <Animated.View entering={enter(index)} layout={layout} style={styles.card}>
      <View style={styles.head}>
        <View style={styles.slotBadge}>
          <Ionicons name={SLOT_ICONS[plan.mealSlot]} size={22} color={colors.brand} />
        </View>
        <View style={styles.headText}>
          <Text style={styles.kitchen} numberOfLines={1}>
            {plan.kitchen.businessName}
          </Text>
          <Text style={styles.meta}>
            {plan.slotName} · {planName(plan)} · {rupees(plan.pricePaise)}
          </Text>
        </View>
        <View style={[styles.pill, { backgroundColor: status.bg }]}>
          <Ionicons name={status.icon} size={12} color={status.color} />
          <Text style={[styles.pillText, { color: status.color }]}>{status.label}</Text>
        </View>
      </View>

      {plan.status === 'pending_payment' ? (
        <View style={styles.pending}>
          <Text style={styles.pendingText}>
            Pay to start your {plan.mealsTotal} {plan.slotName.toLowerCase()}s from {friendlyDay(plan.startDate)}. Unpaid
            plans are held for 30 minutes.
          </Text>
          <View style={styles.actions}>
            <Button title={`Pay ${rupees(plan.pricePaise)}`} icon="card-outline" onPress={pay} loading={busy === 'pay'} style={styles.flex} />
            <Button title="Discard" variant="ghost" onPress={cancel} loading={busy === 'cancel'} />
          </View>
        </View>
      ) : (
        <>
          <View style={styles.progressRow}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
            </View>
            <Text style={styles.progressText}>
              <Text style={styles.strong}>{plan.mealsRemaining}</Text> of {plan.mealsTotal} left
            </Text>
          </View>

          {plan.nextMeal ? (
            <View style={styles.next}>
              <Ionicons name={MEAL_STATUS[plan.nextMeal.status].icon} size={18} color={colors.brandDark} />
              <Text style={styles.nextText}>
                {plan.nextMeal.status === 'out_for_delivery' ? 'On the way: ' : 'Next tiffin: '}
                <Text style={styles.strong}>{friendlyDay(plan.nextMeal.date)}</Text> · {SLOT_TIMES[plan.mealSlot]}
              </Text>
            </View>
          ) : plan.status === 'paused' ? (
            <View style={[styles.next, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="pause" size={18} color={colors.accent} />
              <Text style={styles.nextText}>Paused. Resume to get your {plan.mealsRemaining} meals.</Text>
            </View>
          ) : null}

          {upcoming.length > 0 && (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
                {upcoming.map((meal) => {
                  const look = MEAL_STATUS[meal.status];
                  const isToday = meal.date === today;
                  return (
                    <Tap key={meal.id} onPress={() => setDay(meal)} style={[styles.day, isToday && styles.dayToday]}>
                      <Text style={[styles.dayName, isToday && styles.dayNameToday]}>{isToday ? 'Today' : weekdayShort(meal.date)}</Text>
                      <Text style={[styles.dayNum, meal.status === 'skipped' && styles.dayNumSkipped]}>{dayOfMonth(meal.date)}</Text>
                      <View style={[styles.dayDot, { backgroundColor: look.bg }]}>
                        <Ionicons name={look.icon} size={11} color={look.color} />
                      </View>
                    </Tap>
                  );
                })}
              </ScrollView>
              {plan.status === 'active' && (
                <Text style={styles.hint}>Tap a day to skip it. Skipped meals are added at the end of your plan.</Text>
              )}
            </>
          )}

          {plan.address && (
            <View style={styles.addressRow}>
              <Ionicons name="location-outline" size={15} color={colors.muted} />
              <Text style={styles.address} numberOfLines={1}>
                {[plan.address.pgName, plan.address.roomFlat && `Room ${plan.address.roomFlat}`, plan.address.line1]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
          )}

          <View style={styles.actions}>
            {plan.status === 'active' ? (
              <Button title="Pause" icon="pause-outline" variant="secondary" onPress={pause} loading={busy === 'pause'} style={styles.flex} />
            ) : (
              <Button
                title="Resume plan"
                icon="play-outline"
                onPress={() => void run('resume', () => CustomerService.resumePlan(plan.id))}
                loading={busy === 'resume'}
                style={styles.flex}
              />
            )}
            <Button title="Cancel plan" variant="ghost" onPress={cancel} loading={busy === 'cancel'} />
          </View>
        </>
      )}

      <DaySheet plan={plan} meal={day} onClose={() => setDay(undefined)} onChanged={onChanged} />
    </Animated.View>
  );
}

function startedMessage(plan: MealPlan) {
  return `Your first ${plan.slotName.toLowerCase()} from ${plan.kitchen.businessName} arrives ${friendlyDay(plan.startDate).toLowerCase()}, ${SLOT_TIMES[plan.mealSlot]}.`;
}

/** One day of a plan: what happens that day, and skipping it or bringing it back. */
function DaySheet({
  plan,
  meal,
  onClose,
  onChanged,
}: {
  plan: MealPlan;
  meal?: PlanMeal;
  onClose: () => void;
  onChanged: (plan?: MealPlan) => void;
}) {
  const [saving, setSaving] = useState(false);
  // Shown inside the sheet: an alert sheet would open underneath it.
  const [problem, setProblem] = useState<string>();
  // Keep showing the day while the sheet slides away.
  const [shown, setShown] = useState<PlanMeal>();
  if (meal && meal !== shown) {
    setShown(meal);
    setProblem(undefined);
  }
  const current = meal ?? shown;
  if (!current) return null;
  const look = MEAL_STATUS[current.status];

  async function change(action: 'skip' | 'unskip') {
    setSaving(true);
    setProblem(undefined);
    try {
      const fresh =
        action === 'skip'
          ? await CustomerService.skipPlanDay(plan.id, current!.date)
          : await CustomerService.unskipPlanDay(plan.id, current!.date);
      onChanged(fresh);
      onClose();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Couldn't change this day. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const canSkip = current.changeable && current.status === 'scheduled';
  const canBringBack = current.changeable && current.status === 'skipped';
  const why =
    plan.status !== 'active'
      ? 'Resume your plan to change its days.'
      : current.status === 'scheduled' || current.status === 'skipped'
        ? current.changeable
          ? `You can change this until ${cutoffLabel(current.cutoffAt)}.`
          : 'The cut-off has passed: the kitchen is already planning this meal.'
        : null;

  return (
    <BottomSheet
      visible={!!meal}
      onClose={onClose}
      icon="calendar"
      title={shortDate(current.date)}
      subtitle={`${plan.slotName} from ${plan.kitchen.businessName} · ${SLOT_TIMES[plan.mealSlot]}`}
      footer={
        canSkip ? (
          <Button title="Skip this day" icon="remove-circle-outline" variant="secondary" onPress={() => change('skip')} loading={saving} />
        ) : canBringBack ? (
          <Button title="Bring this meal back" icon="refresh" onPress={() => change('unskip')} loading={saving} />
        ) : (
          <Button title="Close" variant="ghost" onPress={onClose} />
        )
      }
    >
      <View style={styles.sheetBody}>
        <View style={[styles.sheetStatus, { backgroundColor: look.bg }]}>
          <Ionicons name={look.icon} size={18} color={look.color} />
          <Text style={[styles.sheetStatusText, { color: look.color }]}>{look.label}</Text>
        </View>
        {current.status === 'scheduled' && (
          <Text style={styles.sheetText}>
            Eating out that day? Skip it and we'll add a meal at the end of your plan, so nothing you paid for is lost.
          </Text>
        )}
        {current.status === 'skipped' && (
          <Text style={styles.sheetText}>This day is skipped and a meal was added at the end of your plan.</Text>
        )}
        {problem && (
          <View style={[styles.sheetNote, { backgroundColor: colors.dangerSoft }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={[styles.sheetNoteText, { color: colors.danger }]}>{problem}</Text>
          </View>
        )}
        {why && (
          <View style={styles.sheetNote}>
            <Ionicons name="time-outline" size={16} color={colors.muted} />
            <Text style={styles.sheetNoteText}>{why}</Text>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, gap: 14, ...shadow },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  slotBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headText: { flex: 1, gap: 2 },
  kitchen: { fontSize: 16, fontWeight: '800', color: colors.text },
  meta: { fontSize: 12.5, color: colors.muted, fontWeight: '600' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill },
  pillText: { fontSize: 11, fontWeight: '800' },
  pending: { gap: 12 },
  pendingText: { fontSize: 13, lineHeight: 19, color: colors.text },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.line, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: colors.brand },
  progressText: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  strong: { fontWeight: '800', color: colors.text },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.brandSoft,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  nextText: { flex: 1, fontSize: 13, color: colors.brandDark },
  days: { gap: 8, paddingRight: 4 },
  day: {
    width: 52,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
  },
  dayToday: { borderColor: colors.brand, backgroundColor: colors.card },
  dayName: { fontSize: 11, fontWeight: '700', color: colors.muted },
  dayNameToday: { color: colors.brand },
  dayNum: { fontSize: 17, fontWeight: '800', color: colors.text },
  dayNumSkipped: { color: colors.muted, textDecorationLine: 'line-through' },
  dayDot: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 11.5, color: colors.muted, marginTop: -6 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  address: { flex: 1, fontSize: 12.5, color: colors.muted },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  sheetBody: { paddingTop: 14, gap: 12 },
  sheetStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  sheetStatusText: { fontSize: 13, fontWeight: '800' },
  sheetText: { fontSize: 14, lineHeight: 20, color: colors.text },
  sheetNote: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bg, borderRadius: radius.sm, padding: 10 },
  sheetNoteText: { flex: 1, fontSize: 12.5, color: colors.muted },
});
