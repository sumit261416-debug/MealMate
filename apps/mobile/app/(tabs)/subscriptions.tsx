import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, colors, enter, layout, Loading, radius, Tap, type IconName } from '@mealmate/ui';

import { PlanBuilder } from '@/components/plans/PlanBuilder';
import { PlanCard } from '@/components/plans/PlanCard';
import { CustomerService, type CustomerAddress, type MealPlan, type PlanOverview } from '@/lib/api';
import { getChosenArea, subscribeChosenArea } from '@/lib/area';
import { useBackToAccount } from '@/lib/back-to-account';
import { rupees } from '@/lib/orders';
import { isRunning, PLAN_STATUS, planName, shortDate } from '@/lib/plans';

const PERKS: { icon: IconName; text: string }[] = [
  { icon: 'flame-outline', text: 'Hot & fresh daily' },
  { icon: 'calendar-outline', text: 'Skip any day' },
  { icon: 'wallet-outline', text: 'Save up to 10%' },
];

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'storefront-outline', title: 'Pick a kitchen near you', text: 'Home kitchens within 1 km of your PG, so the food arrives hot.' },
  { icon: 'card-outline', title: 'Pay once', text: '7 or 30 meals. Delivery is free on every plan.' },
  { icon: 'calendar-outline', title: 'Skip or pause anytime', text: 'Before the cut-off. Skipped meals are added at the end, never lost.' },
];

export default function MealPlansScreen() {
  useBackToAccount();
  const [overview, setOverview] = useState<PlanOverview>();
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [area, setArea] = useState(getChosenArea());
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    try {
      const [plans, list] = await Promise.all([CustomerService.getPlans(), CustomerService.getAddresses()]);
      setOverview(plans);
      setAddresses(list);
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your plans.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Fresh on every visit: the kitchen marks meals delivered during the day.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => subscribeChosenArea(() => setArea(getChosenArea())), []);

  if (!overview) return <Loading error={error} />;

  const running = overview.plans.filter(isRunning);
  const history = overview.plans.filter((p) => !isRunning(p));

  function replace(plan?: MealPlan) {
    if (!plan) return void load();
    setOverview((current) => current && { ...current, plans: current.plans.map((p) => (p.id === plan.id ? plan : p)) });
  }

  return (
    <ScrollView
      ref={scroll}
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.brand}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
        />
      }
    >
      <Animated.View entering={enter(0)} style={styles.hero}>
        <View style={styles.heroGlow} />
        <Text style={styles.heroTag}>TIFFIN SUBSCRIPTION</Text>
        <Text style={styles.heroTitle}>
          {running.some((p) => p.status === 'active') ? 'Your daily tiffin is sorted 🍱' : 'Ghar ka khana, every single day'}
        </Text>
        <Text style={styles.heroText}>
          Fresh home-cooked meals delivered to your PG, from a kitchen within 1 km. Pay once, then just eat.
        </Text>
        <View style={styles.perks}>
          {PERKS.map((perk) => (
            <View key={perk.text} style={styles.perk}>
              <Ionicons name={perk.icon} size={14} color={colors.accentBright} />
              <Text style={styles.perkText}>{perk.text}</Text>
            </View>
          ))}
        </View>
      </Animated.View>

      {running.length > 0 && (
        <Animated.View layout={layout} style={styles.section}>
          <SectionTitle title="Your plans" note={`${running.length} running`} />
          {running.map((plan, i) => (
            <PlanCard key={plan.id} plan={plan} index={i + 1} onChanged={replace} />
          ))}
        </Animated.View>
      )}

      <Animated.View layout={layout} style={styles.section}>
        <SectionTitle
          title={running.length > 0 ? 'Add another plan' : 'Start your plan'}
          note="Takes a minute"
        />
        <PlanBuilder
          overview={overview}
          addresses={addresses}
          preferredAddressId={area}
          onDone={() => {
            void load();
            scroll.current?.scrollTo({ y: 0, animated: true });
          }}
        />
      </Animated.View>

      <Animated.View entering={enter(3)} style={styles.section}>
        <SectionTitle title="How it works" />
        <View style={styles.how}>
          {STEPS.map((step, i) => (
            <View key={step.title} style={styles.howRow}>
              <View style={styles.howIcon}>
                <Ionicons name={step.icon} size={18} color={colors.brand} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.howTitle}>
                  {i + 1}. {step.title}
                </Text>
                <Text style={styles.howText}>{step.text}</Text>
              </View>
            </View>
          ))}
        </View>
      </Animated.View>

      {history.length > 0 && (
        <Animated.View layout={layout} style={styles.section}>
          <Tap style={styles.historyToggle} onPress={() => setShowHistory((v) => !v)}>
            <Text style={styles.historyTitle}>Past plans ({history.length})</Text>
            <Ionicons name={showHistory ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
          </Tap>
          {showHistory &&
            history.map((plan) => {
              const status = PLAN_STATUS[plan.status];
              return (
                <Animated.View key={plan.id} entering={enter(0)} style={styles.pastRow}>
                  <View style={styles.flex}>
                    <Text style={styles.pastName}>{plan.kitchen.businessName}</Text>
                    <Text style={styles.pastMeta}>
                      {plan.slotName} · {planName(plan)} · {rupees(plan.pricePaise)} · {shortDate(plan.startDate)}
                    </Text>
                    <Text style={styles.pastMeta}>
                      {plan.mealsDelivered} of {plan.mealsTotal} meals delivered
                    </Text>
                  </View>
                  <Text style={[styles.pastStatus, { color: status.color, backgroundColor: status.bg }]}>{status.label}</Text>
                </Animated.View>
              );
            })}
        </Animated.View>
      )}

      {error && (
        <View style={styles.error}>
          <Text style={styles.errorText}>{error}</Text>
          <Button title="Try again" variant="secondary" onPress={() => void load()} />
        </View>
      )}
    </ScrollView>
  );
}

function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <View style={styles.sectionHead}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {note && <Text style={styles.sectionNote}>{note}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40, gap: 22 },
  flex: { flex: 1 },
  hero: { backgroundColor: colors.brandDark, borderRadius: radius.lg, padding: 18, gap: 8, overflow: 'hidden' },
  heroGlow: {
    position: 'absolute',
    right: -40,
    top: -50,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: colors.brand,
    opacity: 0.45,
  },
  heroTag: { color: colors.accentBright, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  heroTitle: { color: colors.onDark, fontSize: 21, fontWeight: '900', lineHeight: 27 },
  heroText: { color: colors.onDarkMuted, fontSize: 13, lineHeight: 19 },
  perks: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  perk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  perkText: { color: colors.onDark, fontSize: 11.5, fontWeight: '700' },
  section: { gap: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 18, fontWeight: '900', color: colors.text },
  sectionNote: { fontSize: 12, fontWeight: '700', color: colors.muted },
  how: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, gap: 14, borderWidth: 1, borderColor: colors.line },
  howRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  howIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  howTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  howText: { fontSize: 12.5, color: colors.muted, lineHeight: 18, marginTop: 2 },
  historyToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  historyTitle: { fontSize: 15, fontWeight: '800', color: colors.muted },
  pastRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pastName: { fontSize: 14, fontWeight: '800', color: colors.text },
  pastMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  pastStatus: { fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill, overflow: 'hidden' },
  error: { gap: 8, alignItems: 'center' },
  errorText: { color: colors.danger, fontSize: 13, textAlign: 'center' },
});
