import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { BottomSheet, Button, colors, enter, layout, radius, shadow, Tap, useSheet } from '@mealmate/ui';

import {
  addressPoint,
  CustomerService,
  formatDistance,
  payForPlan,
  type CustomerAddress,
  type Kitchen,
  type MealPlan,
  type MealSlotCode,
  type PlanOverview,
  type PlanType,
} from '@/lib/api';
import { rupees, SLOT_TIMES } from '@/lib/orders';
import { addDaysIso, dayOfMonth, friendlyDay, SLOT_ICONS, SLOT_NAMES, weekdayShort } from '@/lib/plans';

type Props = {
  overview: PlanOverview;
  addresses: CustomerAddress[];
  /** The address picked on the home screen, if any. */
  preferredAddressId?: string;
  /** A plan was bought (or saved unpaid): reload the screen. */
  onDone: () => void;
};

const START_CHOICES = 7;

/** Choosing a new plan, step by step: kitchen, length, meal, start day, address. Ends in payment. */
export function PlanBuilder({ overview, addresses, preferredAddressId, onDone }: Props) {
  const alert = useSheet();
  const pinned = useMemo(() => addresses.filter((a) => addressPoint(a)), [addresses]);
  const [addressId, setAddressId] = useState<string>();
  const [choosingAddress, setChoosingAddress] = useState(false);
  const [kitchens, setKitchens] = useState<Kitchen[]>();
  const [radiusMeters, setRadiusMeters] = useState(1000);
  const [kitchenId, setKitchenId] = useState<string>();
  const [planType, setPlanType] = useState<PlanType>('monthly');
  const [slot, setSlot] = useState<MealSlotCode>();
  const [startDate, setStartDate] = useState<string>();
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Default address: the one chosen on the home screen, else the default.
  useEffect(() => {
    if (addressId && pinned.some((a) => a.id === addressId)) return;
    setAddressId((pinned.find((a) => a.id === preferredAddressId) ?? pinned.find((a) => a.isDefault) ?? pinned[0])?.id);
  }, [pinned, preferredAddressId, addressId]);

  const address = pinned.find((a) => a.id === addressId);

  // Kitchens that sell plans near the address.
  useEffect(() => {
    const point = addressPoint(address);
    if (!point) return;
    let stale = false;
    setKitchens(undefined);
    CustomerService.getKitchens(point)
      .then((search) => {
        if (stale) return;
        const withPlans = search.kitchens.filter((k) => k.plans);
        setKitchens(withPlans);
        setRadiusMeters(search.radiusMeters);
        setKitchenId((current) => (withPlans.some((k) => k.id === current) ? current : withPlans[0]?.id));
      })
      .catch(() => !stale && setKitchens([]));
    return () => {
      stale = true;
    };
  }, [address]);

  const kitchen = kitchens?.find((k) => k.id === kitchenId);
  // Meals the customer already has a running plan for can't be bought twice.
  const taken = new Set(
    overview.plans.filter((p) => p.status === 'active' || p.status === 'paused').map((p) => p.mealSlot),
  );
  const slots = kitchen?.plans?.slots ?? [];
  const openSlots = slots.filter((s) => !taken.has(s));

  useEffect(() => {
    if (!slot || !openSlots.includes(slot)) setSlot(openSlots.includes('lunch') ? 'lunch' : openSlots[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kitchenId, openSlots.join()]);

  const firstDate = overview.slots.find((s) => s.code === slot)?.firstDate;
  const changesUntil = overview.slots.find((s) => s.code === slot)?.changesUntil;
  const startChoices = firstDate ? Array.from({ length: START_CHOICES }, (_, i) => addDaysIso(firstDate, i)) : [];

  useEffect(() => {
    if (!startDate || !startChoices.includes(startDate)) setStartDate(startChoices[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstDate]);

  const quote = kitchen?.plans?.options.find((o) => o.planType === planType);
  const ready = !!(address && kitchen && quote && slot && startDate);

  async function start() {
    if (!ready) return;
    setSubmitting(true);
    let plan: MealPlan | undefined;
    try {
      plan = await CustomerService.createPlan({
        partnerId: kitchen.id,
        addressId: address.id,
        planType,
        mealSlot: slot,
        startDate,
        notes: notes.trim() || undefined,
      });
      const outcome = await payForPlan(plan.id);
      if (outcome === 'paid') {
        alert(
          'Your plan is on! 🎉',
          `${quote.meals} ${SLOT_NAMES[slot].toLowerCase()}s from ${kitchen.businessName}. Your first tiffin arrives ${friendlyDay(startDate).toLowerCase()}, ${SLOT_TIMES[slot]}.`,
          [{ text: 'Great' }],
          { icon: 'checkmark' },
        );
        setNotes('');
      } else if (outcome === 'processing') {
        alert('Confirming your payment', "Your bank is still confirming it. We'll start the plan as soon as it does.");
      } else if (outcome === 'failed') {
        alert('Payment failed', 'No money was taken. Tap "Pay" on your plan above to try again.');
      } else if (outcome === 'cancelled') {
        alert('Payment not completed', 'We saved your plan for 30 minutes. Tap "Pay" on it above when you are ready.');
      }
    } catch (e) {
      alert("Couldn't start the plan", e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSubmitting(false);
      if (plan) onDone();
    }
  }

  if (pinned.length === 0) {
    return (
      <Empty
        icon="home-outline"
        title="Add your PG / hostel first"
        text="Plans are delivered to one address. Add it from the location bar on the Tiffins tab."
      />
    );
  }

  return (
    <Animated.View layout={layout} style={styles.wrap}>
      {/* Where */}
      <Step n={1} title="Deliver to" index={0}>
        <Tap style={styles.addressCard} onPress={() => setChoosingAddress(true)}>
          <View style={styles.addressIcon}>
            <Ionicons name="home" size={18} color={colors.brand} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.addressName}>{address?.pgName || address?.label || 'My address'}</Text>
            <Text style={styles.addressLine} numberOfLines={1}>
              {[address?.roomFlat && `Room ${address.roomFlat}`, address?.line1].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {pinned.length > 1 && <Text style={styles.change}>Change</Text>}
        </Tap>
      </Step>

      {/* Kitchen */}
      <Step n={2} title="Pick a kitchen" index={1}>
        {!kitchens ? (
          <ActivityIndicator color={colors.brand} style={styles.loading} />
        ) : kitchens.length === 0 ? (
          <Empty
            icon="storefront-outline"
            title="No meal plans here yet"
            text={`No kitchen within ${formatDistance(radiusMeters)} of ${address?.pgName || 'this address'} sells plans yet. Try another address, or order tiffins one by one from the Tiffins tab.`}
          />
        ) : (
          <View style={styles.list}>
            {kitchens.map((k) => {
              const on = k.id === kitchenId;
              const weekly = k.plans!.options.find((o) => o.planType === 'weekly')!;
              return (
                <Tap key={k.id} onPress={() => setKitchenId(k.id)} style={[styles.option, on && styles.optionOn]}>
                  <View style={styles.optionHead}>
                    <Text style={styles.optionTitle} numberOfLines={1}>
                      {k.businessName}
                    </Text>
                    <Radio on={on} />
                  </View>
                  <Text style={styles.optionMeta}>
                    {formatDistance(k.distanceMeters)} away · from {rupees(weekly.mealPricePaise)}/meal
                  </Text>
                  {k.plans!.thali ? (
                    <View style={styles.thali}>
                      <Ionicons name="restaurant-outline" size={13} color={colors.brandDark} />
                      <Text style={styles.thaliText}>{k.plans!.thali}</Text>
                    </View>
                  ) : null}
                </Tap>
              );
            })}
          </View>
        )}
      </Step>

      {kitchen && (
        <>
          {/* Length */}
          <Step n={3} title="Choose your plan" index={2}>
            <View style={styles.row}>
              {kitchen.plans!.options.map((option) => {
                const on = option.planType === planType;
                return (
                  <Tap key={option.planType} onPress={() => setPlanType(option.planType)} style={[styles.plan, on && styles.planOn]}>
                    {option.savingsPaise > 0 ? (
                      <Text style={styles.save}>SAVE {rupees(option.savingsPaise)}</Text>
                    ) : (
                      <Text style={[styles.save, styles.trial]}>TRY IT</Text>
                    )}
                    <Text style={[styles.planDays, on && styles.planDaysOn]}>{option.meals}</Text>
                    <Text style={[styles.planUnit, on && styles.planUnitOn]}>days</Text>
                    <Text style={[styles.planPrice, on && styles.planPriceOn]}>{rupees(option.totalPaise)}</Text>
                    <Text style={[styles.planEach, on && styles.planEachOn]}>{rupees(option.mealPricePaise)} a meal</Text>
                  </Tap>
                );
              })}
            </View>
          </Step>

          {/* Meal */}
          <Step n={4} title="Which meal?" index={3}>
            {openSlots.length === 0 ? (
              <Empty
                icon="checkmark-done-outline"
                title="You're covered"
                text={`You already have a plan for every meal ${kitchen.businessName} offers.`}
              />
            ) : (
              <View style={styles.row}>
                {slots.map((code) => {
                  const on = code === slot;
                  const disabled = taken.has(code);
                  return (
                    <Tap
                      key={code}
                      disabled={disabled}
                      onPress={() => setSlot(code)}
                      style={[styles.slot, on && styles.slotOn, disabled && styles.disabled]}
                    >
                      <Ionicons name={SLOT_ICONS[code]} size={20} color={on ? colors.onDark : colors.brand} />
                      <Text style={[styles.slotName, on && styles.textOnDark]}>{SLOT_NAMES[code]}</Text>
                      <Text style={[styles.slotTime, on && styles.textOnDarkMuted]}>
                        {disabled ? 'You have one' : SLOT_TIMES[code]}
                      </Text>
                    </Tap>
                  );
                })}
              </View>
            )}
          </Step>

          {slot && openSlots.length > 0 && (
            <>
              {/* Start */}
              <Step n={5} title="Start from" index={4}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dates}>
                  {startChoices.map((iso) => {
                    const on = iso === startDate;
                    const near = friendlyDay(iso);
                    return (
                      <Tap key={iso} onPress={() => setStartDate(iso)} style={[styles.date, on && styles.dateOn]}>
                        <Text style={[styles.dateDay, on && styles.textOnDarkMuted]}>
                          {near === 'Today' || near === 'Tomorrow' ? near : weekdayShort(iso)}
                        </Text>
                        <Text style={[styles.dateNum, on && styles.textOnDark]}>{dayOfMonth(iso)}</Text>
                      </Tap>
                    );
                  })}
                </ScrollView>
                {changesUntil && (
                  <Text style={styles.hint}>
                    Skip any day until {changesUntil}. Skipped meals move to the end of your plan.
                  </Text>
                )}
              </Step>

              {/* Note */}
              <Step n={6} title="Note for the kitchen" optional index={5}>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="e.g. Less spicy, no onion, extra roti"
                  placeholderTextColor={colors.muted}
                  maxLength={200}
                  style={styles.input}
                />
              </Step>

              {/* Summary */}
              {quote && startDate && (
                <Animated.View entering={enter(6)} style={styles.summary}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>
                      {quote.meals} {SLOT_NAMES[slot].toLowerCase()}s · {kitchen.businessName}
                    </Text>
                    <Text style={styles.summaryValue}>{rupees(quote.totalPaise)}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Delivery to your door</Text>
                    <Text style={[styles.summaryValue, styles.free]}>FREE</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>
                      {friendlyDay(startDate)} → {friendlyDay(addDaysIso(startDate, quote.meals - 1))}
                    </Text>
                    {quote.savingsPaise > 0 && <Text style={styles.saved}>You save {rupees(quote.savingsPaise)}</Text>}
                  </View>
                  <Button
                    title={`Pay ${rupees(quote.totalPaise)} & start plan`}
                    icon="lock-closed"
                    onPress={start}
                    loading={submitting}
                    disabled={!ready}
                    style={styles.pay}
                  />
                  <Text style={styles.secure}>Secure payment · Pause or cancel anytime</Text>
                </Animated.View>
              )}
            </>
          )}
        </>
      )}

      <BottomSheet
        visible={choosingAddress}
        onClose={() => setChoosingAddress(false)}
        icon="home"
        title="Deliver my plan to"
        subtitle="Kitchens within 1 km of this address can deliver your plan."
      >
        <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
          {pinned.map((a) => {
            const on = a.id === addressId;
            return (
              <Tap
                key={a.id}
                onPress={() => {
                  setAddressId(a.id);
                  setChoosingAddress(false);
                }}
                style={[styles.option, on && styles.optionOn]}
              >
                <View style={styles.optionHead}>
                  <Text style={styles.optionTitle}>{a.pgName || a.label || 'Address'}</Text>
                  <Radio on={on} />
                </View>
                <Text style={styles.optionMeta} numberOfLines={2}>
                  {[a.roomFlat && `Room ${a.roomFlat}`, a.line1].filter(Boolean).join(' · ')}
                </Text>
              </Tap>
            );
          })}
        </ScrollView>
      </BottomSheet>
    </Animated.View>
  );
}

function Step({
  n,
  title,
  optional,
  index,
  children,
}: {
  n: number;
  title: string;
  optional?: boolean;
  index: number;
  children: React.ReactNode;
}) {
  return (
    <Animated.View entering={enter(index)} layout={layout} style={styles.step}>
      <View style={styles.stepHead}>
        <View style={styles.stepNum}>
          <Text style={styles.stepNumText}>{n}</Text>
        </View>
        <Text style={styles.stepTitle}>{title}</Text>
        {optional && <Text style={styles.optional}>Optional</Text>}
      </View>
      {children}
    </Animated.View>
  );
}

function Radio({ on }: { on: boolean }) {
  return <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>;
}

function Empty({ icon, title, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; text: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={26} color={colors.muted} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  flex: { flex: 1 },
  step: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, gap: 12, ...shadow },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.brandDark, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: colors.onDark, fontSize: 12, fontWeight: '800' },
  stepTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.text },
  optional: { fontSize: 11, fontWeight: '700', color: colors.muted },
  loading: { paddingVertical: 16 },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  addressIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  addressName: { fontSize: 14, fontWeight: '800', color: colors.text },
  addressLine: { fontSize: 12, color: colors.muted, marginTop: 2 },
  change: { fontSize: 13, fontWeight: '800', color: colors.brand },
  list: { gap: 8 },
  option: { padding: 12, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.card, gap: 4 },
  optionOn: { borderColor: colors.brand, backgroundColor: '#f3faf6' },
  optionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.text },
  optionMeta: { fontSize: 12.5, color: colors.muted },
  thali: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 4, backgroundColor: colors.brandSoft, borderRadius: radius.sm, padding: 8 },
  thaliText: { flex: 1, fontSize: 12, color: colors.brandDark, lineHeight: 17 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.brand },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand },
  row: { flexDirection: 'row', gap: 8 },
  plan: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 22,
    paddingBottom: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  planOn: { backgroundColor: colors.brandDark, borderColor: colors.brandDark },
  save: {
    position: 'absolute',
    top: -1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    backgroundColor: colors.accentBright,
    color: colors.onDark,
    fontSize: 10,
    fontWeight: '900',
    overflow: 'hidden',
  },
  trial: { backgroundColor: colors.brandSoft, color: colors.brand },
  planDays: { fontSize: 30, fontWeight: '900', color: colors.text },
  planDaysOn: { color: colors.onDark },
  planUnit: { fontSize: 12, fontWeight: '700', color: colors.muted, marginTop: -4 },
  planUnitOn: { color: colors.onDarkMuted },
  planPrice: { fontSize: 17, fontWeight: '800', color: colors.text, marginTop: 8 },
  planPriceOn: { color: colors.onDark },
  planEach: { fontSize: 11.5, color: colors.muted },
  planEachOn: { color: colors.onDarkMuted },
  slot: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.line },
  slotOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  slotName: { fontSize: 14, fontWeight: '800', color: colors.text },
  slotTime: { fontSize: 11, color: colors.muted },
  disabled: { opacity: 0.45 },
  textOnDark: { color: colors.onDark },
  textOnDarkMuted: { color: colors.onDarkMuted },
  dates: { gap: 8 },
  date: { width: 58, alignItems: 'center', paddingVertical: 10, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.line, gap: 2 },
  dateOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  dateDay: { fontSize: 11, fontWeight: '700', color: colors.muted },
  dateNum: { fontSize: 19, fontWeight: '800', color: colors.text },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.text,
  },
  summary: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, gap: 8, borderWidth: 1.5, borderColor: colors.brand, ...shadow },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  summaryLabel: { flex: 1, fontSize: 13, color: colors.muted },
  summaryValue: { fontSize: 15, fontWeight: '800', color: colors.text },
  free: { color: colors.brand, fontSize: 13 },
  saved: { fontSize: 12, fontWeight: '800', color: colors.accent },
  pay: { marginTop: 6 },
  secure: { textAlign: 'center', fontSize: 11.5, color: colors.muted },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 14, paddingHorizontal: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  emptyText: { fontSize: 12.5, color: colors.muted, textAlign: 'center', lineHeight: 18 },
  sheetList: { flexGrow: 0 },
  sheetListContent: { paddingTop: 14, gap: 8 },
});
