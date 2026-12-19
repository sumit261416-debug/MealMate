import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import {
  AuthTabs,
  Button,
  colors,
  enter,
  type IconName,
  layout,
  Loading,
  Notice,
  radius,
  shadow,
  Tap,
  usePushReceived,
  useSheet,
} from '@mealmate/ui';

import type { MealSlotCode, PlanDeliveries, PlanDelivery, PlanMealStatus, PlanSettings, Subscriptions } from '@/lib/api';
import { formatInr } from '@/lib/format';
import { useSession } from '@/lib/session';
import { LIVE_POLL_MS, useResource } from '@/lib/use-resource';

const SLOT_ICONS: Record<MealSlotCode, IconName> = { breakfast: 'cafe', lunch: 'sunny', dinner: 'moon' };

const MEAL_LOOK: Record<PlanMealStatus, { label: string; color: string; bg: string }> = {
  scheduled: { label: 'To cook', color: colors.info, bg: colors.infoSoft },
  out_for_delivery: { label: 'On the way', color: colors.violet, bg: colors.violetSoft },
  delivered: { label: 'Delivered', color: colors.brand, bg: colors.brandSoft },
  missed: { label: 'Missed', color: colors.danger, bg: colors.dangerSoft },
  skipped: { label: 'Skipped', color: colors.muted, bg: colors.line },
};

const STATUS_LOOK: Record<Subscriptions['items'][number]['status'], { label: string; color: string; bg: string }> = {
  active: { label: 'Active', color: colors.brand, bg: colors.brandSoft },
  paused: { label: 'Paused', color: colors.accent, bg: colors.accentSoft },
  pending_payment: { label: 'Unpaid', color: colors.muted, bg: colors.line },
  expired: { label: 'Completed', color: colors.muted, bg: colors.line },
  cancelled: { label: 'Cancelled', color: colors.danger, bg: colors.dangerSoft },
};

/** "2026-12-18" in India, for today and tomorrow. */
function indiaIso(offsetDays = 0) {
  return new Date(Date.now() + 330 * 60 * 1000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

const dayText = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function MealPlansScreen() {
  const [tab, setTab] = useState<'deliveries' | 'subscribers'>('deliveries');
  const [day, setDay] = useState(0);
  const date = indiaIso(day);
  const settings = useResource<PlanSettings>('/subscriptions/settings');
  const deliveries = useResource<PlanDeliveries>(`/subscriptions/deliveries?date=${date}`, LIVE_POLL_MS);
  const subscribers = useResource<Subscriptions>('/subscriptions');
  usePushReceived((data) => {
    if (data.type === 'plan') {
      void deliveries.reload();
      void subscribers.reload();
    }
  });

  const refreshing = deliveries.refreshing || subscribers.refreshing;
  const refresh = () => {
    void deliveries.refresh();
    void subscribers.refresh();
    void settings.refresh();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Meal plans',
          headerRight: () => (
            <Tap onPress={() => router.push('/plan-settings')} style={styles.headerButton} hitSlop={8}>
              <Ionicons name="settings-outline" size={22} color={colors.brandDark} />
            </Tap>
          ),
        }}
      />
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        {settings.data && !settings.data.offersPlans && <StartSelling />}
        {settings.data?.offersPlans && <PlanPrices settings={settings.data} />}

        <AuthTabs
          options={['Deliveries', `Subscribers${subscribers.data ? ` (${subscribers.data.summary.activeCount})` : ''}`]}
          selected={tab === 'deliveries' ? 0 : 1}
          onSelect={(i) => setTab(i === 0 ? 'deliveries' : 'subscribers')}
        />

        {tab === 'deliveries' ? (
          <>
            <View style={styles.days}>
              {['Today', 'Tomorrow'].map((label, i) => (
                <Tap key={label} onPress={() => setDay(i)} style={[styles.dayChip, day === i && styles.dayChipOn]}>
                  <Text style={[styles.dayLabel, day === i && styles.dayLabelOn]}>{label}</Text>
                  <Text style={[styles.dayDate, day === i && styles.dayDateOn]}>{dayText(indiaIso(i))}</Text>
                </Tap>
              ))}
            </View>
            {!deliveries.data || deliveries.data.date !== date ? (
              <Loading error={deliveries.error} />
            ) : (
              <Deliveries data={deliveries.data} onChanged={deliveries.reload} />
            )}
          </>
        ) : !subscribers.data ? (
          <Loading error={subscribers.error} />
        ) : (
          <Subscribers data={subscribers.data} />
        )}
      </ScrollView>
    </>
  );
}

