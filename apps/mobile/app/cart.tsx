import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { colors, enter, FormScrollView, layout, radius, shadow, Tap, useSheet } from '@mealmate/ui';
import {
  addressPoint,
  addToCart,
  clearCart,
  CustomerAddress,
  CustomerService,
  Fulfillment,
  KitchenSearch,
  MealSlot,
  getCart,
  getCartTotalPaise,
  removeFromCart,
  subscribeCart,
} from '@/lib/api';

export default function CartScreen() {
  const alert = useSheet();
  const router = useRouter();
  const [cartItems, setCartItems] = useState(getCart());
  const [subtotalPaise, setSubtotalPaise] = useState(getCartTotalPaise());
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [mealSlot, setMealSlot] = useState<string>('lunch');
  const [mealSlots, setMealSlots] = useState<MealSlot[]>([]);
  const [fulfillment, setFulfillment] = useState<Fulfillment>('delivery');
  const [search, setSearch] = useState<KitchenSearch>();
  const [notes, setNotes] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [loadingAddr, setLoadingAddr] = useState(true);

  useEffect(() => {
    const unsub = subscribeCart(() => {
      setCartItems(getCart());
      setSubtotalPaise(getCartTotalPaise());
    });
    return unsub;
  }, []);

  useEffect(() => {
    CustomerService.getAddresses()
      .then((list) => {
        setAddresses(list);
        if (list.length > 0) {
          const defaultAddr = list.find((a) => a.isDefault) || list[0];
          setSelectedAddressId(defaultAddr.id);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingAddr(false));
    CustomerService.getMealSlots().then(setMealSlots).catch(() => {});
  }, []);

  // Fees and the kitchen's delivery/pickup options for the selected address.
  useEffect(() => {
    const point = addressPoint(addresses.find((a) => a.id === selectedAddressId));
    setSearch(undefined);
    if (point) CustomerService.getKitchens(point).then(setSearch).catch(() => {});
  }, [addresses, selectedAddressId]);

  const kitchen = search?.kitchens.find((k) => k.id === cartItems[0]?.kitchenId);
  const offered = { delivery: kitchen?.offersDelivery, pickup: kitchen?.offersPickup };
  // If the kitchen doesn't offer the chosen option, fall back to the other one.
  const mode: Fulfillment =
    !kitchen || offered[fulfillment] ? fulfillment : fulfillment === 'delivery' ? 'pickup' : 'delivery';
  const deliveryFeePaise = mode === 'delivery' ? search?.deliveryFeePaise ?? 0 : 0;
  const platformFeePaise = search?.platformFeePaise ?? 0;
  const grandTotalPaise = subtotalPaise + deliveryFeePaise + platformFeePaise;

  async function handlePlaceOrder() {
    if (cartItems.length === 0) {
      alert('Empty Cart', 'Please add dishes to your cart first.');
      return;
    }
    if (!selectedAddressId) {
      alert('Delivery Address Required', 'Please select or add a PG address.');
      return;
    }

    setPlacingOrder(true);
    try {
      const partnerId = cartItems[0].kitchenId;
      const order = await CustomerService.placeOrder({
        partnerId,
        addressId: selectedAddressId,
        mealSlotId: mealSlots.find((s) => s.code === mealSlot)?.id ?? '',
        fulfillment: mode,
        notes: notes.trim() || undefined,
        items: cartItems.map((c) => ({
          menuItemId: c.item.id,
          quantity: c.quantity,
        })),
      });

      clearCart();
      alert(
        'Order Placed! 🍛',
        order.fulfillment === 'pickup'
          ? `Order #${order.id.slice(-6).toUpperCase()} is confirmed. Pick it up from ${order.partner?.businessName}, ${order.partner?.address}.`
          : `Order #${order.id.slice(-6).toUpperCase()} is confirmed. The kitchen will deliver it to your address.`,
        [
          {
            text: 'Track Order',
            onPress: () => {
              router.replace('/(tabs)/orders');
            },
          },
        ],
      );
    } catch (err) {
      alert('Order Failed', err instanceof Error ? err.message : 'Please try again');
    } finally {
      setPlacingOrder(false);
    }
  }

  if (cartItems.length === 0) {
    return (
      <View style={styles.safe}>
        <Animated.View entering={FadeIn} style={styles.centerBox}>
          <Ionicons name="cart-outline" size={56} color={colors.muted} />
          <Text style={styles.emptyTitle}>Your Cart is Empty</Text>
          <Text style={styles.emptySub}>Add hot homestyle thalis from today's menu!</Text>
          <Tap style={styles.browseBtn} onPress={() => router.back()}>
            <Text style={styles.browseBtnText}>Browse Daily Tiffins</Text>
          </Tap>
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={styles.safe}>
      <FormScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} automaticallyAdjustKeyboardInsets>
        {/* Kitchen Header */}
        <Animated.View entering={enter(0)} style={styles.kitchenHeader}>
          <Ionicons name="restaurant" size={18} color={colors.brand} />
          <Text style={styles.kitchenName}>{cartItems[0].kitchenName}</Text>
        </Animated.View>

        {/* Cart Items List */}
        <Animated.View entering={enter(1)} layout={layout} style={styles.card}>
          <Text style={styles.cardHeading}>Items in Cart</Text>
          {cartItems.map((cartItem) => (
            <Animated.View key={cartItem.item.id} exiting={FadeOut} layout={layout} style={styles.itemRow}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.itemName}>{cartItem.item.name}</Text>
                <Text style={styles.itemPrice}>
                  ₹{(cartItem.item.pricePaise * cartItem.quantity) / 100}
                </Text>
              </View>

              <View style={styles.stepper}>
                <Pressable
                  style={styles.stepBtn}
                  onPress={() => removeFromCart(cartItem.item.id)}>
                  <Text style={styles.stepBtnText}>−</Text>
                </Pressable>
                <Text style={styles.stepCount}>{cartItem.quantity}</Text>
                <Pressable
                  style={styles.stepBtn}
                  onPress={() =>
                    addToCart(cartItem.item, {
                      id: cartItem.kitchenId,
                      businessName: cartItem.kitchenName,
                    } as any)
                  }>
                  <Text style={styles.stepBtnText}>+</Text>
                </Pressable>
              </View>
            </Animated.View>
          ))}
        </Animated.View>

        {/* Delivery or Pickup */}
        <Animated.View entering={enter(2)} style={styles.card}>
          <Text style={styles.cardHeading}>Delivery or Pickup</Text>
          <View style={styles.slotToggleRow}>
            {(['delivery', 'pickup'] as const).map((option) => (
              <Tap
                key={option}
                disabled={!offered[option]}
                style={[
                  styles.slotButton,
                  mode === option && styles.slotButtonActive,
                  !offered[option] && { opacity: 0.4 },
                ]}
                onPress={() => setFulfillment(option)}>
                <Text style={[styles.slotButtonText, mode === option && styles.slotButtonTextActive]}>
                  {option === 'delivery'
                    ? `🛵 Kitchen delivers${search ? ` +₹${search.deliveryFeePaise / 100}` : ''}`
                    : '🚶 I’ll pick up · Free'}
                </Text>
              </Tap>
            ))}
          </View>
          {kitchen ? (
            <Text style={styles.addrSub}>Kitchen is {kitchen.distanceMeters} m from this address.</Text>
          ) : search ? (
            <Text style={styles.noAddrText}>
              This kitchen isn’t taking orders for this address right now — it may be closed or more than{' '}
              {search.radiusMeters} m away.
            </Text>
          ) : null}
        </Animated.View>

        {/* Meal Slot Selection */}
        <Animated.View entering={enter(3)} style={styles.card}>
          <Text style={styles.cardHeading}>Delivery Slot</Text>
          <View style={styles.slotToggleRow}>
            <Tap
              style={[
                styles.slotButton,
                mealSlot === 'lunch' && styles.slotButtonActive,
              ]}
              onPress={() => setMealSlot('lunch')}>
              <Text
                style={[
                  styles.slotButtonText,
                  mealSlot === 'lunch' && styles.slotButtonTextActive,
                ]}>
                ☀️ Lunch (12:30 - 2 PM)
              </Text>
            </Tap>

            <Tap
              style={[
                styles.slotButton,
                mealSlot === 'dinner' && styles.slotButtonActive,
              ]}
              onPress={() => setMealSlot('dinner')}>
              <Text
                style={[
                  styles.slotButtonText,
                  mealSlot === 'dinner' && styles.slotButtonTextActive,
                ]}>
                🌙 Dinner (7:30 - 9 PM)
              </Text>
            </Tap>
          </View>
        </Animated.View>

        {/* Delivery Address */}
        <Animated.View entering={enter(4)} style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.cardHeading}>Delivery PG / Hostel</Text>
            <Pressable onPress={() => router.push('/(tabs)/profile')}>
              <Text style={styles.changeText}>Manage</Text>
            </Pressable>
          </View>

          {loadingAddr ? (
            <ActivityIndicator size="small" color={colors.brand} />
          ) : addresses.length === 0 ? (
            <Text style={styles.noAddrText}>
              No address found. Please add in Profile tab.
            </Text>
          ) : (
            addresses.map((addr) => {
              const isSelected = selectedAddressId === addr.id;
              return (
                <Pressable
                  key={addr.id}
                  style={[styles.addrSelectRow, isSelected && styles.addrSelectActive]}
                  onPress={() => setSelectedAddressId(addr.id)}>
                  <Ionicons
                    name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={isSelected ? colors.brand : colors.muted}
                  />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.addrTitle}>
                      {addr.pgName || 'PG'}
                      {addr.roomFlat ? ` • Room ${addr.roomFlat}` : ''}
                    </Text>
                    <Text style={styles.addrSub} numberOfLines={1}>
                      {addressPoint(addr) ? addr.line1 : 'No map pin — add this address again from Profile'}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </Animated.View>

        {/* Notes for Kitchen & Delivery */}
        <Animated.View entering={enter(5)} style={styles.card}>
          <Text style={styles.cardHeading}>Delivery Note</Text>
          <TextInput
            style={styles.notesInput}
            placeholder="e.g. Call upon reaching PG gate, extra spicy dal"
            value={notes}
            onChangeText={setNotes}
          />
        </Animated.View>

        {/* Bill Breakdown */}
        <Animated.View entering={enter(6)} style={styles.card}>
          <Text style={styles.cardHeading}>Bill Breakdown</Text>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Item Subtotal</Text>
            <Text style={styles.billValue}>₹{subtotalPaise / 100}</Text>
          </View>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>{mode === 'delivery' ? 'Kitchen delivery fee' : 'Self pickup'}</Text>
            <Text style={styles.billValue}>₹{deliveryFeePaise / 100}</Text>
          </View>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Platform & Food Packaging</Text>
            <Text style={styles.billValue}>₹{platformFeePaise / 100}</Text>
          </View>
          <View style={[styles.billRow, styles.grandTotalRow]}>
            <Text style={styles.grandTotalLabel}>To Pay</Text>
            <Text style={styles.grandTotalValue}>₹{grandTotalPaise / 100}</Text>
          </View>
        </Animated.View>

        {/* Checkout Button */}
        <Tap
          style={[styles.placeOrderBtn, placingOrder && { opacity: 0.7 }]}
          onPress={handlePlaceOrder}
          disabled={placingOrder}>
          {placingOrder ? (
            <ActivityIndicator color={colors.onDark} size="small" />
          ) : (
            <View style={styles.orderBtnContent}>
              <Text style={styles.orderBtnText}>Confirm Tiffin Order</Text>
              <Text style={styles.orderBtnPrice}>₹{grandTotalPaise / 100} ➔</Text>
            </View>
          )}
        </Tap>

        <View style={{ height: 40 }} />
      </FormScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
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
  kitchenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.brandSoft,
    padding: 12,
    borderRadius: 10,
    marginBottom: 14,
  },
  kitchenName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.brandDark,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 14,
    ...shadow,
  },
  cardTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 10,
  },
  changeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.brand,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.bg,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  itemPrice: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.muted,
    marginTop: 2,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.brand,
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  stepBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  stepBtnText: {
    color: colors.onDark,
    fontSize: 16,
    fontWeight: '800',
  },
  stepCount: {
    color: colors.onDark,
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
  slotToggleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  slotButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  slotButtonActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  slotButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  slotButtonTextActive: {
    color: colors.brandDark,
    fontWeight: '800',
  },
  addrSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 8,
  },
  addrSelectActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  addrTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  addrSub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  noAddrText: {
    fontSize: 12,
    color: colors.muted,
  },
  notesInput: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    color: colors.text,
    backgroundColor: colors.bg,
  },
  billRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  billLabel: {
    fontSize: 13,
    color: colors.muted,
  },
  billValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  grandTotalRow: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    marginTop: 8,
    paddingTop: 10,
  },
  grandTotalLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  grandTotalValue: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.brandDark,
  },
  placeOrderBtn: {
    backgroundColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
    marginTop: 10,
    shadowColor: colors.brand,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  orderBtnContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderBtnText: {
    color: colors.onDark,
    fontSize: 15,
    fontWeight: '800',
  },
  orderBtnPrice: {
    color: colors.onDark,
    fontSize: 15,
    fontWeight: '800',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginTop: 14,
  },
  emptySub: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 6,
    textAlign: 'center',
  },
  browseBtn: {
    backgroundColor: colors.brand,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 18,
  },
  browseBtnText: {
    color: colors.onDark,
    fontWeight: '700',
    fontSize: 14,
  },
});
