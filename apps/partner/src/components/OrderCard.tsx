import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Button, Card, colors, enter, type IconName, layout, radius, useSheet } from '@mealmate/ui';

import type { Fulfillment, Order, OrderStatus } from '@/lib/api';
import { formatDate, formatTime } from '@/lib/format';
import { useSession } from '@/lib/session';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  draft: 'Draft',
  pending_payment: 'Awaiting payment',
  payment_failed: 'Payment failed',
  placed: 'New',
  accepted: 'Accepted',
  preparing: 'Cooking',
  ready: 'Ready',
  out_for_delivery: 'Out for delivery',
  delivered: 'Completed',
  cancelled: 'Cancelled',
};

function statusLabel({ status, fulfillment }: Order) {
  if (status === 'delivered') return fulfillment === 'pickup' ? 'Picked up' : 'Delivered';
  if (status === 'ready' && fulfillment === 'pickup') return 'Ready for pickup';
  return STATUS_LABEL[status];
}

const STATUS_TONE: Partial<Record<OrderStatus, { color: string; soft: string }>> = {
  placed: { color: colors.accent, soft: colors.accentSoft },
  accepted: { color: colors.info, soft: colors.infoSoft },
  preparing: { color: colors.info, soft: colors.infoSoft },
  ready: { color: colors.brand, soft: colors.brandSoft },
  out_for_delivery: { color: colors.violet, soft: colors.violetSoft },
  delivered: { color: colors.brand, soft: colors.brandSoft },
  cancelled: { color: colors.danger, soft: colors.dangerSoft },
};

const ACTION: Record<Fulfillment, Partial<Record<OrderStatus, { label: string; icon: IconName }>>> = {
  delivery: {
    accepted: { label: 'Accept order', icon: 'checkmark-circle' },
    preparing: { label: 'Start cooking', icon: 'flame' },
    ready: { label: 'Mark ready', icon: 'bag-check' },
    out_for_delivery: { label: 'Start delivery', icon: 'bicycle' },
    delivered: { label: 'Mark delivered', icon: 'home' },
  },
  pickup: {
    accepted: { label: 'Accept order', icon: 'checkmark-circle' },
    preparing: { label: 'Start cooking', icon: 'flame' },
    ready: { label: 'Mark ready for pickup', icon: 'bag-check' },
    delivered: { label: 'Handed to customer', icon: 'hand-left' },
  },
};

export function OrderCard({
  order,
  index,
  onChanged,
}: {
  order: Order;
  /** Position in the list, for the staggered entrance. */
  index: number;
  onChanged: () => Promise<unknown>;
}) {
  const { request } = useSession();
  const alert = useSheet();
  const [busy, setBusy] = useState(false);
  const next = order.allowedTransitions[0];
  const action = next && ACTION[order.fulfillment][next];
  const tone = STATUS_TONE[order.status] ?? { color: colors.muted, soft: colors.bg };
  const address = order.address;
  const isDelivery = order.fulfillment === 'delivery';

  async function advance(status: OrderStatus) {
    setBusy(true);
    try {
      await request(`/orders/${order.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await onChanged();
    } catch (e) {
      alert('Could not update order', (e as Error).message);
      // It may have been cancelled meanwhile: show what it is now.
      void onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card entering={enter(index)} layout={layout} style={[styles.card, { borderLeftColor: tone.color }]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.id}>#{order.id.slice(-6).toUpperCase()}</Text>
          <Text style={styles.meta}>
            {order.mealSlot?.displayName} · {formatDate(order.createdAt)}, {formatTime(order.createdAt)}
          </Text>
        </View>
        <Animated.Text key={order.status} entering={FadeIn} style={[styles.pill, { color: tone.color, backgroundColor: tone.soft }]}>
          {statusLabel(order)}
        </Animated.Text>
      </View>

      <View style={styles.fulfillment}>
        <View style={styles.fulfillmentPill}>
          <Ionicons name={isDelivery ? 'bicycle' : 'walk'} size={15} color={colors.brand} />
          <Text style={styles.fulfillmentText}>
            {isDelivery ? 'Kitchen delivery' : 'Self pickup'}
            {order.distanceMeters === null ? '' : ` · ${order.distanceMeters} m`}
          </Text>
        </View>
        {address?.latitude != null && address.longitude != null && (
          <Pressable
            hitSlop={8}
            style={styles.mapLink}
            onPress={() =>
              Linking.openURL(
                `https://www.google.com/maps/dir/?api=1&destination=${address.latitude},${address.longitude}`,
              )
            }
          >
            <Ionicons name="navigate" size={14} color={colors.info} />
            <Text style={styles.mapLinkText}>Maps</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.items}>
        {order.items.map((item) => (
          <Text key={item.id} style={styles.item}>
            <Text style={styles.qty}>{item.quantity}× </Text>
            {item.nameSnapshot}
          </Text>
        ))}
      </View>

      {address && (
        <View style={styles.row}>
          <Ionicons name="location-outline" size={15} color={colors.muted} />
          <Text style={styles.address}>
            {[address.pgName, address.roomFlat, address.line1, address.landmark].filter(Boolean).join(', ')}
          </Text>
        </View>
      )}
      {order.status === 'cancelled' && (
        <View style={styles.cancelled}>
          <Ionicons name="close-circle" size={16} color={colors.danger} />
          <Text style={styles.cancelledText}>
            {order.cancellation?.note || 'Cancelled'}
            {order.cancellation ? ` · ${formatTime(order.cancellation.createdAt)}` : ''}
            {'\n'}
            <Text style={styles.cancelledHint}>Don't prepare this order. Any payment goes back to the customer.</Text>
          </Text>
        </View>
      )}
      {address?.instructions && <Text style={styles.note}>Delivery: {address.instructions}</Text>}
      {order.notes && <Text style={styles.note}>Note: {order.notes}</Text>}

      {next && action && (
        <Button title={action.label} icon={action.icon} loading={busy} onPress={() => advance(next)} style={styles.action} />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderLeftWidth: 5 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  id: { fontSize: 17, fontWeight: '800', color: colors.text, letterSpacing: 0.3 },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  pill: {
    fontSize: 12,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  fulfillment: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fulfillmentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  fulfillmentText: { fontSize: 12, fontWeight: '700', color: colors.brand },
  mapLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  mapLinkText: { fontSize: 13, fontWeight: '700', color: colors.info },
  items: { gap: 4, paddingVertical: 4 },
  item: { fontSize: 16, fontWeight: '600', color: colors.text },
  qty: { fontWeight: '800', color: colors.accent },
  row: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  address: { flex: 1, fontSize: 13, color: colors.muted, lineHeight: 18 },
  note: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accent,
    backgroundColor: colors.accentSoft,
    padding: 8,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  action: { marginTop: 4 },
  cancelled: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.dangerSoft,
    padding: 10,
    borderRadius: radius.sm,
  },
  cancelledText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.danger, lineHeight: 18 },
  cancelledHint: { fontWeight: '500', color: colors.text },
});