function StartSelling() {
  return (
    <Animated.View entering={enter(0)} style={styles.promo}>
      <View style={styles.promoIcon}>
        <Ionicons name="calendar" size={24} color={colors.accentBright} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.promoTitle}>Sell weekly & monthly tiffin plans</Text>
        <Text style={styles.promoText}>
          Students and PG residents nearby pay upfront for 7 or 30 days. You get steady daily orders.
        </Text>
      </View>
      <Button title="Set up" onPress={() => router.push('/plan-settings')} style={styles.promoButton} />
    </Animated.View>
  );
}

function PlanPrices({ settings }: { settings: PlanSettings }) {
  return (
    <Tap onPress={() => router.push('/plan-settings')} style={styles.prices}>
      <Ionicons name="pricetags-outline" size={18} color={colors.brand} />
      <Text style={styles.pricesText}>
        {settings.options.map((o) => `${o.meals} days ${formatInr(o.totalPaise)}`).join('  ·  ')}
      </Text>
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Tap>
  );
}

function Deliveries({ data, onChanged }: { data: PlanDeliveries; onChanged: () => void }) {
  const isToday = data.date === data.today;
  return (
    <Animated.View layout={layout} style={styles.section}>
      <View style={styles.tiles}>
        <Tile icon="flame" label={isToday ? 'To deliver' : 'To cook'} value={data.counts.toCook} color={colors.info} soft={colors.infoSoft} />
        <Tile icon="checkmark-done" label="Delivered" value={data.counts.delivered} color={colors.brand} soft={colors.brandSoft} />
        <Tile icon="remove-circle" label="Skipped" value={data.counts.skipped} color={colors.muted} soft={colors.line} />
      </View>

      {data.slots.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="calendar-clear-outline" size={34} color={colors.muted} />
          <Text style={styles.emptyTitle}>No plan tiffins {isToday ? 'today' : 'tomorrow'}</Text>
          <Text style={styles.emptyText}>When customers buy your meal plans, each day's tiffins show up here.</Text>
        </View>
      ) : (
        data.slots.map((slot) => (
          <View key={slot.code} style={styles.slot}>
            <View style={styles.slotHead}>
              <Ionicons name={SLOT_ICONS[slot.code]} size={18} color={colors.accent} />
              <Text style={styles.slotTitle}>
                {slot.displayName} · {slot.meals.length} tiffin{slot.meals.length === 1 ? '' : 's'}
              </Text>
              {slot.skipped > 0 && <Text style={styles.slotNote}>{slot.skipped} skipped</Text>}
            </View>
            {!slot.final && (
              <Text style={styles.slotHint}>Customers can still skip until the cut-off, so this may go down.</Text>
            )}
            {slot.meals.map((meal, i) => (
              <DeliveryCard key={meal.id} meal={meal} index={i} onChanged={onChanged} />
            ))}
          </View>
        ))
      )}
    </Animated.View>
  );
}

