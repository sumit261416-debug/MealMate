import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '@mealmate/ui';

import type { Order } from '@/lib/api';
import { dayLabel, orderNumber, rupees, SLOT_TIMES } from '@/lib/orders';

// More dishes than this show as "+2 more dishes", so the sheet fits on small phones.
const SHOWN_ITEMS = 3;

/** A just-placed order at a glance: its number and slot, the dishes, where it goes, and the total. */
export function PlacedOrderSummary({ order, paid }: { order: Order; paid: boolean }) {
  const pickup = order.fulfillment === 'pickup';
  const slotTime = order.mealSlot ? SLOT_TIMES[order.mealSlot.code] : undefined;
  const shown = order.items.slice(0, SHOWN_ITEMS);
  const more = order.items.length - shown.length;
  // The dishes add up to the subtotal; say what the rest of the total is for.
  const discount = order.discountPaise ?? 0;
  const extras = order.totalPaise - order.subtotalPaise + discount;
  const extrasFor = [
    order.deliveryFeePaise > 0 && 'delivery',
    order.platformFeePaise > 0 && 'packaging',
    order.taxPaise > 0 && 'taxes',
  ].filter(Boolean);
  const place = pickup
    ? [order.partner?.businessName, order.partner?.address].filter(Boolean).join(', ')
    : order.address &&
      ([order.address.pgName, order.address.roomFlat && `Room ${order.address.roomFlat}`].filter(Boolean).join(' • ') ||
        order.address.line1);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.number}>Order {orderNumber(order.id)}</Text>
        {order.mealSlot ? (
          <View style={styles.slotChip}>
            <Text style={styles.slotText}>
              {order.mealSlot.displayName} · {dayLabel(order.deliveryDate)}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.items}>
        {shown.map((item) => (
          <View key={item.id} style={styles.itemRow}>
            <Text style={styles.qty}>{item.quantity}×</Text>
            <Text style={styles.itemName} numberOfLines={1}>
              {item.nameSnapshot}
            </Text>
            <Text style={styles.itemPrice}>{rupees(item.pricePaiseSnapshot * item.quantity)}</Text>
          </View>
        ))}
        {more > 0 ? (
          <Text style={styles.more}>
            +{more} more {more === 1 ? 'dish' : 'dishes'}
          </Text>
        ) : null}
      </View>

      <View style={styles.divider} />

      <View style={styles.infoRow}>
        <View style={styles.infoIcon}>
          <Ionicons name={pickup ? 'walk-outline' : 'bicycle-outline'} size={16} color={colors.brand} />
        </View>
        <View style={styles.infoBody}>
          <Text style={styles.infoTitle}>
            {pickup ? 'Pick up' : 'Delivery'}
            {slotTime ? ` · ${slotTime}` : ''}
          </Text>
          {place ? (
            <Text style={styles.infoText} numberOfLines={2}>
              {place}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.totalRow}>
        <View>
          <Text style={styles.totalLabel}>{paid ? 'Total paid' : 'Total'}</Text>
          {extras > 0 && extrasFor.length ? (
            <Text style={styles.totalNote}>
              Incl. {rupees(extras)} {extrasFor.join(' & ')}
            </Text>
          ) : null}
          {discount > 0 ? <Text style={styles.saved}>Kitchen offer saved you {rupees(discount)}</Text> : null}
        </View>
        <Text style={styles.total}>{rupees(order.totalPaise)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    marginTop: 8,
    gap: 10,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  number: { fontSize: 15, fontWeight: '800', color: colors.text },
  slotChip: { backgroundColor: colors.brandSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  slotText: { fontSize: 12, fontWeight: '700', color: colors.brand },
  items: { gap: 6 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qty: { minWidth: 22, fontSize: 13, fontWeight: '800', color: colors.accent },
  itemName: { flex: 1, fontSize: 14, color: colors.text },
  itemPrice: { fontSize: 14, fontWeight: '600', color: colors.text },
  more: { fontSize: 12, color: colors.muted, marginLeft: 30 },
  divider: { height: 1, backgroundColor: colors.line },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  infoIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBody: { flex: 1, gap: 2 },
  infoTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  infoText: { fontSize: 13, lineHeight: 18, color: colors.muted },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totalLabel: { fontSize: 14, fontWeight: '600', color: colors.muted },
  saved: { fontSize: 12, fontWeight: '800', color: colors.brand, marginTop: 2 },
  totalNote: { fontSize: 12, color: colors.muted, marginTop: 1 },
  total: { fontSize: 18, fontWeight: '800', color: colors.text },
});
