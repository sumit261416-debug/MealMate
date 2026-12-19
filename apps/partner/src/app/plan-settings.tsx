import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, colors, enter, Field, FormScrollView, type IconName, Loading, radius, shadow, Tap, useSheet } from '@mealmate/ui';

import type { MealSlotCode, PlanSettings } from '@/lib/api';
import { formatInr } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useResource } from '@/lib/use-resource';

const SLOTS: { code: MealSlotCode; label: string; icon: IconName }[] = [
  { code: 'breakfast', label: 'Breakfast', icon: 'cafe-outline' },
  { code: 'lunch', label: 'Lunch', icon: 'sunny-outline' },
  { code: 'dinner', label: 'Dinner', icon: 'moon-outline' },
];

/** Monthly plans are 10% cheaper per meal, in whole rupees (same as the API). */
const monthlyMeal = (rupees: number) => Math.round(rupees * 0.9);

export default function PlanSettingsScreen() {
  const { request } = useSession();
  const alert = useSheet();
  const settings = useResource<PlanSettings>('/subscriptions/settings');
  const [offers, setOffers] = useState(false);
  const [price, setPrice] = useState('');
  const [thali, setThali] = useState('');
  const [slots, setSlots] = useState<MealSlotCode[]>([]);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!settings.data || loaded) return;
    setOffers(settings.data.offersPlans);
    setPrice(String(settings.data.planMealPricePaise / 100));
    setThali(settings.data.planThali ?? '');
    setSlots(settings.data.planSlots);
    setLoaded(true);
  }, [settings.data, loaded]);

  // The form mounts once it has its values, so its cards are measured with their final content.
  if (!settings.data || !loaded) return <Loading error={settings.error} />;
  const { limits } = settings.data;
  const rupees = Number(price);
  const priceOk = Number.isInteger(rupees) && rupees * 100 >= limits.minPaise && rupees * 100 <= limits.maxPaise;
  const problem = !priceOk
    ? `Price a meal between ${formatInr(limits.minPaise)} and ${formatInr(limits.maxPaise)}, in whole rupees.`
    : slots.length === 0
      ? 'Pick at least one meal you deliver on plans.'
      : null;

  async function save() {
    setSaving(true);
    try {
      await request('/subscriptions/settings', {
        method: 'PUT',
        body: JSON.stringify({ offersPlans: offers, planMealPricePaise: rupees * 100, planThali: thali.trim() || null, planSlots: slots }),
      });
      alert(
        offers ? 'Your plans are live' : 'Plans turned off',
        offers
          ? 'Customers within 1 km now see your 7-day and 30-day plans in their Meal Plans tab.'
          : "New customers can't buy plans. Running plans continue until they finish.",
        [{ text: 'OK', onPress: () => router.back() }],
        { icon: offers ? 'checkmark' : 'pause', tone: offers ? 'success' : 'warning' },
      );
    } catch (e) {
      alert("Couldn't save", (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const toggleSlot = (code: MealSlotCode) =>
    setSlots((current) => (current.includes(code) ? current.filter((c) => c !== code) : [...current, code]));

  return (
    <FormScrollView contentContainerStyle={styles.content}>
      <Animated.View entering={enter(0)} style={styles.card}>
        <View style={styles.switchRow}>
          <View style={styles.switchIcon}>
            <Ionicons name="calendar" size={20} color={colors.brand} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.title}>Sell meal plans</Text>
            <Text style={styles.text}>Customers pay upfront for 7 or 30 daily tiffins.</Text>
          </View>
          <Switch
            value={offers}
            onValueChange={setOffers}
            trackColor={{ true: colors.brand, false: colors.line }}
            thumbColor={colors.card}
          />
        </View>
      </Animated.View>

      <Animated.View entering={enter(1)} style={[styles.card, !offers && styles.dim]}>
        <Text style={styles.section}>Price of one meal</Text>
        <Field
          icon="pricetag-outline"
          value={price}
          onChangeText={(v) => setPrice(v.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          placeholder="99"
          maxLength={3}
        />
        {priceOk && (
          <View style={styles.quotes}>
            <Quote days={7} perMeal={rupees} label="Weekly" />
            <Quote days={30} perMeal={monthlyMeal(rupees)} label="Monthly · 10% off" highlight />
          </View>
        )}
        <Text style={styles.hint}>Delivery is free for plan customers. Monthly plans get 10% off automatically.</Text>
      </Animated.View>

      <Animated.View entering={enter(2)} style={[styles.card, !offers && styles.dim]}>
        <Text style={styles.section}>Meals you deliver on plans</Text>
        <View style={styles.slots}>
          {SLOTS.map((slot) => {
            const on = slots.includes(slot.code);
            return (
              <Tap key={slot.code} onPress={() => toggleSlot(slot.code)} style={[styles.slot, on && styles.slotOn]}>
                <Ionicons name={on ? 'checkmark-circle' : slot.icon} size={20} color={on ? colors.onDark : colors.brand} />
                <Text style={[styles.slotText, on && styles.slotTextOn]}>{slot.label}</Text>
              </Tap>
            );
          })}
        </View>
      </Animated.View>

      <Animated.View entering={enter(3)} style={[styles.card, !offers && styles.dim]}>
        <Text style={styles.section}>What's in the daily thali?</Text>
        <Field
          value={thali}
          onChangeText={setThali}
          placeholder="e.g. 2 sabzi, dal, 4 rotis, rice, salad"
          maxLength={200}
          multiline
        />
        <Text style={styles.hint}>Customers see this when choosing a kitchen.</Text>
      </Animated.View>

      {problem && offers && (
        <View style={styles.problem}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
          <Text style={styles.problemText}>{problem}</Text>
        </View>
      )}
      <Button title="Save" icon="checkmark" onPress={save} loading={saving} disabled={offers && !!problem} />
    </FormScrollView>
  );
}

function Quote({ days, perMeal, label, highlight }: { days: number; perMeal: number; label: string; highlight?: boolean }) {
  return (
    <View style={[styles.quote, highlight && styles.quoteOn]}>
      <Text style={[styles.quoteLabel, highlight && styles.quoteLabelOn]}>{label}</Text>
      <Text style={[styles.quoteTotal, highlight && styles.quoteTotalOn]}>{formatInr(days * perMeal * 100)}</Text>
      <Text style={[styles.quoteEach, highlight && styles.quoteLabelOn]}>
        {days} meals × {formatInr(perMeal * 100)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  flex: { flex: 1 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, gap: 10, ...shadow },
  dim: { opacity: 0.55 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '800', color: colors.text },
  text: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  section: { fontSize: 14, fontWeight: '800', color: colors.text },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  quotes: { flexDirection: 'row', gap: 8 },
  quote: { flex: 1, borderRadius: radius.md, padding: 12, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.line, gap: 2 },
  quoteOn: { backgroundColor: colors.brandDark, borderColor: colors.brandDark },
  quoteLabel: { fontSize: 11.5, fontWeight: '700', color: colors.muted },
  quoteLabelOn: { color: colors.onDarkMuted },
  quoteTotal: { fontSize: 20, fontWeight: '900', color: colors.text },
  quoteTotalOn: { color: colors.onDark },
  quoteEach: { fontSize: 11.5, color: colors.muted },
  slots: { flexDirection: 'row', gap: 8 },
  slot: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.line },
  slotOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  slotText: { fontSize: 13, fontWeight: '800', color: colors.text },
  slotTextOn: { color: colors.onDark },
  problem: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.dangerSoft, borderRadius: radius.sm, padding: 10 },
  problemText: { flex: 1, fontSize: 12.5, color: colors.danger },
});