function DeliveryCard({ meal, index, onChanged }: { meal: PlanDelivery; index: number; onChanged: () => void }) {
  const { request } = useSession();
  const alert = useSheet();
  const [busy, setBusy] = useState<PlanMealStatus>();
  const look = MEAL_LOOK[meal.status];
  const address = meal.address;

  async function mark(status: PlanMealStatus) {
    setBusy(status);
    try {
      await request(`/subscriptions/meals/${meal.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      onChanged();
    } catch (e) {
      alert("Couldn't update", (e as Error).message);
    } finally {
      setBusy(undefined);
    }
  }

  function missed() {
    alert(
      'Mark as not delivered?',
      'The customer is told today\'s tiffin couldn\'t be delivered. It still counts as one of their meals.',
      [
        { text: 'Go back', style: 'cancel' },
        { text: 'Not delivered', style: 'destructive', onPress: () => void mark('missed') },
      ],
    );
  }

  const canSend = meal.allowedTransitions.includes('out_for_delivery');
  const canDeliver = meal.allowedTransitions.includes('delivered');
  const canMiss = meal.allowedTransitions.includes('missed');

  return (
    <Animated.View entering={enter(index)} layout={layout} style={styles.card}>
      <View style={styles.cardHead}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{(meal.customer.fullName ?? 'C').slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.name}>{meal.customer.fullName ?? 'Customer'}</Text>
          <Text style={styles.meta}>
            {meal.mealsRemaining} of {meal.mealsTotal} meals left
          </Text>
        </View>
        <Text style={[styles.badge, { color: look.color, backgroundColor: look.bg }]}>{look.label}</Text>
      </View>

      {address && (
        <View style={styles.addressBox}>
          <Ionicons name="location" size={16} color={colors.brand} />
          <View style={styles.flex}>
            <Text style={styles.addressTitle}>
              {[address.pgName, address.roomFlat && `Room ${address.roomFlat}`].filter(Boolean).join(' · ') || 'Address'}
            </Text>
            <Text style={styles.addressLine}>{[address.line1, address.landmark].filter(Boolean).join(', ')}</Text>
            {address.instructions ? <Text style={styles.addressLine}>Rider: {address.instructions}</Text> : null}
          </View>
        </View>
      )}

      {meal.notes ? (
        <View style={styles.note}>
          <Ionicons name="chatbubble-ellipses-outline" size={15} color={colors.accent} />
          <Text style={styles.noteText}>{meal.notes}</Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        {meal.customer.phone && (
          <Tap style={styles.call} onPress={() => Linking.openURL(`tel:${meal.customer.phone}`)}>
            <Ionicons name="call" size={18} color={colors.brand} />
          </Tap>
        )}
        {canSend && (
          <Button title="Send out" icon="bicycle" variant="secondary" onPress={() => void mark('out_for_delivery')} loading={busy === 'out_for_delivery'} style={styles.flex} />
        )}
        {canDeliver && (
          <Button title="Delivered" icon="checkmark" onPress={() => void mark('delivered')} loading={busy === 'delivered'} style={styles.flex} />
        )}
        {canMiss && (
          <Tap style={styles.more} onPress={missed}>
            <Ionicons name="close" size={18} color={colors.danger} />
          </Tap>
        )}
        {meal.allowedTransitions.length === 0 && meal.status === 'scheduled' && (
          <Text style={styles.later}>You can mark it on the day.</Text>
        )}
      </View>
    </Animated.View>
  );
}

function Subscribers({ data }: { data: Subscriptions }) {
  return (
    <Animated.View layout={layout} style={styles.section}>
      <View style={styles.tiles}>
        <Tile icon="people" label="Active" value={data.summary.activeCount} color={colors.brand} soft={colors.brandSoft} />
        <Tile icon="pause" label="Paused" value={data.summary.pausedCount} color={colors.accent} soft={colors.accentSoft} />
        <Tile icon="restaurant" label="Meals to cook" value={data.summary.totalRemainingMeals} color={colors.info} soft={colors.infoSoft} />
      </View>
      {data.items.length === 0 ? (
        <Notice text="No subscribers yet. Customers within 1 km can buy your plans from the Meal Plans tab." />
      ) : (
        data.items.map((sub, i) => {
          const look = STATUS_LOOK[sub.status];
          const done = sub.mealsTotal - sub.mealsRemaining;
          return (
            <Animated.View key={sub.id} entering={enter(i)} style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.avatar}>
                  <Ionicons name={SLOT_ICONS[sub.mealSlot]} size={16} color={colors.brand} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.name}>{sub.customer.fullName ?? 'Customer'}</Text>
                  <Text style={styles.meta}>
                    {sub.mealSlot[0].toUpperCase() + sub.mealSlot.slice(1)} · {sub.mealsTotal}-day plan · {formatInr(sub.pricePaise)}
                  </Text>
                </View>
                <Text style={[styles.badge, { color: look.color, backgroundColor: look.bg }]}>{look.label}</Text>
              </View>
              <View style={styles.progressRow}>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${Math.round((done / Math.max(1, sub.mealsTotal)) * 100)}%` }]} />
                </View>
                <Text style={styles.meta}>
                  {done}/{sub.mealsTotal} delivered
                </Text>
              </View>
              <Text style={styles.meta}>
                {sub.address ? `${[sub.address.pgName, sub.address.roomFlat && `Room ${sub.address.roomFlat}`].filter(Boolean).join(' · ')} · ` : ''}
                {sub.nextMealDate ? `Next: ${dayText(sub.nextMealDate)}` : sub.endDate ? `Ends ${dayText(sub.endDate)}` : ''}
              </Text>
              {sub.notes ? <Text style={styles.subNote}>“{sub.notes}”</Text> : null}
            </Animated.View>
          );
        })
      )}
    </Animated.View>
  );
}

