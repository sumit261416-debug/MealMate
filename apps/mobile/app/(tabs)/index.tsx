import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  FadeIn,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { colors, enter, radius, shadow, Tap } from '@mealmate/ui';
import {
  addressPoint,
  addToCart,
  CustomerAddress,
  CustomerService,
  devicePoint,
  dishPrice,
  formatDistance,
  getCart,
  getCartCount,
  getCartTotalPaise,
  Kitchen,
  KitchenOffer,
  MealSlot,
  MenuItem,
  placeName,
  removeFromCart,
  ServiceAreaCheck,
  subscribeCart,
} from '@/lib/api';
import { AddAddressModal } from '@/components/AddAddressModal';
import { CURRENT_LOCATION, LocationPicker } from '@/components/LocationPicker';
import { getChosenArea, setChosenArea } from '@/lib/area';
import { rupees } from '@/lib/orders';

/** "Till 31 Dec" for an offer with an end date. */
function offerUntil(offer: KitchenOffer) {
  if (!offer.endsAt) return null;
  return `Till ${new Date(offer.endsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}`;
}

/** Dishes of this kitchen with a lower offer price. */
function dishDeals(kitchen: Kitchen) {
  return kitchen.menus.flatMap((menu) => menu.items).filter((item) => dishPrice(item) < item.pricePaise);
}

