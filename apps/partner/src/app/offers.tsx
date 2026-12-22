import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, Card, Chip, colors, enter, FormScrollView, layout, Loading, radius, useSheet } from '@mealmate/ui';

import type { Menu, MenuItem, Offers } from '@/lib/api';
import { formatInr } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useResource } from '@/lib/use-resource';

const PERCENTS = [10, 15, 20, 25, 30, 40, 50];
const CAPS = [null, 3000, 5000, 7500, 10000];
const MINIMUMS = [0, 14900, 19900, 29900];
const DURATIONS: { label: string; days: number | null }[] = [
  { label: 'No end date', days: null },
  { label: 'Today only', days: 0 },
  { label: '3 days', days: 2 },
  { label: '1 week', days: 6 },
  { label: '1 month', days: 29 },
];

/** Today + `days` in India, as YYYY-MM-DD. */
function indiaDate(days: number) {
  const now = new Date(Date.now() + 5.5 * 3600_000 + days * 86_400_000);
  return now.toISOString().slice(0, 10);
}

function endsLabel(endsAt: string | null) {
  if (!endsAt) return 'Runs until you stop it';
  return `Ends ${new Date(endsAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, 11:59 PM`;
}

function discountOn(offer: { percent: number; maxDiscountPaise: number | null; minOrderPaise: number }, subtotal: number) {
  if (subtotal < offer.minOrderPaise) return 0;
  return Math.min(Math.round((subtotal * offer.percent) / 100), offer.maxDiscountPaise ?? Infinity);
}