function Tile({ icon, label, value, color, soft }: { icon: IconName; label: string; value: number; color: string; soft: string }) {
  return (
    <View style={[styles.tile, { backgroundColor: soft }]}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.tileValue, { color }]}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  flex: { flex: 1 },
  headerButton: { paddingHorizontal: 4 },
  promo: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.brandDark, borderRadius: radius.lg, padding: 14 },
  promoIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  promoTitle: { color: colors.onDark, fontSize: 15, fontWeight: '800' },
  promoText: { color: colors.onDarkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  promoButton: { paddingHorizontal: 14 },
  prices: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pricesText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.text },
  days: { flexDirection: 'row', gap: 8 },
  dayChip: { flex: 1, padding: 10, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.card },
  dayChipOn: { backgroundColor: colors.brandDark, borderColor: colors.brandDark },
  dayLabel: { fontSize: 14, fontWeight: '800', color: colors.text },
  dayLabelOn: { color: colors.onDark },
  dayDate: { fontSize: 12, color: colors.muted, marginTop: 2 },
  dayDateOn: { color: colors.onDarkMuted },
  section: { gap: 12 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, borderRadius: radius.md, padding: 12, gap: 2 },
  tileValue: { fontSize: 22, fontWeight: '900' },
  tileLabel: { fontSize: 11.5, fontWeight: '700', color: colors.muted },
  empty: { alignItems: 'center', gap: 6, padding: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  emptyText: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19 },
  slot: { gap: 10 },
  slotHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  slotTitle: { flex: 1, fontSize: 16, fontWeight: '900', color: colors.text },
  slotNote: { fontSize: 12, fontWeight: '700', color: colors.muted },
  slotHint: { fontSize: 12, color: colors.muted, marginTop: -4 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, gap: 10, ...shadow },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '900', color: colors.brand },
  name: { fontSize: 15, fontWeight: '800', color: colors.text },
  meta: { fontSize: 12, color: colors.muted },
  badge: { fontSize: 11, fontWeight: '800', paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill, overflow: 'hidden' },
  addressBox: { flexDirection: 'row', gap: 8, backgroundColor: colors.bg, borderRadius: radius.sm, padding: 10 },
  addressTitle: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  addressLine: { fontSize: 12, color: colors.muted, marginTop: 2 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accentSoft, borderRadius: radius.sm, padding: 9 },
  noteText: { flex: 1, fontSize: 12.5, color: colors.text, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  call: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  more: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.dangerSoft, alignItems: 'center', justifyContent: 'center' },
  later: { flex: 1, fontSize: 12, color: colors.muted },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.brand, borderRadius: 3 },
  subNote: { fontSize: 12, color: colors.text, fontStyle: 'italic' },
});