export default function HomeScreen() {
  const router = useRouter();
  const listRef = useRef<ComponentRef<typeof Animated.ScrollView>>(null);
  // Where each kitchen card sits in the list, so an offer card can scroll to it.
  const kitchenY = useRef<Record<string, number>>({});
  const [kitchens, setKitchens] = useState<Kitchen[]>([]);
  const [radiusMeters, setRadiusMeters] = useState<number>();
  // Set when MealMate isn't running at the chosen place (city switched off, or not launched there yet).
  const [closedHere, setClosedHere] = useState<ServiceAreaCheck | null>(null);
  const [deliverTo, setDeliverTo] = useState<CustomerAddress>();
  // Where kitchens are listed around: an address id or CURRENT_LOCATION. Unset: the default address.
  const [around, setAround] = useState<string | undefined>(getChosenArea);
  // Only the latest load may update the list: a slow answer for an earlier pick must not overwrite it.
  const latestLoad = useRef(0);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [hereName, setHereName] = useState<string | null>(null);
  // GPS gave no fix, so the list is around the default address instead.
  const [fellBack, setFellBack] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [addingAddress, setAddingAddress] = useState(false);
  const [mealSlots, setMealSlots] = useState<MealSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string>('lunch');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Loading kitchens for a newly picked place: the old list stays, dimmed, so nothing blinks or jumps.
  const [switching, setSwitching] = useState(false);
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

  async function loadData(choice = around) {
    const load = ++latestLoad.current;
    const stale = () => load !== latestLoad.current;
    setError(null);
    try {
      const [slotsData, saved] = await Promise.all([
        CustomerService.getMealSlots().catch(() => []),
        CustomerService.getAddresses().catch(() => []),
      ]);
      if (stale()) return;
      setMealSlots(slotsData);

      // Kitchens are matched by distance, so only addresses with a map pin can be picked.
      const pinned = saved.filter((a) => addressPoint(a));
      setAddresses(pinned);
      // Around the picked address, or by default around where the phone is right now. Without a GPS fix
      // (location off or denied) fall back to the default address and say so.
      let address = choice && choice !== CURRENT_LOCATION ? pinned.find((a) => a.id === choice) : undefined;
      let point = addressPoint(address) ?? (await devicePoint());
      if (stale()) return;
      setFellBack(false);
      if (!point) {
        address = pinned.find((a) => a.isDefault) ?? pinned[0];
        point = addressPoint(address);
        setFellBack(Boolean(point));
      }
      setDeliverTo(address);
      if (!point) {
        setError({
          title: 'Location not available',
          message: 'Turn on location access or save a delivery address to see kitchens near you.',
        });
        return;
      }
      const [search, name] = await Promise.all([
        CustomerService.getKitchens(point),
        address ? null : placeName(point),
      ]);
      if (stale()) return;
      setHereName(name);
      setKitchens(search.kitchens);
      setRadiusMeters(search.radiusMeters);
      setClosedHere(search.serviceArea && !search.serviceArea.serviceable ? search.serviceArea : null);
    } catch (err) {
      if (stale()) return;
      setError({
        title: 'Unable to connect',
        message: err instanceof Error ? err.message : 'Failed to load daily tiffins',
      });
    } finally {
      if (!stale()) {
        setLoading(false);
        setRefreshing(false);
        setSwitching(false);
      }
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function onRefresh() {
    setRefreshing(true);
    loadData();
  }

  function choosePlace(choice: string) {
    setAround(choice);
    setChosenArea(choice);
    setSwitching(true);
    loadData(choice);
  }

  const radiusLabel = formatDistance(radiusMeters ?? 1000);
  const dimStyle = useAnimatedStyle(() => ({ opacity: withTiming(switching ? 0.45 : 1, { duration: 200 }) }));

  function getItemCartQuantity(itemId: string) {
    const item = getCart().find((c) => c.item.id === itemId);
    return item ? item.quantity : 0;
  }

  return (
    <View style={styles.safe}>
      {/* Header Locality & Quick User Bar */}
      <Animated.View entering={enter(0)} style={styles.headerBar}>
        <Tap
          style={styles.locationContainer}
          onPress={() => setPickerOpen(true)}
          accessibilityRole="button"
          accessibilityHint="Choose where to look for kitchens">
          <View style={styles.locationPinRow}>
            <Ionicons name={deliverTo ? 'location-sharp' : 'navigate'} size={16} color={colors.accentBright} />
            <Text style={styles.locationTitle} numberOfLines={1}>
              {deliverTo ? deliverTo.pgName || deliverTo.line1 : 'Your current location'}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.onDarkMuted} />
          </View>
          <View style={styles.locationSubRow}>
            {switching && <ActivityIndicator size="small" color={colors.onDarkMuted} />}
            <Text style={styles.locationSub} numberOfLines={1}>
              {switching
                ? 'Finding kitchens near this place…'
                : `Kitchens within ${radiusLabel} of ${deliverTo ? deliverTo.line1 : (hereName ?? 'you')}`}
            </Text>
          </View>
        </Tap>

        <Tap style={styles.avatarButton} onPress={() => router.push('/(tabs)/profile')}>
          <Ionicons name="person-circle" size={34} color={colors.accentBright} />
        </Tap>
      </Animated.View>

      {fellBack && (
        <Tap style={styles.fallbackNote} onPress={() => choosePlace(CURRENT_LOCATION)}>
          <Ionicons name="navigate-outline" size={16} color={colors.accent} />
          <Text style={styles.fallbackText}>
            Couldn’t get your location, so these are kitchens near {deliverTo?.pgName || 'your saved address'}.{' '}
            <Text style={styles.fallbackLink}>Try again</Text>
          </Text>
        </Tap>
      )}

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
          <Tap style={styles.retryBtn} onPress={() => loadData()}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </Tap>
        </Animated.View>
      ) : (
        <Animated.ScrollView
          ref={listRef}
          style={[styles.scroll, dimStyle]}
          pointerEvents={switching ? 'none' : 'auto'}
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

          {/* Offers near you */}
          {kitchens.some((k) => k.offer || dishDeals(k).length > 0) && (
            <Animated.View entering={enter(2)} style={styles.offersBlock}>
              <View style={styles.offersHead}>
                <Ionicons name="pricetags" size={16} color={colors.accent} />
                <Text style={styles.offersHeading}>Offers near you</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.offersRow}>
                {kitchens
                  .filter((k) => k.offer || dishDeals(k).length > 0)
                  .map((k) => {
                    const deals = dishDeals(k);
                    const until = k.offer && offerUntil(k.offer);
                    return (
                      <Tap
                        key={k.id}
                        style={styles.offerTile}
                        accessibilityRole="button"
                        accessibilityLabel={`${k.businessName}: ${k.offer?.label ?? `${deals.length} dishes on offer`}`}
                        onPress={() => listRef.current?.scrollTo({ y: Math.max(0, (kitchenY.current[k.id] ?? 0) - 8), animated: true })}>
                        <View style={styles.offerTileGlow} />
                        <Text style={styles.offerTileBadge}>{k.offer ? k.offer.badge : 'DISH DEALS'}</Text>
                        <Text style={styles.offerTileName} numberOfLines={1}>{k.businessName}</Text>
                        <Text style={styles.offerTileText} numberOfLines={2}>
                          {k.offer
                            ? k.offer.label
                            : `${deals.length} ${deals.length === 1 ? 'dish' : 'dishes'} at a lower price`}
                        </Text>
                        {until || (k.offer && deals.length > 0) ? (
                          <Text style={styles.offerTileFoot} numberOfLines={1}>
                            {[until, k.offer && deals.length > 0 ? `+ ${deals.length} dish deals` : null].filter(Boolean).join(' · ')}
                          </Text>
                        ) : null}
                      </Tap>
                    );
                  })}
              </ScrollView>
            </Animated.View>
          )}

          {/* Kitchens & Menus List */}
          <Text style={styles.sectionHeading}>Today’s Available Tiffin Kitchens</Text>

          {closedHere ? (
            <Animated.View entering={enter(2)} style={[styles.emptyCard, styles.closedCard]}>
              <View style={styles.closedIcon}>
                <Ionicons
                  name={closedHere.status === 'paused' ? 'pause-circle-outline' : 'map-outline'}
                  size={30}
                  color={colors.brandDark}
                />
              </View>
              <Text style={styles.emptyTitle}>
                {closedHere.status === 'paused'
                  ? `Paused in ${closedHere.area?.name ?? 'your area'}`
                  : 'Not in your area yet'}
              </Text>
              <Text style={styles.emptySub}>{closedHere.message}</Text>
              {addresses.length > 0 ? (
                <Tap style={styles.closedBtn} onPress={() => setPickerOpen(true)} accessibilityRole="button">
                  <Text style={styles.closedBtnText}>Try another address</Text>
                </Tap>
              ) : null}
            </Animated.View>
          ) : kitchens.length === 0 ? (
            <Animated.View entering={enter(2)} style={styles.emptyCard}>
              <Ionicons name="restaurant-outline" size={38} color={colors.muted} />
              <Text style={styles.emptyTitle}>No kitchens near you yet</Text>
              <Text style={styles.emptySub}>
                We show home kitchens within {radiusLabel} of {deliverTo ? 'your address' : 'where you are'}.
              </Text>
            </Animated.View>
          ) : (
            kitchens.map((kitchen, i) => (
              <Animated.View
                key={kitchen.id}
                entering={enter(i + 2)}
                style={styles.kitchenCard}
                onLayout={(e) => {
                  kitchenY.current[kitchen.id] = e.nativeEvent.layout.y;
                }}>
                {/* Kitchen Header */}
                <View style={styles.kitchenHeader}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.titleRow}>
                      <Text style={styles.kitchenName}>{kitchen.businessName}</Text>
                    </View>
                    <Text style={styles.kitchenMeta}>
                      📍 {formatDistance(kitchen.distanceMeters)} away •{' '}
                      {[kitchen.offersDelivery && 'Delivery', kitchen.offersPickup && 'Pickup']
                        .filter(Boolean)
                        .join(' • ')}
                    </Text>
                  </View>
                </View>

                {kitchen.offer && (
                  <View style={styles.kitchenOffer}>
                    <View style={styles.kitchenOfferBadge}>
                      <Ionicons name="pricetag" size={12} color={colors.onDark} />
                      <Text style={styles.kitchenOfferBadgeText}>{kitchen.offer.badge}</Text>
                    </View>
                    <Text style={styles.kitchenOfferText} numberOfLines={2}>
                      {kitchen.offer.label}
                      {offerUntil(kitchen.offer) ? ` · ${offerUntil(kitchen.offer)}` : ''}
                    </Text>
                  </View>
                )}

                {/* Kitchen Dishes */}
                <View style={styles.dishesList}>
                  {kitchen.menus
                    .flatMap((menu) => menu.items)
                    .map((item, index, dishes) => {
                      const qty = getItemCartQuantity(item.id);
                      return (
                        <View
                          key={item.id}
                          style={[styles.dishCard, index === dishes.length - 1 && styles.dishCardLast]}>
                          <View style={styles.dishInfo}>
                            <View style={styles.dishHeaderRow}>
                              <View
                                style={[styles.vegIndicator, !item.isVeg && styles.nonVegIndicator]}
                                accessibilityLabel={item.isVeg ? 'Vegetarian' : 'Non-vegetarian'}>
                                <View style={[styles.vegDot, !item.isVeg && styles.nonVegDot]} />
                              </View>
                              <Text style={styles.dishName}>{item.name}</Text>
                            </View>

                            {dishPrice(item) < item.pricePaise ? (
                              <View style={styles.dishPriceRow}>
                                <Text style={styles.dishPrice}>{rupees(dishPrice(item))}</Text>
                                <Text style={styles.dishPriceOld}>{rupees(item.pricePaise)}</Text>
                                <Text style={styles.dishSave}>
                                  {Math.round((1 - dishPrice(item) / item.pricePaise) * 100)}% OFF
                                </Text>
                              </View>
                            ) : (
                              <Text style={styles.dishPrice}>{rupees(item.pricePaise)}</Text>
                            )}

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

                          {/* Photo (if the kitchen added one) above the Add / Quantity Stepper. The column has one
                              width on every dish, so the buttons line up down the list. */}
                          <View style={[styles.dishSide, !item.imageUrl && styles.dishSideNoPhoto]}>
                            {item.imageUrl ? (
                              <Image
                                source={item.imageUrl}
                                style={styles.dishPhoto}
                                contentFit="cover"
                                transition={200}
                                recyclingKey={item.id}
                                accessibilityLabel={`Photo of ${item.name}`}
                              />
                            ) : null}
                            {qty === 0 ? (
                              <Tap
                                style={styles.addButton}
                                accessibilityRole="button"
                                accessibilityLabel={`Add ${item.name} to cart`}
                                onPress={() => addToCart(item, kitchen)}>
                                <Text style={styles.addButtonText}>ADD +</Text>
                              </Tap>
                            ) : (
                              <Animated.View entering={FadeIn.duration(160)} style={styles.stepperBox}>
                                <Pressable
                                  style={styles.stepperBtn}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Remove one ${item.name}`}
                                  onPress={() => removeFromCart(item.id)}>
                                  <Text style={styles.stepperBtnText}>−</Text>
                                </Pressable>
                                <Animated.Text key={qty} entering={FadeIn.duration(140)} style={styles.stepperCount}>
                                  {qty}
                                </Animated.Text>
                                <Pressable
                                  style={styles.stepperBtn}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Add one more ${item.name}`}
                                  onPress={() => addToCart(item, kitchen)}>
                                  <Text style={styles.stepperBtnText}>+</Text>
                                </Pressable>
                              </Animated.View>
                            )}
                          </View>
                        </View>
                      );
                    })}
                </View>
              </Animated.View>
            ))
          )}

          <View style={{ height: cartCount > 0 ? 100 : 40 }} />
        </Animated.ScrollView>
      )}

      <LocationPicker
        visible={pickerOpen}
        addresses={addresses}
        selected={deliverTo?.id ?? CURRENT_LOCATION}
        radiusLabel={radiusLabel}
        onChoose={choosePlace}
        onAddAddress={() => setAddingAddress(true)}
        onClose={() => setPickerOpen(false)}
      />

      <AddAddressModal
        visible={addingAddress}
        onClose={() => setAddingAddress(false)}
        onSaved={(address) => {
          setAddingAddress(false);
          choosePlace(address.id);
        }}
      />

      {/* Floating Bottom Cart Bar */}
      {cartCount > 0 && (
        <Animated.View
          entering={SlideInDown.duration(260).easing(Easing.out(Easing.cubic))}
          exiting={SlideOutDown.duration(200)}
          style={styles.floatingCartWrap}>
          <Tap style={styles.floatingCart} onPress={() => router.push('/cart')}>
            <View>
              <Animated.Text key={cartCount} entering={FadeIn.duration(160)} style={styles.floatingCartItems}>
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

// Width of the photo and the Add button beside each dish.
const DISH_SIDE = 104;

const styles = StyleSheet.create({
  fallbackNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
  },
  fallbackText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.text },
  fallbackLink: { color: colors.accent, fontWeight: '800' },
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
    flexShrink: 1,
    fontSize: 18,
    fontWeight: '800',
    color: colors.onDark,
  },
  // Fixed height so the spinner showing up doesn't change the header's size.
  locationSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 20,
    marginTop: 2,
  },
  locationSub: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.onDarkMuted,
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
    paddingTop: 4,
  },
  dishCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.bg,
  },
  dishCardLast: {
    borderBottomWidth: 0,
    paddingBottom: 4,
  },
  dishInfo: {
    flex: 1,
  },
  dishHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  vegIndicator: {
    width: 14,
    height: 14,
    marginTop: 2,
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
  nonVegIndicator: {
    borderColor: colors.danger,
  },
  nonVegDot: {
    backgroundColor: colors.danger,
  },
  dishName: {
    flex: 1,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    color: colors.text,
  },
  dishPriceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  dishPriceOld: { fontSize: 12.5, color: colors.muted, textDecorationLine: 'line-through', marginTop: 4 },
  dishSave: {
    fontSize: 10.5,
    fontWeight: '900',
    color: colors.accent,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
    marginTop: 4,
    letterSpacing: 0.3,
  },
  kitchenOffer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: 'rgba(232, 133, 12, 0.25)',
  },
  kitchenOfferBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: colors.accent,
  },
  kitchenOfferBadgeText: { fontSize: 11.5, fontWeight: '900', color: colors.onDark, letterSpacing: 0.3 },
  kitchenOfferText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: colors.text, lineHeight: 17 },
  offersBlock: { marginBottom: 18 },
  offersHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  offersHeading: { fontSize: 17, fontWeight: '800', color: colors.text },
  offersRow: { gap: 10, paddingRight: 4 },
  offerTile: {
    width: 220,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.brandDark,
    overflow: 'hidden',
    gap: 4,
  },
  offerTileGlow: {
    position: 'absolute',
    top: -40,
    right: -30,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: colors.accentBright,
    opacity: 0.22,
  },
  offerTileBadge: { fontSize: 20, fontWeight: '900', color: colors.accentBright, letterSpacing: 0.3 },
  offerTileName: { fontSize: 14, fontWeight: '800', color: colors.onDark },
  offerTileText: { fontSize: 12, color: colors.onDarkMuted, lineHeight: 16 },
  offerTileFoot: { fontSize: 11, fontWeight: '700', color: colors.accentBright, marginTop: 2 },
  dishPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
    marginTop: 4,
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
  // Same width with or without a photo, so the Add buttons line up down the list.
  dishSide: {
    width: DISH_SIDE,
    gap: 10,
  },
  dishSideNoPhoto: {
    alignSelf: 'center',
  },
  dishPhoto: {
    width: DISH_SIDE,
    height: DISH_SIDE,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  // Add and the stepper share one size, so the list doesn't shift when a dish goes in the cart.
  addButton: {
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonText: {
    color: colors.onDark,
    fontSize: 13,
    fontWeight: '800',
  },
  stepperBox: {
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.brand,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperBtn: {
    width: 34,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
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
  closedCard: {
    borderWidth: 1,
    borderColor: colors.line,
  },
  closedIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closedBtn: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.brandDark,
  },
  closedBtnText: {
    color: colors.onDark,
    fontWeight: '700',
    fontSize: 13,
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