/** The kitchen's offers: a % off every order, and lower prices on chosen dishes. Paid for by the kitchen. */
export default function OffersScreen() {
  const { request } = useSession();
  const alert = useSheet();
  const offers = useResource<Offers>('/offer');
  const menus = useResource<Menu[]>('/menu');
  const [draft, setDraft] = useState<{ percent: number; maxDiscountPaise: number | null; minOrderPaise: number; days: number | null }>();
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (!offers.data || !menus.data) return <Loading error={offers.error ?? menus.error} />;
  const running = offers.data.offer;
  const base = running ?? offers.data.endedOffer;
  const form = draft ?? {
    percent: base?.percent ?? 20,
    maxDiscountPaise: base ? base.maxDiscountPaise : 5000,
    minOrderPaise: base?.minOrderPaise ?? 19900,
    days: null,
  };
  const set = (change: Partial<typeof form>) => setDraft({ ...form, ...change });
  const dishes = menus.data.flatMap((menu) => menu.items);
  const example = Math.max(form.minOrderPaise, 30000);

  async function refresh() {
    setRefreshing(true);
    await Promise.all([offers.reload(), menus.reload()]);
    setRefreshing(false);
  }

  async function save() {
    setSaving(true);
    try {
      await request('/offer', {
        method: 'PUT',
        body: JSON.stringify({
          percent: form.percent,
          maxDiscountPaise: form.maxDiscountPaise,
          minOrderPaise: form.minOrderPaise,
          endsOn: form.days === null ? null : indiaDate(form.days),
        }),
      });
      setDraft(undefined);
      await offers.reload();
      alert(running ? 'Offer updated' : 'Offer is live 🎉', 'Customers nearby now see it on your kitchen and in their cart.', undefined, {
        icon: 'pricetag',
        tone: 'success',
      });
    } catch (e) {
      alert('Could not save the offer', (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function stop() {
    alert('Stop this offer?', 'Customers stop seeing it right away. Orders already placed keep their discount.', [
      {
        text: 'Stop offer',
        style: 'destructive',
        onPress: async () => {
          try {
            await request('/offer', { method: 'DELETE' });
            setDraft(undefined);
            await offers.reload();
          } catch (e) {
            alert('Could not stop the offer', (e as Error).message);
          }
        },
      },
      { text: 'Keep it', style: 'cancel' },
    ]);
  }

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />}
    >
      {/* What customers see */}
      <Animated.View entering={enter(0)} style={styles.hero}>
        <View style={styles.heroGlow} />
        <Text style={styles.eyebrow}>{running ? 'Live now · customers see' : 'No kitchen offer running'}</Text>
        {running ? (
          <>
            <Text style={styles.heroBadge}>{running.badge}</Text>
            <Text style={styles.heroLabel}>{running.label}</Text>
            <View style={styles.heroFoot}>
              <Ionicons name="time-outline" size={13} color={colors.accentBright} />
              <Text style={styles.heroFootText}>{endsLabel(running.endsAt)}</Text>
            </View>
          </>
        ) : (
          <>
            <Text style={styles.heroTitle}>Bring in more orders</Text>
            <Text style={styles.heroLabel}>
              Kitchens with an offer show up first under “Offers near you” in the customer app.
            </Text>
          </>
        )}
      </Animated.View>

      {/* Kitchen offer */}
      <Animated.View entering={enter(1)}>
        <Text style={styles.groupLabel}>Offer on every order</Text>
        <Card layout={layout}>
          <Text style={styles.fieldLabel}>Discount</Text>
          <View style={styles.chips}>
            {PERCENTS.map((p) => (
              <Chip key={p} label={`${p}%`} active={form.percent === p} onPress={() => set({ percent: p })} />
            ))}
          </View>

          <Text style={styles.fieldLabel}>Maximum discount</Text>
          <View style={styles.chips}>
            {CAPS.map((cap) => (
              <Chip
                key={cap ?? 'none'}
                label={cap ? `Up to ${formatInr(cap)}` : 'No limit'}
                active={form.maxDiscountPaise === cap}
                onPress={() => set({ maxDiscountPaise: cap })}
              />
            ))}
          </View>

          <Text style={styles.fieldLabel}>Minimum order</Text>
          <View style={styles.chips}>
            {MINIMUMS.map((min) => (
              <Chip
                key={min}
                label={min ? `Above ${formatInr(min)}` : 'Any order'}
                active={form.minOrderPaise === min}
                onPress={() => set({ minOrderPaise: min })}
              />
            ))}
          </View>

          <Text style={styles.fieldLabel}>Runs for</Text>
          <View style={styles.chips}>
            {DURATIONS.map((d) => (
              <Chip key={d.label} label={d.label} active={form.days === d.days} onPress={() => set({ days: d.days })} />
            ))}
          </View>

          <View style={styles.example}>
            <Ionicons name="calculator-outline" size={16} color={colors.brand} />
            <Text style={styles.exampleText}>
              On a {formatInr(example)} order the customer saves {formatInr(discountOn(form, example))}. The discount comes out of
              your earnings for that order.
            </Text>
          </View>

          <Button
            title={running ? (draft ? 'Update offer' : 'Offer is live') : 'Start offer'}
            icon="pricetag"
            loading={saving}
            disabled={!!running && !draft}
            onPress={save}
          />
          {running && <Button title="Stop offer" variant="danger" onPress={stop} />}
        </Card>
      </Animated.View>

      {/* Dish offers */}
      <Animated.View entering={enter(2)}>
        <Text style={styles.groupLabel}>Lower price on a dish</Text>
        <Card>
          <Text style={styles.hint}>
            Type an offer price under a dish. Customers see the usual price struck out next to it. Clear it to end the offer.
          </Text>
          {dishes.length === 0 ? (
            <Text style={styles.hint}>Add dishes to your menu first.</Text>
          ) : (
            dishes.map((dish, index) => (
              <View key={dish.id}>
                {index > 0 && <View style={styles.divider} />}
                <DishOfferRow dish={dish} onSaved={() => void Promise.all([menus.reload(), offers.reload()])} />
              </View>
            ))
          )}
        </Card>
      </Animated.View>
    </FormScrollView>
  );
}

function DishOfferRow({ dish, onSaved }: { dish: MenuItem; onSaved: () => void }) {
  const { request } = useSession();
  const current = dish.offerPricePaise && dish.offerPricePaise < dish.pricePaise ? dish.offerPricePaise : null;
  const [text, setText] = useState(current ? String(current / 100) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const typed = text.trim() ? Math.round(Number(text) * 100) : null;
  const changed = typed !== current;
  const invalid = typed !== null && (Number.isNaN(typed) || typed < 100 || typed >= dish.pricePaise);

  async function save(value: number | null) {
    setBusy(true);
    setError(undefined);
    try {
      await request(`/menu/items/${dish.id}`, { method: 'PATCH', body: JSON.stringify({ offerPricePaise: value }) });
      if (value === null) setText('');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.dish}>
      <View style={styles.dishBody}>
        <Text style={styles.dishName} numberOfLines={1}>
          {dish.name}
        </Text>
        <View style={styles.dishPrices}>
          <Text style={[styles.dishPrice, current !== null && styles.dishPriceOld]}>{formatInr(dish.pricePaise)}</Text>
          {current !== null && (
            <>
              <Text style={styles.dishOffer}>{formatInr(current)}</Text>
              <Text style={styles.dishSave}>{Math.round((1 - current / dish.pricePaise) * 100)}% OFF</Text>
            </>
          )}
        </View>
        {invalid ? (
          <Text style={styles.error}>Must be under {formatInr(dish.pricePaise)}</Text>
        ) : error ? (
          <Text style={styles.error}>{error}</Text>
        ) : null}
      </View>
      <View style={[styles.inputWrap, invalid && styles.inputWrapError]}>
        <Text style={styles.rupee}>₹</Text>
        <TextInput
          value={text}
          onChangeText={(value) => setText(value.replace(/[^\d.]/g, ''))}
          placeholder="Offer"
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
          style={styles.input}
          returnKeyType="done"
          onSubmitEditing={() => changed && !invalid && void save(typed)}
          accessibilityLabel={`Offer price for ${dish.name}`}
        />
      </View>
      {busy ? (
        <ActivityIndicator color={colors.brand} style={styles.rowAction} />
      ) : changed ? (
        <Pressable
          hitSlop={8}
          disabled={invalid}
          onPress={() => save(typed)}
          style={[styles.rowAction, styles.saveBtn, invalid && styles.disabled]}
          accessibilityRole="button"
          accessibilityLabel={`Save offer price for ${dish.name}`}
        >
          <Ionicons name="checkmark" size={18} color={colors.onDark} />
        </Pressable>
      ) : current !== null ? (
        <Pressable
          hitSlop={8}
          onPress={() => save(null)}
          style={[styles.rowAction, styles.clearBtn]}
          accessibilityRole="button"
          accessibilityLabel={`End the offer on ${dish.name}`}
        >
          <Ionicons name="close" size={18} color={colors.danger} />
        </Pressable>
      ) : (
        <View style={styles.rowAction} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40, gap: 18 },
  hero: { backgroundColor: colors.brandDark, borderRadius: radius.lg + 4, padding: 18, overflow: 'hidden', gap: 4 },
  heroGlow: {
    position: 'absolute',
    top: -60,
    right: -40,
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: colors.accentBright,
    opacity: 0.18,
  },
  eyebrow: { fontSize: 11.5, fontWeight: '800', color: colors.onDarkMuted, letterSpacing: 0.8, textTransform: 'uppercase' },
  heroBadge: { fontSize: 32, fontWeight: '900', color: colors.accentBright, marginTop: 2 },
  heroTitle: { fontSize: 22, fontWeight: '900', color: colors.onDark, marginTop: 2 },
  heroLabel: { fontSize: 14, color: colors.onDark, lineHeight: 20 },
  heroFoot: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  heroFootText: { fontSize: 12.5, fontWeight: '700', color: colors.accentBright },
  groupLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.muted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginLeft: 4,
  },
  fieldLabel: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  example: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brandSoft,
  },
  exampleText: { flex: 1, fontSize: 12.5, color: colors.text, lineHeight: 18 },
  hint: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  divider: { height: 1, backgroundColor: colors.line },
  dish: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dishBody: { flex: 1, gap: 2 },
  dishName: { fontSize: 14.5, fontWeight: '700', color: colors.text },
  dishPrices: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dishPrice: { fontSize: 13, fontWeight: '700', color: colors.text },
  dishPriceOld: { color: colors.muted, textDecorationLine: 'line-through', fontWeight: '500' },
  dishOffer: { fontSize: 13, fontWeight: '800', color: colors.brand },
  dishSave: {
    fontSize: 10,
    fontWeight: '900',
    color: colors.accent,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
    overflow: 'hidden',
  },
  error: { fontSize: 12, fontWeight: '700', color: colors.danger },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 92,
    height: 42,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
  },
  inputWrapError: { borderColor: colors.danger },
  rupee: { fontSize: 14, fontWeight: '700', color: colors.muted, marginRight: 2 },
  input: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text, paddingVertical: 0 },
  rowAction: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  saveBtn: { borderRadius: 17, backgroundColor: colors.brand },
  clearBtn: { borderRadius: 17, backgroundColor: colors.dangerSoft },
  disabled: { opacity: 0.4 },
});
