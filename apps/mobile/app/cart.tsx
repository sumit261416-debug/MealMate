import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { colors, enter, FormScrollView, layout, radius, shadow, Tap, useShake, useSheet } from '@mealmate/ui';
import {
  addressPoint,
  addToCart,
  ApiError,
  clearCart,
  CustomerAddress,
  CustomerService,
  dishPrice,
  Fulfillment,
  kitchenDiscount,
  KitchenSearch,
  MealSlot,
  getCart,
  getCartTotalPaise,
  Order,
  payForOrder,
  removeFromCart,
  subscribeCart,
} from '@/lib/api';
import { AddAddressModal } from '@/components/AddAddressModal';
import { PlacedOrderSummary } from '@/components/PlacedOrderSummary';
import { getChosenArea } from '@/lib/area';
import { usePinAreas } from '@/lib/pin-areas';
import { orderNumber, rupees } from '@/lib/orders';

/** A step that still stops the order, in the order the sections appear on screen. */
type Missing = 'slot' | 'address' | 'pin' | 'kitchen';

function missingText(missing: Missing, slotsLoaded: boolean) {
  switch (missing) {
    case 'slot':
      return slotsLoaded ? 'This slot is not available. Choose another one.' : "Delivery slots didn't load. Close your order and open it again.";
    case 'address':
      return 'Add your PG / hostel address to place the order.';
    case 'pin':
      return 'This address has no map pin. Add it again using your current address.';
    case 'kitchen':
      return "This kitchen isn't taking orders for this address. Pick another address or tap Manage to add one.";
  }
}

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
  const [found, setFound] = useState<{ addressId: string; result: KitchenSearch }>();
  const [notes, setNotes] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [loadingAddr, setLoadingAddr] = useState(true);
  const [addingAddress, setAddingAddress] = useState(false);
  // The step Confirm found missing; it stays highlighted until it is done.
  const [flagged, setFlagged] = useState<Missing | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const sectionY = useRef({ slot: 0, address: 0 });
  const [slotShake, shakeSlot] = useShake();
  const [addressShake, shakeAddress] = useShake();
  // The order waiting for payment, reused when paying again for the same cart.
  const unpaid = useRef<{ key: string; order: Order } | null>(null);
  const [paymentNote, setPaymentNote] = useState<string | null>(null);
  // Whether the cart's kitchen delivers to each saved address (within the service radius of its pin).
  // An address it doesn't reach can't be picked, so an order can't go to a place the kitchen doesn't serve.
  const [reach, setReach] = useState<Record<string, boolean>>({});
  const pickedByHand = useRef(false);
  const pinAreas = usePinAreas(addresses);
  const cartKitchenId = cartItems[0]?.kitchenId;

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
          // The address picked on the home screen, so the cart checks the same kitchens the customer browsed.
          const defaultAddr = list.find((a) => a.id === getChosenArea()) || list.find((a) => a.isDefault) || list[0];
          setSelectedAddressId(defaultAddr.id);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingAddr(false));
    CustomerService.getMealSlots().then(setMealSlots).catch(() => {});
  }, []);

  // Fees and the kitchen's delivery/pickup options for the selected address.
  useEffect(() => {
    const address = addresses.find((a) => a.id === selectedAddressId);
    const point = addressPoint(address);
    if (!address || !point) {
      setFound(undefined);
      return;
    }
    let current = true;
    CustomerService.getKitchens(point)
      .then((result) => current && setFound({ addressId: address.id, result }))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [addresses, selectedAddressId]);

  useEffect(() => {
    if (!cartKitchenId) return;
    let current = true;
    for (const address of addresses) {
      const point = addressPoint(address);
      if (!point) continue;
      CustomerService.getKitchens(point)
        .then((result) => {
          if (current) setReach((before) => ({ ...before, [address.id]: result.kitchens.some((k) => k.id === cartKitchenId) }));
        })
        .catch(() => {});
    }
    return () => {
      current = false;
    };
  }, [addresses, cartKitchenId]);

  // The preselected address turned out to be too far: move to one the kitchen delivers to, unless picked by hand.
  useEffect(() => {
    if (pickedByHand.current || !selectedAddressId || reach[selectedAddressId] !== false) return;
    const reachable = addresses.find((a) => reach[a.id]);
    if (reachable) setSelectedAddressId(reachable.id);
  }, [reach, addresses, selectedAddressId]);

  function confirmDelete(address: CustomerAddress) {
    alert('Remove this address?', `${address.pgName || 'This address'} will be removed from your saved places.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await CustomerService.deleteAddress(address.id);
            setAddresses((list) => list.filter((a) => a.id !== address.id));
            if (selectedAddressId === address.id) setSelectedAddressId(null);
          } catch (err) {
            alert('Could not remove it', err instanceof Error ? err.message : 'Please try again.');
          }
        },
      },
    ]);
  }

  // While another address loads, the screen keeps showing the last result so fees and options don't blink;
  // checks before ordering only trust the result for the selected address.
  const shown = found?.result;
  const search = found?.addressId === selectedAddressId ? shown : undefined;
  const kitchen = search?.kitchens.find((k) => k.id === cartItems[0]?.kitchenId);
  const shownKitchen = shown?.kitchens.find((k) => k.id === cartItems[0]?.kitchenId);
  const offered = { delivery: shownKitchen?.offersDelivery ?? true, pickup: shownKitchen?.offersPickup ?? true };
  // If the kitchen doesn't offer the chosen option, fall back to the other one.
  const mode: Fulfillment =
    offered[fulfillment] ? fulfillment : fulfillment === 'delivery' ? 'pickup' : 'delivery';
  const deliveryFeePaise = mode === 'delivery' ? shown?.deliveryFeePaise ?? 0 : 0;
  const platformFeePaise = shown?.platformFeePaise ?? 0;
  // The kitchen's offer, priced as the API will price the order.
  const offer = shownKitchen?.offer ?? null;
  const discountPaise = kitchenDiscount(offer, subtotalPaise);
  const offerShortBy = offer && discountPaise === 0 ? offer.minOrderPaise - subtotalPaise : 0;
  const dishSavingsPaise = cartItems.reduce((sum, c) => sum + (c.item.pricePaise - dishPrice(c.item)) * c.quantity, 0);
  const savedPaise = discountPaise + dishSavingsPaise;
  const grandTotalPaise = subtotalPaise - discountPaise + deliveryFeePaise + platformFeePaise;

  const selectedAddress = addresses.find((a) => a.id === selectedAddressId);
  const mealSlotId = mealSlots.find((s) => s.code === mealSlot)?.id;
  const missing: Missing | null = !mealSlotId
    ? 'slot'
    : !selectedAddress
      ? 'address'
      : !addressPoint(selectedAddress)
        ? 'pin'
        : reach[selectedAddress.id] === false || (search && !kitchen)
          ? 'kitchen'
          : null;
  const highlighted = flagged && flagged === missing ? missing : null;
  const addressHighlighted = highlighted && highlighted !== 'slot' ? highlighted : null;

  function showMissing(step: Missing) {
    setFlagged(step);
    const section = step === 'slot' ? 'slot' : 'address';
    scrollRef.current?.scrollTo({ y: Math.max(0, sectionY.current[section] - 12), animated: true });
    (section === 'slot' ? shakeSlot : shakeAddress)();
    // An address is added in its own form, so open it straight away.
    if (step === 'address' || step === 'pin') setAddingAddress(true);
  }

  async function handlePlaceOrder() {
    if (cartItems.length === 0) {
      alert('Empty Cart', 'Please add dishes to your cart first.');
      return;
    }
    if (missing || !mealSlotId || !selectedAddressId) {
      showMissing(missing ?? 'address');
      return;
    }

    setPlacingOrder(true);
    setPaymentNote(null);
    try {
      const payload = {
        partnerId: cartItems[0].kitchenId,
        addressId: selectedAddressId,
        mealSlotId,
        fulfillment: mode,
        notes: notes.trim() || undefined,
        items: cartItems.map((c) => ({
          menuItemId: c.item.id,
          quantity: c.quantity,
        })),
      };
      const key = JSON.stringify(payload);
      if (unpaid.current && unpaid.current.key !== key) {
        // The cart changed after a payment didn't go through: drop that order and place a new one.
        CustomerService.cancelOrder(unpaid.current.order.id).catch(() => {});
        unpaid.current = null;
      }
      if (!unpaid.current) {
        unpaid.current = { key, order: await CustomerService.placeOrder(payload) };
      }
      const { order } = unpaid.current;
      const outcome = await payForOrder(order.id);

      if (outcome === 'paid') {
        unpaid.current = null;
        clearCart();
        alert(
          'Order placed!',
          order.fulfillment === 'pickup'
            ? 'Payment received. The kitchen is on it — pick it up in your slot.'
            : 'Payment received. The kitchen is on it and will deliver in your slot.',
          [
            { text: 'Track order', onPress: () => router.replace({ pathname: '/order/[id]', params: { id: order.id } }) },
            { text: 'Done', style: 'cancel', onPress: () => router.back() },
          ],
          { icon: 'checkmark', content: <PlacedOrderSummary order={order} paid /> },
        );
      } else if (outcome === 'processing') {
        unpaid.current = null;
        clearCart();
        alert(
          'Payment processing',
          `We're waiting for your bank to confirm the payment. Order ${orderNumber(order.id)} goes to the kitchen as soon as it does.`,
          [
            { text: 'View order', onPress: () => router.replace({ pathname: '/order/[id]', params: { id: order.id } }) },
            { text: 'Done', style: 'cancel', onPress: () => router.back() },
          ],
          { icon: 'time-outline', tone: 'warning', content: <PlacedOrderSummary order={order} paid={false} /> },
        );
      } else if (outcome === 'failed') {
        setPaymentNote('Payment failed. Your order is not placed yet.');
        alert('Payment failed', 'The payment didn’t go through. If money was deducted, your bank refunds it automatically.', [
          { text: 'Try Again', onPress: () => void handlePlaceOrder() },
          { text: 'Not Now', style: 'cancel' },
        ]);
      } else if (outcome === 'closed') {
        unpaid.current = null;
        alert('Order not placed', 'This order can’t be paid any more. Tap Confirm to place it again. If money was deducted, it will be refunded.');
      } else {
        setPaymentNote('Payment not completed. Your order is not placed yet.');
      }
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'ORDER_EXPIRED' || err.code === 'ORDER_NOT_PAYABLE')) {
        unpaid.current = null;
      }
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
      <FormScrollView ref={scrollRef} style={styles.scroll} contentContainerStyle={styles.scrollContent} automaticallyAdjustKeyboardInsets>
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
              {cartItem.item.imageUrl ? (
                <Image source={cartItem.item.imageUrl} style={styles.itemPhoto} contentFit="cover" recyclingKey={cartItem.item.id} />
              ) : null}
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.itemName}>{cartItem.item.name}</Text>
                <View style={styles.itemPriceRow}>
                  <Text style={styles.itemPrice}>{rupees(dishPrice(cartItem.item) * cartItem.quantity)}</Text>
                  {dishPrice(cartItem.item) < cartItem.item.pricePaise && (
                    <Text style={styles.itemPriceOld}>{rupees(cartItem.item.pricePaise * cartItem.quantity)}</Text>
                  )}
                </View>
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
                    ? `🛵 Kitchen delivers${shown ? ` +₹${shown.deliveryFeePaise / 100}` : ''}`
                    : '🚶 I’ll pick up · Free'}
                </Text>
              </Tap>
            ))}
          </View>
          {shownKitchen ? (
            <Text style={styles.addrSub}>Kitchen is {shownKitchen.distanceMeters} m from this address.</Text>
          ) : shown ? (
            <Text style={styles.noAddrText}>
              This kitchen isn’t taking orders for this address right now — it may be closed or more than{' '}
              {shown.radiusMeters} m away.
            </Text>
          ) : null}
        </Animated.View>

        {/* Meal Slot Selection */}
        <Animated.View entering={enter(3)} onLayout={(e) => (sectionY.current.slot = e.nativeEvent.layout.y)}>
          <Animated.View style={[styles.card, slotShake, highlighted === 'slot' && styles.cardMissing]}>
            <Text style={styles.cardHeading}>Delivery Slot</Text>
            {highlighted === 'slot' && <MissingNote text={missingText('slot', mealSlots.length > 0)} />}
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
        </Animated.View>

        {/* Delivery Address */}
        <Animated.View entering={enter(4)} onLayout={(e) => (sectionY.current.address = e.nativeEvent.layout.y)}>
          <Animated.View style={[styles.card, addressShake, addressHighlighted && styles.cardMissing]}>
            <View style={styles.cardTitleRow}>
              <Text style={styles.cardHeading}>Delivery PG / Hostel</Text>
              <Pressable onPress={() => setAddingAddress(true)} hitSlop={8}>
                <Text style={styles.changeText}>Manage</Text>
              </Pressable>
            </View>
            {addressHighlighted && <MissingNote text={missingText(addressHighlighted, true)} />}

            {loadingAddr ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : addresses.length === 0 ? (
              <Text style={styles.noAddrText}>
                No address yet. Tap Manage to add your PG.
              </Text>
            ) : (
              addresses.map((addr) => {
                const isSelected = selectedAddressId === addr.id;
                const tooFar = reach[addr.id] === false;
                const area = pinAreas[addr.id];
                return (
                  <Pressable
                    key={addr.id}
                    accessibilityState={{ selected: isSelected, disabled: tooFar }}
                    style={[styles.addrSelectRow, isSelected && styles.addrSelectActive, tooFar && styles.addrTooFar]}
                    onPress={() => {
                      if (tooFar) return;
                      pickedByHand.current = true;
                      setSelectedAddressId(addr.id);
                    }}>
                    <Ionicons
                      name={tooFar ? 'ban-outline' : isSelected ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={tooFar ? colors.muted : isSelected ? colors.brand : colors.muted}
                    />
                    <View style={{ flex: 1, marginLeft: 8 }}>
                      <Text style={styles.addrTitle}>
                        {addr.pgName || 'PG'}
                        {addr.roomFlat ? ` • Room ${addr.roomFlat}` : ''}
                      </Text>
                      <Text style={styles.addrSub} numberOfLines={1}>
                        {addressPoint(addr) ? addr.line1 : 'No map pin — tap Manage to add it again'}
                      </Text>
                      {area && <Text style={styles.addrPin} numberOfLines={1}>Map pin: {area}</Text>}
                      {tooFar && <Text style={styles.addrTooFarText}>Outside this kitchen’s 1 km delivery area</Text>}
                    </View>
                    <Pressable
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${addr.pgName || 'address'}`}
                      onPress={() => confirmDelete(addr)}
                      style={styles.addrDelete}>
                      <Ionicons name="trash-outline" size={17} color={colors.muted} />
                    </Pressable>
                  </Pressable>
                );
              })
            )}
          </Animated.View>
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

        {/* The kitchen's offer: applied, or how much more unlocks it */}
        {offer && (
          <Animated.View entering={enter(6)} layout={layout} style={[styles.offerCard, discountPaise > 0 && styles.offerCardOn]}>
            <View style={[styles.offerIcon, discountPaise > 0 && styles.offerIconOn]}>
              <Ionicons name={discountPaise > 0 ? 'checkmark' : 'pricetag'} size={18} color={discountPaise > 0 ? colors.onDark : colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.offerTitle}>
                {discountPaise > 0 ? `${rupees(discountPaise)} off applied` : `Add ${rupees(offerShortBy)} more to get ${offer.percent}% off`}
              </Text>
              <Text style={styles.offerSub}>{offer.label}</Text>
            </View>
          </Animated.View>
        )}

        {/* Bill Breakdown */}
        <Animated.View entering={enter(6)} style={styles.card}>
          <Text style={styles.cardHeading}>Bill Breakdown</Text>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Item Subtotal</Text>
            <Text style={styles.billValue}>{rupees(subtotalPaise)}</Text>
          </View>
          {discountPaise > 0 && (
            <View style={styles.billRow}>
              <Text style={[styles.billLabel, styles.billSaving]}>Kitchen offer ({offer!.percent}% off)</Text>
              <Text style={[styles.billValue, styles.billSaving]}>−{rupees(discountPaise)}</Text>
            </View>
          )}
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
            <Text style={styles.grandTotalValue}>{rupees(grandTotalPaise)}</Text>
          </View>
          {savedPaise > 0 && (
            <View style={styles.savedBanner}>
              <Ionicons name="sparkles" size={14} color={colors.brand} />
              <Text style={styles.savedText}>You save {rupees(savedPaise)} on this order</Text>
            </View>
          )}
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
              <Text style={styles.orderBtnText}>{paymentNote ? 'Pay Now' : 'Confirm & Pay'}</Text>
              <Text style={styles.orderBtnPrice}>{rupees(grandTotalPaise)} ➔</Text>
            </View>
          )}
        </Tap>
        {paymentNote && (
          <Animated.View entering={FadeIn} style={styles.payNote}>
            <Ionicons name="alert-circle" size={16} color={colors.accent} />
            <Text style={styles.payNoteText}>{paymentNote}</Text>
          </Animated.View>
        )}
        <View style={styles.secureRow}>
          <Ionicons name="lock-closed" size={12} color={colors.muted} />
          <Text style={styles.secureText}>Secure payment · UPI, cards & netbanking</Text>
        </View>

        <View style={{ height: 40 }} />
      </FormScrollView>

      <AddAddressModal
        visible={addingAddress}
        onClose={() => setAddingAddress(false)}
        onSaved={(address) => {
          setAddingAddress(false);
          // A new address becomes the default, so pick it for this order too.
          setAddresses((list) => [address, ...list.filter((a) => a.id !== address.id).map((a) => ({ ...a, isDefault: false }))]);
          setSelectedAddressId(address.id);
        }}
      />
    </View>
  );
}

function MissingNote({ text }: { text: string }) {
  return (
    <Animated.View entering={FadeIn} style={styles.missingNote}>
      <Ionicons name="alert-circle" size={16} color={colors.danger} />
      <Text style={styles.missingText}>{text}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cardMissing: {
    borderWidth: 1.5,
    borderColor: colors.danger,
  },
  missingNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerSoft,
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  missingText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.danger,
  },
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
  itemPhoto: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    marginRight: 12,
    backgroundColor: colors.bg,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  itemPriceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  itemPriceOld: { fontSize: 12.5, color: colors.muted, textDecorationLine: 'line-through' },
  offerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  offerCardOn: { borderStyle: 'solid', borderColor: colors.brand, backgroundColor: colors.brandSoft },
  offerIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  offerIconOn: { backgroundColor: colors.brand },
  offerTitle: { fontSize: 14.5, fontWeight: '800', color: colors.text },
  offerSub: { fontSize: 12.5, color: colors.muted, marginTop: 1 },
  billSaving: { color: colors.brand, fontWeight: '700' },
  savedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.brandSoft,
  },
  savedText: { fontSize: 13, fontWeight: '800', color: colors.brand },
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
  addrTooFar: { opacity: 0.55 },
  addrPin: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  addrTooFarText: { fontSize: 12, fontWeight: '700', color: colors.danger, marginTop: 3 },
  addrDelete: { paddingLeft: 10, paddingVertical: 4, alignSelf: 'center' },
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
  payNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accentSoft,
    borderRadius: 8,
    padding: 10,
    marginTop: 10,
  },
  payNoteText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  secureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 10,
  },
  secureText: {
    fontSize: 11,
    color: colors.muted,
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
