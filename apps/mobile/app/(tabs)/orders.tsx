import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import { colors, enter, PulseDot, radius, shadow, Tap, useSheet, usePushReceived } from '@mealmate/ui';
import { CustomerService, Order, payForOrder } from '@/lib/api';
import { isLive, liveStatusText, rupees, statusLabel, UNPAID_STATUSES } from '@/lib/orders';
import { useBackToAccount } from '@/lib/back-to-account';

export default function OrdersScreen() {
  useBackToAccount();
  const alert = useSheet();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function loadOrders() {
    try {
      const list = await CustomerService.getOrders();
      setOrders(list);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  // Refresh whenever the tab is opened, so new orders and kitchen updates show up.
  useFocusEffect(
    useCallback(() => {
      loadOrders();
    }, []),
  );
  usePushReceived((data) => {
    if (data.type === 'order') loadOrders();
  });

  async function pay(order: Order) {
    setBusyId(order.id);
    try {
      const outcome = await payForOrder(order.id);
      if (outcome === 'paid') alert('Order placed!', 'Payment received. The kitchen has your order.', undefined, { icon: 'checkmark' });
      else if (outcome === 'processing') alert('Payment processing', 'We’re waiting for your bank to confirm the payment.');
      else if (outcome === 'failed')
        alert('Payment failed', 'The payment didn’t go through. If money was deducted, your bank refunds it automatically.');
      else if (outcome === 'closed') alert('Order not placed', 'This order can’t be paid any more. Please order again.');
    } catch (err) {
      alert('Payment', err instanceof Error ? err.message : 'Please try again');
    } finally {
      setBusyId(null);
      loadOrders();
    }
  }

  function cancel(order: Order) {
    alert('Cancel this order?', 'It hasn’t been paid, so nothing is charged.', [
      {
        text: 'Cancel Order',
        style: 'destructive',
        onPress: () => {
          setBusyId(order.id);
          CustomerService.cancelOrder(order.id)
            .catch((err) => alert('Could not cancel', err instanceof Error ? err.message : 'Please try again'))
            .finally(() => {
              setBusyId(null);
              loadOrders();
            });
        },
      },
      { text: 'Keep', style: 'cancel' },
    ]);
  }

  function getStepIndex(status: string): number {
    switch (status) {
      case 'placed':
        return 0;
      case 'accepted':
        return 1;
      case 'preparing':
        return 2;
      case 'ready':
      case 'out_for_delivery':
        return 3;
      case 'delivered':
        return 4;
      default:
        return 0;
    }
  }

  const steps = [
    { label: 'Placed', icon: 'checkmark-circle' },
    { label: 'Accepted', icon: 'restaurant' },
    { label: 'Cooking', icon: 'flame' },
    { label: 'Delivery', icon: 'bicycle' },
    { label: 'Delivered', icon: 'home' },
  ];

  return (
    <View style={styles.safe}>
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.brand} />
          <Text style={styles.loadingText}>Loading your orders...</Text>
        </View>
      ) : orders.length === 0 ? (
        <Animated.View entering={FadeIn} style={styles.centerBox}>
          <Ionicons name="receipt-outline" size={48} color={colors.muted} />
          <Text style={styles.emptyTitle}>No Orders Placed Yet</Text>
          <Text style={styles.emptySub}>
            Order your first homestyle thali from the Daily Tiffin tab!
          </Text>
        </Animated.View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadOrders(); }} />
          }
          renderItem={({ item, index }) => {
            const currentStep = getStepIndex(item.status);
            const unpaid = UNPAID_STATUSES.includes(item.status);
            const live = isLive(item.status);

            return (
              <Animated.View entering={enter(index)}>
              <Pressable
                onPress={() => router.push({ pathname: '/order/[id]', params: { id: item.id } })}
                style={({ pressed }) => [styles.orderCard, live && styles.orderCardLive, pressed && styles.orderCardPressed]}>
                {/* Header */}
                <View style={styles.cardHeader}>
                  <View>
                    <Text style={styles.kitchenTitle}>
                      {item.partner?.businessName || 'Ghar Ka Khana Kitchen'}
                    </Text>
                    <Text style={styles.orderMeta}>
                      #{item.id.slice(-6).toUpperCase()} • {new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      unpaid ? styles.statusPillUnpaid : live ? styles.statusPillLive : styles.statusPillDone,
                    ]}>
                    <Text
                      style={[
                        styles.statusPillText,
                        unpaid ? styles.statusTextUnpaid : live ? styles.statusTextLive : styles.statusTextDone,
                      ]}>
                      {statusLabel(item).toUpperCase()}
                    </Text>
                  </View>
                </View>

                {item.fulfillment === 'pickup' && item.partner?.address && (
                  <Pressable
                    onPress={() =>
                      Linking.openURL(
                        `https://www.google.com/maps/dir/?api=1&destination=${item.partner?.latitude},${item.partner?.longitude}`,
                      )
                    }>
                    <Text style={styles.pickupText}>
                      🚶 Pickup from {item.partner.address} · Open in Maps
                    </Text>
                  </Pressable>
                )}

                {unpaid && (
                  <View style={styles.payBox}>
                    <Text style={styles.payBoxText}>
                      {item.status === 'payment_failed'
                        ? 'The payment didn’t go through. Try again to send this order to the kitchen.'
                        : 'Not paid yet. Pay within 30 minutes of ordering to send it to the kitchen.'}
                    </Text>
                    <View style={styles.payActions}>
                      <Tap style={[styles.payBtn, busyId === item.id && { opacity: 0.6 }]} disabled={busyId === item.id} onPress={() => pay(item)}>
                        {busyId === item.id ? (
                          <ActivityIndicator size="small" color={colors.onDark} />
                        ) : (
                          <Text style={styles.payBtnText}>Pay {rupees(item.totalPaise)}</Text>
                        )}
                      </Tap>
                      <Pressable hitSlop={8} disabled={busyId === item.id} onPress={() => cancel(item)}>
                        <Text style={styles.cancelText}>Cancel</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* Progress Stepper for Live Orders */}
                {live && (
                  <View style={styles.stepperContainer}>
                    <View style={styles.liveHeadingRow}>
                      <PulseDot color={colors.brand} />
                      <Text style={styles.liveTrackerHeading}>LIVE STATUS: {liveStatusText(item)}</Text>
                    </View>
                    <View style={styles.stepperRow}>
                      {steps.map((st, i) => {
                        const isCompleted = i <= currentStep;
                        return (
                          <View key={st.label} style={styles.stepCol}>
                            <View
                              style={[
                                styles.stepCircle,
                                isCompleted && styles.stepCircleActive,
                              ]}>
                              <Ionicons
                                name={st.icon as any}
                                size={14}
                                color={isCompleted ? '#ffffff' : colors.muted}
                              />
                            </View>
                            <Text
                              style={[
                                styles.stepLabel,
                                isCompleted && styles.stepLabelActive,
                              ]}>
                              {st.label}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                )}

                {/* Items snapshot */}
                <View style={styles.itemsList}>
                  {item.items.map((it) => (
                    <View key={it.id} style={styles.itemRow}>
                      <Text style={styles.itemName}>
                        {it.quantity}x {it.nameSnapshot}
                      </Text>
                      <Text style={styles.itemPrice}>
                        ₹{(it.pricePaiseSnapshot * it.quantity) / 100}
                      </Text>
                    </View>
                  ))}
                </View>

                {/* Footer Total & Address */}
                <View style={styles.cardFooter}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.footerAddress} numberOfLines={1}>
                      {item.fulfillment === 'pickup'
                        ? `🚶 Pickup · ${item.partner?.businessName ?? 'Kitchen'}`
                        : `📍 ${item.address?.pgName || 'PG'}${item.address?.roomFlat ? ` • Room ${item.address.roomFlat}` : ''}`}
                    </Text>
                  </View>
                  <Text style={styles.totalAmount}>{rupees(item.totalPaise)}</Text>
                </View>
                <View style={styles.detailsLink}>
                  <Text style={styles.detailsLinkText}>View details</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.brand} />
                </View>
              </Pressable>
              </Animated.View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  listContent: {
    padding: 16,
    backgroundColor: colors.bg,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 14,
    color: colors.muted,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: 12,
  },
  emptySub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
    textAlign: 'center',
  },
  orderCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 16,
    ...shadow,
  },
  orderCardPressed: {
    opacity: 0.85,
  },
  detailsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
    marginTop: 10,
  },
  detailsLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.brand,
  },
  orderCardLive: {
    borderColor: colors.brand,
    borderWidth: 1.5,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  kitchenTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  pickupText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.brand,
    marginBottom: 10,
  },
  orderMeta: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusPillLive: {
    backgroundColor: colors.brandSoft,
  },
  statusPillDone: {
    backgroundColor: colors.line,
  },
  statusPillUnpaid: {
    backgroundColor: colors.accentSoft,
  },
  statusTextUnpaid: {
    color: colors.accent,
  },
  payBox: {
    backgroundColor: colors.accentSoft,
    borderRadius: 10,
    padding: 12,
    marginTop: 12,
    gap: 10,
  },
  payBoxText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  payActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  payBtn: {
    backgroundColor: colors.brand,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    minWidth: 110,
    alignItems: 'center',
  },
  payBtnText: {
    color: colors.onDark,
    fontSize: 13,
    fontWeight: '800',
  },
  cancelText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  statusTextLive: {
    color: colors.brandDark,
  },
  statusTextDone: {
    color: colors.muted,
  },
  stepperContainer: {
    backgroundColor: colors.brandSoft,
    padding: 12,
    borderRadius: 10,
    marginTop: 12,
  },
  liveHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  liveTrackerHeading: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: colors.brandDark,
  },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepCol: {
    alignItems: 'center',
    flex: 1,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleActive: {
    backgroundColor: colors.brand,
  },
  stepLabel: {
    fontSize: 9,
    color: colors.muted,
    marginTop: 4,
    fontWeight: '600',
  },
  stepLabelActive: {
    color: colors.brandDark,
    fontWeight: '700',
  },
  itemsList: {
    paddingVertical: 12,
    gap: 6,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  itemName: {
    fontSize: 13,
    color: colors.text,
    fontWeight: '600',
  },
  itemPrice: {
    fontSize: 13,
    color: colors.text,
    fontWeight: '700',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  footerAddress: {
    fontSize: 11,
    color: colors.muted,
  },
  totalAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
});
