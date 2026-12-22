import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import {
  Chip,
  colors,
  enter,
  type IconName,
  layout,
  Loading,
  Notice,
  PulseDot,
  radius,
  shadow,
  Tap,
  useSheet,
  usePushReceived,
} from '@mealmate/ui';

import { OnboardingCard } from '@/components/OnboardingCard';
import { OrderCard } from '@/components/OrderCard';
import type { Dashboard, MealSlotCode, OrderPage } from '@/lib/api';
import { formatInr } from '@/lib/format';
import { useSession } from '@/lib/session';
import { LIVE_POLL_MS, useResource } from '@/lib/use-resource';

const LIVE_STATUSES = 'placed,accepted,preparing,ready,out_for_delivery';

export default function KitchenScreen() {
  const { request } = useSession();
  const alert = useSheet();
  const dashboard = useResource<Dashboard>('/dashboard', LIVE_POLL_MS);
  const queue = useResource<OrderPage>(`/orders?status=${LIVE_STATUSES}&pageSize=50`, LIVE_POLL_MS);
  usePushReceived((data) => {
    if (data.type === 'order' || data.type === 'kitchen') {
      void dashboard.reload();
      void queue.reload();
    }
  });
  const [slot, setSlot] = useState<MealSlotCode>();

  if (!dashboard.data || !queue.data) return <Loading error={dashboard.error ?? queue.error} />;

  const { partner, counts, ordersBySlot } = dashboard.data;
  const approved = partner.status === 'approved';
  // MealMate is switched off where the kitchen is, or hasn't opened there.
  const areaClosed = dashboard.data.serviceArea && !dashboard.data.serviceArea.serviceable ? dashboard.data.serviceArea : null;
  const orders = slot ? queue.data.items.filter((order) => order.mealSlot?.code === slot) : queue.data.items;
  const reload = () => Promise.all([dashboard.reload(), queue.reload()]);

  async function setOpen(isOpen: boolean) {
    dashboard.setData((d) => d && { ...d, partner: { ...d.partner, isOpen } });
    try {
      await request('/profile', { method: 'PATCH', body: JSON.stringify({ isOpen }) });
    } catch (e) {
      alert('Could not update kitchen status', (e as Error).message);
    }
    await dashboard.reload();
  }

  return (
    <Animated.FlatList
      contentContainerStyle={styles.content}
      data={orders}
      keyExtractor={(order) => order.id}
      itemLayoutAnimation={layout}
      renderItem={({ item, index }) => <OrderCard order={item} index={index} onChanged={reload} />}
      refreshControl={
        <RefreshControl
          refreshing={queue.refreshing}
          onRefresh={() => void Promise.all([dashboard.refresh(), queue.refresh()])}
          tintColor={colors.brand}
        />
      }
      ListHeaderComponent={
        <View style={styles.header}>
          <Animated.View entering={enter(0)} style={styles.hero}>
            <View style={styles.heroTop}>
              <View style={styles.heroTitle}>
                <Text style={styles.eyebrow}>Your kitchen</Text>
                <Text style={styles.business}>{partner.businessName}</Text>
              </View>
              {approved && (
                <Switch
                  value={partner.isOpen}
                  onValueChange={setOpen}
                  trackColor={{ true: colors.accentBright, false: 'rgba(255,255,255,0.28)' }}
                  ios_backgroundColor="rgba(255,255,255,0.28)"
                  thumbColor={colors.onDark}
                />
              )}
            </View>
            {approved && (
              <View style={styles.statusPill}>
                {partner.isOpen ? <PulseDot color="#4ade80" /> : <View style={styles.closedDot} />}
                <Animated.Text key={String(partner.isOpen)} entering={FadeIn} style={styles.statusText}>
                  {!partner.isOpen
                    ? 'Closed · hidden from customers'
                    : areaClosed
                      ? 'Open · area paused by MealMate'
                      : 'Open · taking orders'}
                </Animated.Text>
              </View>
            )}
            <View style={styles.heroStats}>
              <HeroStat label="Meals today" value={counts.todayMealsCount} />
              <HeroStat label="Sales today" value={formatInr(counts.todayGrossPaise)} />
              <HeroStat
                label="Meal plans ›"
                value={counts.activeSubscriptions}
                onPress={() => router.push('/subscriptions')}
              />
            </View>
          </Animated.View>

          {areaClosed && (
            <Animated.View entering={enter(1)} style={styles.areaBanner}>
              <View style={styles.areaIcon}>
                <Ionicons
                  name={areaClosed.status === 'paused' ? 'pause-circle' : 'map'}
                  size={20}
                  color={colors.danger}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.areaTitle}>
                  {areaClosed.status === 'paused'
                    ? `MealMate is paused in ${areaClosed.area?.name ?? 'your area'}`
                    : 'Your kitchen is outside MealMate’s cities'}
                </Text>
                <Text style={styles.areaText}>
                  {areaClosed.status === 'paused'
                    ? `${areaClosed.message ?? ''} Customers can’t see your kitchen or order until it’s switched back on. Orders and plans already paid for carry on.`
                    : 'Customers can’t see your kitchen or order yet. We’ll let you know when MealMate opens here.'}
                </Text>
              </View>
            </Animated.View>
          )}

          {!approved && (
            <OnboardingCard
              partner={partner}
              dishCount={dashboard.data.dishCount}
              hasFssai={dashboard.data.hasFssai}
              onSubmitted={reload}
            />
          )}

          <View style={styles.tiles}>
            <Tile index={1} icon="notifications" label="New" value={counts.needsAcceptance} color={colors.accent} soft={colors.accentSoft} />
            <Tile index={2} icon="flame" label="In kitchen" value={counts.accepted + counts.cooking} color={colors.info} soft={colors.infoSoft} />
            <Tile index={3} icon="bag-check" label="Ready" value={counts.readyForPickup} color={colors.brand} soft={colors.brandSoft} />
            <Tile index={4} icon="bicycle" label="On the way" value={counts.outForDelivery} color={colors.violet} soft={colors.violetSoft} />
          </View>

          {approved && (
            <Tap onPress={() => router.push('/subscriptions')} style={styles.plans}>
              <View style={styles.plansIcon}>
                <Ionicons name="calendar" size={20} color={colors.accentBright} />
              </View>
              <View style={styles.plansBody}>
                <Text style={styles.plansTitle}>
                  {counts.planMealsToday
                    ? `${counts.planMealsToday} plan tiffin${counts.planMealsToday === 1 ? '' : 's'} today`
                    : counts.activeSubscriptions
                      ? `${counts.activeSubscriptions} meal plan subscriber${counts.activeSubscriptions === 1 ? '' : 's'}`
                      : 'Sell weekly & monthly plans'}
                </Text>
                <Text style={styles.plansText}>
                  {counts.planMealsToday ? 'Mark them sent and delivered' : 'Steady daily orders from customers nearby'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.onDarkMuted} />
            </Tap>
          )}

          <Text style={styles.section}>Live orders</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label={`All (${queue.data.total})`} active={!slot} onPress={() => setSlot(undefined)} />
            {ordersBySlot.map((s) => (
              <Chip
                key={s.code}
                label={`${s.displayName} (${s.openOrders})`}
                active={slot === s.code}
                onPress={() => setSlot(s.code)}
              />
            ))}
          </ScrollView>
        </View>
      }
      ListEmptyComponent={<Notice text="No live orders right now. New orders appear here automatically." />}
    />
  );
}

