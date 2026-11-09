import React, { useEffect, useState } from 'react';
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
import Animated, { FadeIn } from 'react-native-reanimated';
import { colors, enter, PulseDot, radius, shadow } from '@mealmate/ui';
import { CustomerService, Order } from '@/lib/api';

function liveStatusText({ status, fulfillment }: Order) {
  switch (status) {
    case 'placed':
      return 'Kitchen is reviewing your order';
    case 'accepted':
      return 'Kitchen accepted your order';
    case 'preparing':
      return 'Chef is cooking fresh rotis & dal';
    case 'out_for_delivery':
      return 'Kitchen is on the way to you';
    default:
      return fulfillment === 'pickup' ? 'Ready — pick it up from the kitchen' : 'Packed — the kitchen will deliver shortly';
  }
}

export default function OrdersScreen() {
  const [orders, setOrders] = useState<Order[]>([]);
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

  useEffect(() => {
    loadOrders();
  }, []);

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
            const isLive = item.status !== 'delivered' && item.status !== 'cancelled';

            return (
              <Animated.View entering={enter(index)} style={[styles.orderCard, isLive && styles.orderCardLive]}>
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
                      isLive ? styles.statusPillLive : styles.statusPillDone,
                    ]}>
                    <Text
                      style={[
                        styles.statusPillText,
                        isLive ? styles.statusTextLive : styles.statusTextDone,
                      ]}>
                      {item.status.toUpperCase()}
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

                {/* Progress Stepper for Live Orders */}
                {isLive && (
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
                      📍 {item.address?.pgName || 'PG'} • Room {item.address?.roomFlat || '204'}
                    </Text>
                  </View>
                  <Text style={styles.totalAmount}>₹{item.totalPaise / 100}</Text>
                </View>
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
