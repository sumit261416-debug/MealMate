import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeInDown, SlideInDown, SlideOutDown, ZoomIn } from 'react-native-reanimated';
import { colors, enter, radius, shadow, Tap } from '@mealmate/ui';
import {
  addressPoint,
  addToCart,
  CustomerAddress,
  CustomerService,
  devicePoint,
  getCart,
  getCartCount,
  getCartTotalPaise,
  Kitchen,
  MealSlot,
  MenuItem,
  removeFromCart,
  subscribeCart,
} from '@/lib/api';

export default function HomeScreen() {
  const router = useRouter();
  const [kitchens, setKitchens] = useState<Kitchen[]>([]);
  const [radiusMeters, setRadiusMeters] = useState<number>();
  const [deliverTo, setDeliverTo] = useState<CustomerAddress>();
  const [mealSlots, setMealSlots] = useState<MealSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string>('lunch');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [cartCount, setCartCount] = useState(getCartCount());
  const [cartTotal, setCartTotal] = useState(getCartTotalPaise());

  useEffect(() => {
    const unsubscribe = subscribeCart(() => {
      setCartCount(getCartCount());
      setCartTotal(getCartTotalPaise());
    });
    return unsubscribe;
  }, []);

  async function loadData() {
    setError(null);
    try {
      const [slotsData, addresses] = await Promise.all([
        CustomerService.getMealSlots().catch(() => []),
        CustomerService.getAddresses().catch(() => []),
      ]);
      setMealSlots(slotsData);

      // Kitchens are listed around the address orders go to, else around the device.
      const address = addresses.find((a) => a.isDefault) ?? addresses[0];
      setDeliverTo(addressPoint(address) ? address : undefined);
      const point = addressPoint(address) ?? (await devicePoint());
      if (!point) {
        setError({
          title: 'Location not available',
          message: 'Turn on location access or save a delivery address to see kitchens near you.',
        });
        return;
      }
      const search = await CustomerService.getKitchens(point);
      setKitchens(search.kitchens);
      setRadiusMeters(search.radiusMeters);
    } catch (err) {
      setError({
        title: 'Unable to connect',
        message: err instanceof Error ? err.message : 'Failed to load daily tiffins',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function onRefresh() {
    setRefreshing(true);
    loadData();
  }

  function getItemCartQuantity(itemId: string) {
    const item = getCart().find((c) => c.item.id === itemId);
    return item ? item.quantity : 0;
  }

  return (
    <View style={styles.safe}>
      {/* Header Locality & Quick User Bar */}
      <Animated.View entering={enter(0)} style={styles.headerBar}>
        <View style={styles.locationContainer}>
          <View style={styles.locationPinRow}>
            <Ionicons name="location-sharp" size={16} color={colors.accentBright} />
            <Text style={styles.locationTitle}>
              {deliverTo ? deliverTo.pgName || deliverTo.line1 : 'Your current location'}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.onDarkMuted} />
          </View>
          <Text style={styles.locationSub}>
            Kitchens within {radiusMeters ?? 1000} m{deliverTo ? ` of ${deliverTo.line1}` : ''}
          </Text>
        </View>

        <Tap style={styles.avatarButton} onPress={() => router.push('/(tabs)/profile')}>
          <Ionicons name="person-circle" size={34} color={colors.accentBright} />
        </Tap>
      </Animated.View>

      {/* Meal Slots Selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.slotRow}
        contentContainerStyle={styles.slotRowContent}>
        {['lunch', 'dinner', 'breakfast'].map((slotKey) => {
          const isSelected = selectedSlot === slotKey;
          const label =
            slotKey === 'lunch'
              ? '☀️ Lunch (12:30 PM)'
              : slotKey === 'dinner'
              ? '🌙 Dinner (8:00 PM)'
              : '☕ Breakfast (8:30 AM)';
          return (
            <Tap
              key={slotKey}
              style={[styles.slotChip, isSelected && styles.slotChipActive]}
              onPress={() => setSelectedSlot(slotKey)}>
              <Text style={[styles.slotChipText, isSelected && styles.slotChipTextActive]}>
                {label}
              </Text>
            </Tap>
          );
        })}
      </ScrollView>

      {/* Main Content Area */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.brand} />
          <Text style={styles.loadingText}>Fetching today’s homestyle tiffins...</Text>
        </View>
      ) : error ? (
        <Animated.View entering={FadeIn} style={styles.centerBox}>
          <Ionicons name="alert-circle-outline" size={44} color={colors.danger} />
          <Text style={styles.errorTitle}>{error.title}</Text>
          <Text style={styles.errorText}>{error.message}</Text>
          <Tap style={styles.retryBtn} onPress={loadData}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </Tap>
        </Animated.View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
          {/* Quality Guarantee Banner */}
          <Animated.View entering={enter(1)} style={styles.trustBanner}>
            <View style={styles.trustIconWrap}>
              <Ionicons name="shield-checkmark" size={20} color={colors.brandDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.trustTitle}>100% Homestyle Quality Guaranteed</Text>
              <Text style={styles.trustDesc}>
                FSSAI certified kitchens • Prepared fresh with minimal oil & ghar ka swaad.
              </Text>
            </View>
          </Animated.View>

          {/* Kitchens & Menus List */}
          <Text style={styles.sectionHeading}>Today’s Available Tiffin Kitchens</Text>

          {kitchens.length === 0 ? (
            <Animated.View entering={enter(2)} style={styles.emptyCard}>
              <Ionicons name="restaurant-outline" size={38} color={colors.muted} />
              <Text style={styles.emptyTitle}>No kitchens near you yet</Text>
              <Text style={styles.emptySub}>
                We show home kitchens within {radiusMeters ?? 1000} m of your address.
              </Text>
            </Animated.View>
          ) : (
            kitchens.map((kitchen, i) => (
              <Animated.View key={kitchen.id} entering={enter(i + 2)} style={styles.kitchenCard}>
                {/* Kitchen Header */}
                <View style={styles.kitchenHeader}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.titleRow}>
                      <Text style={styles.kitchenName}>{kitchen.businessName}</Text>
                    </View>
                    <Text style={styles.kitchenMeta}>
                      📍 {kitchen.distanceMeters} m away •{' '}
                      {[kitchen.offersDelivery && 'Delivery', kitchen.offersPickup && 'Pickup']
                        .filter(Boolean)
                        .join(' • ')}
                    </Text>
                  </View>
                </View>

                {/* Kitchen Dishes */}
                <View style={styles.dishesList}>
                  {kitchen.menus.flatMap((menu) =>
                    menu.items.map((item) => {
                      const qty = getItemCartQuantity(item.id);
                      return (
                        <View key={item.id} style={styles.dishCard}>
                          <View style={styles.dishInfo}>
                            <View style={styles.dishHeaderRow}>
                              <View style={styles.vegIndicator}>
                                <View style={styles.vegDot} />
                              </View>
                              <Text style={styles.dishName}>{item.name}</Text>
                            </View>

                            <Text style={styles.dishPrice}>₹{item.pricePaise / 100}</Text>

                            {item.description ? (
                              <Text style={styles.dishDesc} numberOfLines={2}>
                                {item.description}
                              </Text>
                            ) : null}

                            {item.dailyCapacity ? (
                              <View style={styles.capacityBadge}>
                                <Text style={styles.capacityText}>
                                  🔥 {item.dailyCapacity} portions left today
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          {/* Add / Quantity Stepper */}
                          <View style={styles.dishAction}>
                            {qty === 0 ? (
                              <Tap style={styles.addButton} onPress={() => addToCart(item, kitchen)}>
                                <Text style={styles.addButtonText}>ADD +</Text>
                              </Tap>
                            ) : (
                              <Animated.View entering={ZoomIn.springify()} style={styles.stepperBox}>
                                <Pressable
                                  style={styles.stepperBtn}
                                  onPress={() => removeFromCart(item.id)}>
                                  <Text style={styles.stepperBtnText}>−</Text>
                                </Pressable>
                                <Animated.Text key={qty} entering={ZoomIn.duration(180)} style={styles.stepperCount}>
                                  {qty}
                                </Animated.Text>
                                <Pressable
                                  style={styles.stepperBtn}
                                  onPress={() => addToCart(item, kitchen)}>
                                  <Text style={styles.stepperBtnText}>+</Text>
                                </Pressable>
                              </Animated.View>
                            )}
                          </View>
                        </View>
                      );
                    }),
                  )}
                </View>
              </Animated.View>
            ))
          )}

          <View style={{ height: cartCount > 0 ? 100 : 40 }} />
        </ScrollView>
      )}

      {/* Floating Bottom Cart Bar */}
      {cartCount > 0 && (
        <Animated.View
          entering={SlideInDown.springify()}
          exiting={SlideOutDown}
          style={styles.floatingCartWrap}>
          <Tap style={styles.floatingCart} onPress={() => router.push('/cart')}>
            <View>
              <Animated.Text key={cartCount} entering={FadeInDown.duration(200)} style={styles.floatingCartItems}>
                {cartCount} {cartCount === 1 ? 'Tiffin' : 'Tiffins'} • ₹{cartTotal / 100}
              </Animated.Text>
              <Text style={styles.floatingCartSub}>PG Room Delivery Included</Text>
            </View>
            <View style={styles.cartActionRow}>
              <Text style={styles.cartActionText}>View Cart</Text>
              <Ionicons name="arrow-forward" size={18} color={colors.onDark} />
            </View>
          </Tap>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 4,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.brandDark,
    ...shadow,
  },
  locationContainer: {
    flex: 1,
  },
  locationPinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.onDark,
  },
  locationSub: {
    fontSize: 12,
    color: colors.onDarkMuted,
    marginTop: 4,
  },
  avatarButton: {
    marginLeft: 12,
  },
  slotRow: {
    // A horizontal ScrollView otherwise stretches to fill the column's free height.
    flexGrow: 0,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  slotRowContent: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  slotChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  slotChipActive: {
    backgroundColor: colors.brandSoft,
    borderColor: colors.brand,
  },
  slotChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  slotChipTextActive: {
    color: colors.brandDark,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrollContent: {
    padding: 16,
  },
  trustBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.brandSoft,
    borderColor: colors.brandSoft,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  trustIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trustTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.brandDark,
  },
  trustDesc: {
    fontSize: 11,
    color: colors.brandDark,
    marginTop: 2,
    lineHeight: 16,
  },
  sectionHeading: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 12,
  },
  kitchenCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    marginBottom: 16,
    padding: 16,
    ...shadow,
  },
  kitchenHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kitchenName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  kitchenMeta: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
  },
  dishesList: {
    paddingTop: 10,
    gap: 12,
  },
  dishCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.bg,
  },
  dishInfo: {
    flex: 1,
    paddingRight: 12,
  },
  dishHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  vegIndicator: {
    width: 14,
    height: 14,
    borderWidth: 1.5,
    borderColor: colors.brand,
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vegDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.brand,
  },
  dishName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  dishPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
    marginTop: 3,
  },
  dishDesc: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 3,
    lineHeight: 16,
  },
  capacityBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 4,
  },
  capacityText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.accent,
  },
  dishAction: {
    minWidth: 80,
    alignItems: 'flex-end',
  },
  addButton: {
    backgroundColor: colors.brand,
    borderRadius: radius.pill,
    paddingVertical: 8,
    paddingHorizontal: 18,
  },
  addButtonText: {
    color: colors.onDark,
    fontSize: 13,
    fontWeight: '800',
  },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.brand,
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  stepperBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  stepperBtnText: {
    color: colors.onDark,
    fontSize: 16,
    fontWeight: '800',
  },
  stepperCount: {
    color: colors.onDark,
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.muted,
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: 10,
  },
  errorText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 4,
  },
  retryBtn: {
    marginTop: 14,
    backgroundColor: colors.brand,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: {
    color: colors.onDark,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 30,
    alignItems: 'center',
    ...shadow,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginTop: 8,
  },
  emptySub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    textAlign: 'center',
  },
  floatingCartWrap: {
    position: 'absolute',
    bottom: 12,
    left: 16,
    right: 16,
  },
  floatingCart: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.text,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  floatingCartItems: {
    color: colors.onDark,
    fontSize: 15,
    fontWeight: '800',
  },
  floatingCartSub: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 1,
  },
  cartActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cartActionText: {
    color: colors.onDark,
    fontSize: 14,
    fontWeight: '700',
  },
});