function HeroStat({ label, value, onPress }: { label: string; value: number | string; onPress?: () => void }) {
  return (
    <Tap style={styles.heroStat} disabled={!onPress} onPress={onPress}>
      <Text style={styles.heroValue}>{value}</Text>
      <Text style={styles.heroLabel}>{label}</Text>
    </Tap>
  );
}

function Tile({
  index,
  icon,
  label,
  value,
  color,
  soft,
}: {
  index: number;
  icon: IconName;
  label: string;
  value: number;
  color: string;
  soft: string;
}) {
  return (
    <Animated.View entering={enter(index)} style={[styles.tile, { backgroundColor: soft }]}>
      <Ionicons name={icon} size={18} color={color} />
      {/* Re-keyed so a changed count pops in. */}
      <Animated.Text key={value} entering={ZoomIn.springify()} style={[styles.tileValue, { color }]}>
        {value}
      </Animated.Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  header: { gap: 14 },
  areaBanner: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.danger + '33',
  },
  areaIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  areaTitle: { fontSize: 14.5, fontWeight: '800', color: colors.danger },
  areaText: { fontSize: 12.5, color: colors.text, marginTop: 3, lineHeight: 18 },
  hero: { backgroundColor: colors.brandDark, borderRadius: radius.lg + 4, padding: 18, gap: 14, ...shadow },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroTitle: { flex: 1 },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: colors.accentBright },
  business: { fontSize: 24, fontWeight: '800', color: colors.onDark, marginTop: 2 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  closedDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#f87171' },
  statusText: { fontSize: 13, fontWeight: '700', color: colors.onDark },
  heroStats: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.18)',
    paddingTop: 14,
  },
  heroStat: { flex: 1 },
  heroValue: { fontSize: 20, fontWeight: '800', color: colors.onDark },
  heroLabel: { fontSize: 12, color: colors.onDarkMuted, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: 8 },
  plans: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.brandDark, borderRadius: radius.lg, padding: 14 },
  plansIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  plansBody: { flex: 1 },
  plansTitle: { color: colors.onDark, fontSize: 15, fontWeight: '800' },
  plansText: { color: colors.onDarkMuted, fontSize: 12, marginTop: 2 },
  tile: { flex: 1, borderRadius: radius.md, paddingVertical: 12, paddingHorizontal: 10, gap: 4 },
  tileValue: { fontSize: 22, fontWeight: '800' },
  tileLabel: { fontSize: 11, fontWeight: '700', color: colors.muted },
  section: { fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 4 },
  chips: { gap: 8, paddingVertical: 2 },
});
