import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';
import { colors, enter, Loading, radius, shadow, Tap, useSheet } from '@mealmate/ui';
import {
  addressPoint,
  CustomerAddress,
  CustomerService,
  Kitchen,
  formatDistance,
  Subscription,
} from '@/lib/api';
import { getChosenArea, subscribeChosenArea } from '@/lib/area';
import { useBackToAccount } from '@/lib/back-to-account';

export default function SubscriptionsScreen() {
  useBackToAccount();
  const alert = useSheet();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [kitchens, setKitchens] = useState<Kitchen[]>([]);
  // Plans are delivered to one address: the one picked on the home screen, else the default.
  const [planAddress, setPlanAddress] = useState<CustomerAddress>();
  const [radiusMeters, setRadiusMeters] = useState<number>();
  const [loading, setLoading] = useState(true);
  const [subscribing, setSubscribing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<'weekly' | 'monthly'>('weekly');

  async function loadData() {
    try {
      const [subs, addrList] = await Promise.all([
        CustomerService.getSubscriptions().catch(() => []),
        CustomerService.getAddresses().catch(() => []),
      ]);
      const pinned = addrList.filter((a) => addressPoint(a));
      const address =
        pinned.find((a) => a.id === getChosenArea()) ?? pinned.find((a) => a.isDefault) ?? pinned[0];
      const point = addressPoint(address);
      const search = point ? await CustomerService.getKitchens(point).catch(() => null) : null;
      setSubscriptions(subs);
      setKitchens(search?.kitchens ?? []);
      setRadiusMeters(search?.radiusMeters);
      setPlanAddress(address);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadData();
    // Picking another place on the home screen changes which kitchens can deliver a plan.
    return subscribeChosenArea(loadData);
  }, []);

  async function handleSubscribe(planType: 'weekly' | 'monthly') {
    if (!planAddress) {
      alert('Delivery address required', 'Save your PG / hostel address first, from the location picker on the Tiffins tab.');
      return;
    }
    if (kitchens.length === 0) {
      alert(
        'No kitchen nearby',
        `No home kitchen within ${formatDistance(radiusMeters ?? 1000)} of ${planAddress.pgName || 'this address'} offers plans yet.`,
      );
      return;
    }

    setSubscribing(true);
    try {
      // The nearest kitchen to the plan's address.
      const partner = kitchens[0];
      const address = planAddress;

      await CustomerService.createSubscription({
        partnerId: partner.id,
        addressId: address.id,
        mealSlotId: 'lunch',
        planType,
        startDate: new Date().toISOString(),
      });

      alert(
        'Subscription Activated! 🎉',
        `Your ${planType === 'weekly' ? '7-Day' : '30-Day'} tiffin plan has started. First meal will be delivered today to ${address.pgName || 'your address'}.`,
      );
      loadData();
    } catch (err) {
      alert('Subscription Failed', err instanceof Error ? err.message : 'Please try again');
    } finally {
      setSubscribing(false);
    }
  }

  // Show the page once plans have loaded, so the active-plan cards don't push everything down.
  if (loading) return <Loading />;

  return (
    <View style={styles.safe}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(); }} />
        }>
        {/* Banner */}
        <Animated.View entering={enter(0)} style={styles.banner}>
          <Text style={styles.bannerTag}>BACHELOR & PG EXCLUSIVE</Text>
          <Text style={styles.bannerHeading}>Never Worry About Daily Meals Again</Text>
          <Text style={styles.bannerSub}>
            Automated hot homestyle tiffin delivery straight to your PG gate or room flat. Skip or pause any day before 10 AM.
          </Text>
        </Animated.View>

        {/* Active Subscriptions Section */}
        {subscriptions.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Active Meal Plans</Text>
            {subscriptions.map((sub, i) => (
              <Animated.View key={sub.id} entering={enter(i + 1)} style={styles.activeSubCard}>
                <View style={styles.subHeaderRow}>
                  <View>
                    <Text style={styles.subPlanName}>
                      {sub.mealsTotal === 7 ? '7-Day Weekly Tiffin Plan' : '30-Day Monthly Tiffin Plan'}
                    </Text>
                    <Text style={styles.subStatusBadge}>
                      ● {sub.status.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.mealsBadge}>
                    <Text style={styles.mealsCount}>{sub.mealsRemaining}</Text>
                    <Text style={styles.mealsSub}>Meals Left</Text>
                  </View>
                </View>

                <View style={styles.subProgressRow}>
                  <View style={styles.progressBarWrap}>
                    <View
                      style={[
                        styles.progressBarFill,
                        {
                          width: `${Math.round(((sub.mealsTotal - sub.mealsRemaining) / sub.mealsTotal) * 100)}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.progressText}>
                    {sub.mealsTotal - sub.mealsRemaining} / {sub.mealsTotal} Delivered
                  </Text>
                </View>

                <View style={styles.actionRow}>
                  <Tap
                    style={styles.skipButton}
                    onPress={() =>
                      alert(
                        'Skip Next Meal',
                        'Meal scheduled for today will be credited back to your balance. Proceed?',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Skip Today', onPress: () => alert('Saved', 'Meal skipped and credited!') },
                        ],
                      )
                    }>
                    <Ionicons name="pause-circle-outline" size={16} color={colors.accent} />
                    <Text style={styles.skipButtonText}>Skip Today's Meal</Text>
                  </Tap>
                </View>
              </Animated.View>
            ))}
          </View>
        )}

        {/* Subscription Plans to choose */}
        <Text style={styles.sectionTitle}>Choose a Tiffin Plan</Text>
        <View style={styles.planFor}>
          <Ionicons name={kitchens.length ? 'location' : 'alert-circle-outline'} size={16} color={kitchens.length ? colors.brand : colors.accent} />
          <Text style={styles.planForText}>
            {!planAddress
              ? 'Save your PG / hostel address to see kitchens that can deliver a plan.'
              : kitchens.length
                ? `From ${kitchens[0].businessName} (${formatDistance(kitchens[0].distanceMeters)} away), delivered to ${planAddress.pgName || 'your address'}`
                : `No kitchen within ${formatDistance(radiusMeters ?? 1000)} of ${planAddress.pgName || 'this address'} yet.`}
          </Text>
        </View>

        {/* 7-Day Weekly Plan */}
        <Animated.View entering={enter(1)} style={[styles.planCard, selectedPlan === 'weekly' && styles.planCardActive]}>
          <View style={styles.planBadgeRow}>
            <Text style={styles.planTypeBadge}>FLEXIBLE TRIAL</Text>
            <Text style={styles.planPrice}>₹693 / week</Text>
          </View>
          <Text style={styles.planTitle}>7-Day Weekly Tiffin</Text>
          <Text style={styles.planDesc}>
            7 Lunch or Dinner meals • Flat ₹99/thali • Free room delivery • Rollover unsused meals.
          </Text>
          <View style={styles.featureList}>
            <Text style={styles.featureItem}>✓ 2 seasonal sabzi + dal tadka + 4 hot rotis + rice</Text>
            <Text style={styles.featureItem}>✓ 1-tap skip if eating out with friends</Text>
            <Text style={styles.featureItem}>✓ No long-term lockin</Text>
          </View>
          <Tap
            style={[styles.subscribeBtn, subscribing && { opacity: 0.7 }]}
            onPress={() => handleSubscribe('weekly')}
            disabled={subscribing}>
            {subscribing ? (
              <ActivityIndicator color={colors.onDark} size="small" />
            ) : (
              <Text style={styles.subscribeBtnText}>Activate 7-Day Plan (₹693)</Text>
            )}
          </Tap>
        </Animated.View>

        {/* 30-Day Monthly Plan */}
        <Animated.View entering={enter(2)} style={[styles.planCard, selectedPlan === 'monthly' && styles.planCardActive]}>
          <View style={styles.planBadgeRow}>
            <Text style={[styles.planTypeBadge, { backgroundColor: colors.accentSoft, color: colors.accent }]}>
              BEST VALUE • 15% OFF
            </Text>
            <Text style={styles.planPrice}>₹2,670 / mo</Text>
          </View>
          <Text style={styles.planTitle}>30-Day Monthly Saver Plan</Text>
          <Text style={styles.planDesc}>
            30 Meals • Just ₹89/thali • Guaranteed priority slot • Special Sunday sweet dish.
          </Text>
          <View style={styles.featureList}>
            <Text style={styles.featureItem}>✓ Maximum savings for college & corporate PG bachelors</Text>
            <Text style={styles.featureItem}>✓ Pause anytime for semester breaks or holidays</Text>
            <Text style={styles.featureItem}>✓ Dedicated PG delivery drop at your door</Text>
          </View>
          <Tap
            style={[styles.subscribeBtn, { backgroundColor: colors.brandDark }]}
            onPress={() => handleSubscribe('monthly')}
            disabled={subscribing}>
            {subscribing ? (
              <ActivityIndicator color={colors.onDark} size="small" />
            ) : (
              <Text style={styles.subscribeBtnText}>Activate 30-Day Plan (₹2,670)</Text>
            )}
          </Tap>
        </Animated.View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  planFor: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: -4,
    marginBottom: 12,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  planForText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.text },
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrollContent: {
    padding: 16,
  },
  banner: {
    backgroundColor: colors.brandDark,
    borderRadius: radius.lg,
    padding: 18,
    marginBottom: 20,
  },
  bannerTag: {
    color: colors.accentBright,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  bannerHeading: {
    color: colors.onDark,
    fontSize: 19,
    fontWeight: '800',
    marginTop: 6,
    lineHeight: 24,
  },
  bannerSub: {
    color: colors.onDarkMuted,
    fontSize: 12,
    marginTop: 6,
    lineHeight: 18,
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 12,
  },
  activeSubCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 14,
    ...shadow,
  },
  subHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  subPlanName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  subStatusBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.brand,
    marginTop: 4,
  },
  mealsBadge: {
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
  },
  mealsCount: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.brandDark,
  },
  mealsSub: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.brandDark,
  },
  subProgressRow: {
    marginTop: 14,
  },
  progressBarWrap: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: 8,
    backgroundColor: colors.brand,
    borderRadius: 4,
  },
  progressText: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 4,
    fontWeight: '600',
  },
  actionRow: {
    marginTop: 14,
    flexDirection: 'row',
  },
  skipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentSoft,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  skipButtonText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  planCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 16,
    ...shadow,
  },
  planCardActive: {
    borderColor: colors.brand,
    borderWidth: 2,
  },
  planBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  planTypeBadge: {
    backgroundColor: colors.brandSoft,
    color: colors.brandDark,
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  planPrice: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  planTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginTop: 8,
  },
  planDesc: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
    lineHeight: 18,
  },
  featureList: {
    marginTop: 12,
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.bg,
  },
  featureItem: {
    fontSize: 12,
    color: colors.text,
    lineHeight: 16,
  },
  subscribeBtn: {
    backgroundColor: colors.brand,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  subscribeBtnText: {
    color: colors.onDark,
    fontSize: 14,
    fontWeight: '700',
  },
});
