import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActionList,
  BottomSheet,
  Button,
  Card,
  colors,
  enter,
  type IconName,
  layout,
  Loading,
  PulseDot,
  radius,
  Tap,
  useSheet,
  usePushReceived,
} from '@mealmate/ui';
import { CustomerService, OrderDetails, PaymentStatus, payForOrder } from '@/lib/api';
import {
  dayLabel,
  formatDateTime,
  formatPhone,
  formatTime,
  isLive,
  liveStatusText,
  orderNumber,
  orderSteps,
  rupees,
  SLOT_TIMES,
  UNPAID_STATUSES,
  whatsappNumber,
} from '@/lib/orders';

const CANCEL_REASONS = [
  'Ordered by mistake',
  'Want to change my order',
  'Delivery is too late',
  'Ordered from somewhere else',
  'Other reason',
];

/** How often a live order refreshes while its screen is open. */
const POLL_MS = 20_000;

const PAYMENT_TEXT: Record<PaymentStatus, string> = {
  created: 'Not paid',
  requires_action: 'Not paid',
  succeeded: 'Paid',
  failed: 'Failed',
  refund_pending: 'Refund in progress',
  partially_refunded: 'Partly refunded',
  refunded: 'Refunded',
};

/** "8:00 AM" today, otherwise "15 Dec, 8:00 AM". */
function when(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString() ? formatTime(iso) : formatDateTime(iso);
}

/** "at 8:00 AM" today, otherwise "on 15 Dec, 8:00 AM". */
function happened(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString() ? `at ${formatTime(iso)}` : `on ${formatDateTime(iso)}`;
}

/** The latest time the order reached a status. */
function reachedAt(order: OrderDetails, status: string) {
  return [...order.statusHistory].reverse().find((h) => h.toStatus === status);
}

/** Big status at the top: what is happening and what comes next. */
function hero(order: OrderDetails): { icon: IconName; tone: 'live' | 'done' | 'cancelled' | 'unpaid'; title: string; subtitle: string } {
  const pickup = order.fulfillment === 'pickup';
  const window = order.mealSlot ? SLOT_TIMES[order.mealSlot.code] : undefined;
  const slot = `${order.mealSlot?.displayName ?? 'Your meal'} · ${dayLabel(order.deliveryDate)}${window ? `, ${window}` : ''}`;
  switch (order.status) {
    case 'pending_payment':
    case 'payment_failed':
      return {
        icon: 'card-outline',
        tone: 'unpaid',
        title: order.status === 'payment_failed' ? 'Payment failed' : 'Payment pending',
        subtitle: 'Pay to send your order to the kitchen.',
      };
    case 'cancelled': {
      const entry = reachedAt(order, 'cancelled');
      const why = entry?.note?.replace(/^Cancelled by customer:?\s*/i, '');
      return {
        icon: 'close-circle-outline',
        tone: 'cancelled',
        title: 'Order cancelled',
        subtitle: [entry ? `Cancelled ${happened(entry.createdAt)}` : null, why || null].filter(Boolean).join(' · '),
      };
    }
    case 'delivered': {
      const entry = reachedAt(order, 'delivered');
      return {
        icon: 'checkmark-done',
        tone: 'done',
        title: pickup ? 'Order picked up' : 'Order delivered',
        subtitle: entry ? `${pickup ? 'Picked up' : 'Delivered'} ${happened(entry.createdAt)}` : 'Enjoy your meal!',
      };
    }
    default:
      return {
        icon: orderSteps(order.fulfillment).find((s) => s.status === order.status)?.icon ?? 'restaurant-outline',
        tone: 'live',
        title: liveStatusText(order),
        subtitle: `${pickup ? 'Pick up' : 'Arriving'} · ${slot}`,
      };
  }
}

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const alert = useSheet();
  const insets = useSafeAreaInsets();
  const [order, setOrder] = useState<OrderDetails>();
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [showUpdates, setShowUpdates] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const live = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await CustomerService.getOrderDetails(id);
      live.current = isLive(next.status);
      setOrder(next);
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this order');
    } finally {
      setRefreshing(false);
    }
  }, [id]);

  // Load when the screen opens, and keep a live order up to date while it shows.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(() => live.current && load(), POLL_MS);
      return () => clearInterval(timer);
    }, [load]),
  );
  // A notification about this order (accepted, out for delivery…) updates the screen straight away.
  usePushReceived((data) => {
    if (data.orderId === id) load();
  });

  if (!order) return <Loading error={error} />;

  const unpaid = UNPAID_STATUSES.includes(order.status);
  const kitchen = order.partner;
  const payment = order.payments[0];
  const refund = order.payments.flatMap((p) => p.refunds)[0];
  const { cancellation } = order;
  const testPayment = payment?.provider === 'demo_gateway';
  const status = hero(order);
  const phone = kitchen?.contactPhone ?? null;
  const call = phone ? () => open(`tel:${phone}`, `Call the kitchen on ${formatPhone(phone)}.`) : undefined;
  const itemCount = order.items.reduce((n, item) => n + item.quantity, 0);

  function open(url: string, fallback: string) {
    Linking.openURL(url).catch(() => alert('Not available on this device', fallback));
  }

  async function pay() {
    setBusy(true);
    try {
      const outcome = await payForOrder(order!.id);
      if (outcome === 'paid') alert('Order placed!', 'Payment received. The kitchen has your order.', undefined, { icon: 'checkmark' });
      else if (outcome === 'processing') alert('Payment processing', 'We’re waiting for your bank to confirm the payment.');
      else if (outcome === 'failed')
        alert('Payment failed', 'The payment didn’t go through. If money was deducted, your bank refunds it automatically.');
      else if (outcome === 'closed') alert('Order not placed', 'This order can’t be paid any more. Please order again.');
    } catch (err) {
      alert('Payment', err instanceof Error ? err.message : 'Please try again');
    } finally {
      setBusy(false);
      load();
    }
  }

  async function cancel(reason: string) {
    setBusy(true);
    try {
      const result = await CustomerService.cancelOrder(order!.id, reason);
      setCancelOpen(false);
      const amount = result.refund ? rupees(result.refund.amountPaise) : null;
      alert(
        'Order cancelled',
        !result.refund
          ? 'Nothing was charged for this order.'
          : testPayment
            ? `This was a test payment, so no real money moves. The ${amount} refund is recorded.`
            : result.refund.status === 'processed'
              ? `Your ${amount} refund is on its way to your original payment method. Banks usually take 5–7 working days.`
              : `Your ${amount} refund is approved. Our team will send it to your original payment method shortly.`,
      );
    } catch (err) {
      setCancelOpen(false);
      alert('Could not cancel', err instanceof Error ? err.message : 'Please try again');
    } finally {
      setBusy(false);
      load();
    }
  }

  const cancelHint =
    order.status === 'placed'
      ? 'Free cancellation until the kitchen accepts your order'
      : cancellation.until
        ? `Free cancellation until ${when(cancellation.until)}`
        : null;

  // The one or two things to do now, kept at the bottom of the screen.
  const bar = unpaid ? 'pay' : isLive(order.status) && (cancellation.allowed || call) ? 'live' : null;

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: (bar ? barHeight : insets.bottom) + 24 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
          />
        }>
        {/* What is happening */}
        <Card entering={enter(0)} layout={layout} style={[styles.hero, styles[`hero_${status.tone}`]]}>
          <View style={styles.heroTop}>
            <View style={[styles.heroIcon, styles[`heroIcon_${status.tone}`]]}>
              <Ionicons name={status.icon} size={26} color={colors.onDark} />
            </View>
            <View style={styles.flex}>
              <View style={styles.row}>
                <Text style={styles.heroTitle}>{status.title}</Text>
                {status.tone === 'live' && <PulseDot color={colors.brand} />}
              </View>
              {status.subtitle ? <Text style={styles.heroSubtitle}>{status.subtitle}</Text> : null}
            </View>
          </View>

          {(status.tone === 'live' || status.tone === 'done') && <Progress order={order} />}
          {status.tone === 'cancelled' && <Timeline order={order} />}
          {showUpdates && status.tone !== 'cancelled' && !unpaid && <Timeline order={order} />}

          <View style={styles.heroFooter}>
            <Text style={styles.heroMeta}>
              Order {orderNumber(order.id)} · {formatDateTime(order.createdAt)}
            </Text>
            {status.tone !== 'cancelled' && !unpaid && (
              <Pressable hitSlop={8} onPress={() => setShowUpdates((v) => !v)} style={styles.row}>
                <Text style={styles.heroLink}>{showUpdates ? 'Hide updates' : 'All updates'}</Text>
                <Ionicons name={showUpdates ? 'chevron-up' : 'chevron-down'} size={14} color={colors.brandDark} />
              </Pressable>
            )}
          </View>
        </Card>

        {/* Money back */}
        {refund && (
          <Animated.View entering={FadeIn} style={[styles.banner, refund.status === 'rejected' ? styles.bannerDanger : styles.bannerGood]}>
            <Ionicons
              name={refund.status === 'rejected' ? 'alert-circle' : 'wallet'}
              size={22}
              color={refund.status === 'rejected' ? colors.danger : colors.brand}
            />
            <View style={styles.flex}>
              <Text style={styles.bannerTitle}>
                {refund.status === 'processed'
                  ? `${rupees(refund.amountPaise)} refunded`
                  : refund.status === 'rejected'
                    ? 'Refund not approved'
                    : `${rupees(refund.amountPaise)} refund in progress`}
              </Text>
              <Text style={styles.bannerText}>
                {refund.status === 'rejected'
                  ? 'Contact support if you have questions.'
                  : testPayment
                    ? 'This was a test payment, so no real money moved.'
                    : refund.status === 'processed'
                      ? `Sent to your original payment method on ${formatDateTime(refund.createdAt)}. Banks usually take 5–7 working days.`
                      : 'It goes back to your original payment method soon.'}
              </Text>
            </View>
          </Animated.View>
        )}

        {/* Kitchen */}
        {kitchen && (
          <Card entering={enter(1)}>
            <Text style={styles.cardLabel}>Your kitchen</Text>
            <View style={styles.kitchenRow}>
              <View style={styles.kitchenIcon}>
                <Ionicons name="restaurant" size={20} color={colors.brand} />
              </View>
              <View style={styles.flex}>
                <View style={styles.row}>
                  <Text style={[styles.kitchenName, styles.flex]}>{kitchen.businessName}</Text>
                  <View style={[styles.badge, kitchen.isOpen ? styles.badgeOpen : styles.badgeClosed]}>
                    <Text style={[styles.badgeText, { color: kitchen.isOpen ? colors.brandDark : colors.muted }]}>
                      {kitchen.isOpen ? 'Open' : 'Closed'}
                    </Text>
                  </View>
                </View>
                {kitchen.address ? <Text style={styles.muted}>{kitchen.address}</Text> : null}
                {phone && (
                  <Pressable onPress={call} hitSlop={6} style={styles.contactLine}>
                    <Ionicons name="call-outline" size={14} color={colors.brand} />
                    <Text style={styles.contactText} selectable>
                      {formatPhone(phone)}
                    </Text>
                  </Pressable>
                )}
                {kitchen.contactEmail && (
                  <Pressable
                    onPress={() => open(`mailto:${kitchen.contactEmail}`, `Write to ${kitchen.contactEmail}.`)}
                    hitSlop={6}
                    style={styles.contactLine}>
                    <Ionicons name="mail-outline" size={14} color={colors.brand} />
                    <Text style={styles.contactText} selectable numberOfLines={1}>
                      {kitchen.contactEmail}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>

            <View style={styles.tags}>
              {kitchen.offersDelivery && <Tag icon="bicycle-outline" text="Delivers" />}
              {kitchen.offersPickup && <Tag icon="walk-outline" text="Pickup" />}
              {order.distanceMeters != null && <Tag icon="location-outline" text={`${order.distanceMeters} m away`} />}
            </View>

            <View style={styles.contactRow}>
              <ContactButton icon="call" label="Call" disabled={!call} onPress={() => call?.()} />
              <ContactButton
                icon="logo-whatsapp"
                label="WhatsApp"
                disabled={!phone}
                onPress={() => open(`https://wa.me/${whatsappNumber(phone!)}`, `Message ${formatPhone(phone!)} on WhatsApp.`)}
              />
              <ContactButton
                icon="navigate"
                label="Directions"
                disabled={kitchen.latitude == null || kitchen.longitude == null}
                onPress={() =>
                  open(
                    `https://www.google.com/maps/dir/?api=1&destination=${kitchen.latitude},${kitchen.longitude}`,
                    kitchen.address ?? 'Maps are not available.',
                  )
                }
              />
            </View>
          </Card>
        )}

        {/* Where and when */}
        <Card entering={enter(2)}>
          <Text style={styles.cardLabel}>{order.fulfillment === 'pickup' ? 'Pickup' : 'Delivery'}</Text>
          {order.fulfillment === 'delivery' && order.address ? (
            <Detail
              icon="home"
              title={`${order.address.pgName || 'PG'}${order.address.roomFlat ? ` · Room ${order.address.roomFlat}` : ''}`}
              text={[order.address.line1, order.address.landmark].filter(Boolean).join(' · ')}
            />
          ) : (
            <Detail icon="storefront" title="Pick up from the kitchen" text={kitchen?.address || kitchen?.businessName || ''} />
          )}
          {order.mealSlot && (
            <Detail
              icon="time"
              title={`${order.mealSlot.displayName} · ${dayLabel(order.deliveryDate)}`}
              text={SLOT_TIMES[order.mealSlot.code] ?? ''}
            />
          )}
          {order.address?.instructions || order.notes ? (
            <View style={styles.noteBox}>
              {order.address?.instructions ? (
                <Text style={styles.noteText}>
                  <Text style={styles.noteLabel}>Instructions: </Text>
                  {order.address.instructions}
                </Text>
              ) : null}
              {order.notes ? (
                <Text style={styles.noteText}>
                  <Text style={styles.noteLabel}>Your note: </Text>
                  {order.notes}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Card>

        {/* What was ordered and paid */}
        <Card entering={enter(3)}>
          <Text style={styles.cardLabel}>
            Bill summary · {itemCount} {itemCount === 1 ? 'item' : 'items'}
          </Text>
          {order.items.map((item) => (
            <View key={item.id} style={styles.itemRow}>
              <View style={styles.vegMark}>
                <View style={styles.vegDot} />
              </View>
              <Text style={styles.itemName}>
                {item.nameSnapshot} <Text style={styles.itemQty}>× {item.quantity}</Text>
              </Text>
              <View style={styles.itemPriceCol}>
                <Text style={styles.itemPrice}>{rupees(item.pricePaiseSnapshot * item.quantity)}</Text>
                {item.originalPricePaise ? (
                  <Text style={styles.itemPriceOld}>{rupees(item.originalPricePaise * item.quantity)}</Text>
                ) : null}
              </View>
            </View>
          ))}
          <View style={styles.divider} />
          <BillRow label="Item total" value={order.subtotalPaise} />
          {(order.discountPaise ?? 0) > 0 && (
            <View style={styles.billRow}>
              <Text style={[styles.billLabel, styles.billSaving]} numberOfLines={2}>
                Kitchen offer{order.offerLabel ? ` · ${order.offerLabel}` : ''}
              </Text>
              <Text style={[styles.billValue, styles.billSaving]}>−{rupees(order.discountPaise!)}</Text>
            </View>
          )}
          {order.fulfillment === 'delivery' && <BillRow label="Delivery fee" value={order.deliveryFeePaise} />}
          <BillRow label="Platform & packaging" value={order.platformFeePaise} />
          {order.taxPaise > 0 && <BillRow label="Taxes" value={order.taxPaise} />}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>{payment?.status === 'succeeded' || refund ? 'Total paid' : 'Total'}</Text>
            <Text style={styles.totalValue}>{rupees(order.totalPaise)}</Text>
          </View>

          <View style={styles.paymentRow}>
            <Ionicons name={testPayment ? 'flask-outline' : 'card-outline'} size={16} color={colors.muted} />
            <View style={styles.flex}>
              <Text style={styles.paymentMethod}>
                {!payment ? 'No payment recorded' : testPayment ? 'Test payment · no real money' : 'Paid online · UPI, card or netbanking'}
              </Text>
              {payment?.providerRef ? (
                <Text style={styles.paymentRef} selectable>
                  Ref. {payment.providerRef}
                </Text>
              ) : null}
            </View>
            {payment && (
              <View style={[styles.payChip, payment.status === 'succeeded' ? styles.payChipGood : styles.payChipMuted]}>
                <Text style={[styles.payChipText, { color: payment.status === 'succeeded' ? colors.brandDark : colors.muted }]}>
                  {PAYMENT_TEXT[payment.status]}
                </Text>
              </View>
            )}
          </View>
        </Card>

        {/* Why it can't be cancelled */}
        {isLive(order.status) && !cancellation.allowed && cancellation.reason ? (
          <View style={styles.infoLine}>
            <Ionicons name="information-circle-outline" size={16} color={colors.muted} />
            <Text style={[styles.muted, styles.flex]}>{cancellation.reason}</Text>
          </View>
        ) : null}

        <ActionList
          entering={enter(4)}
          actions={[
            {
              icon: 'help-buoy-outline',
              title: 'Need help with this order?',
              subtitle: 'Raise a ticket with our support team',
              onPress: () => router.push({ pathname: '/support', params: { orderId: order.id } }),
            },
            {
              icon: 'document-text-outline',
              title: 'Cancellation & refund policy',
              onPress: () => router.push('/cancellation-policy'),
            },
          ]}
        />
      </ScrollView>

      {bar && (
        <View
          onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
          style={[styles.bar, { paddingBottom: insets.bottom + 10 }]}>
          {bar === 'pay' ? (
            <>
              <Text style={styles.barHint}>
                {order.status === 'payment_failed'
                  ? 'The payment didn’t go through. Try again to place this order.'
                  : 'Pay within 30 minutes of ordering to place this order.'}
              </Text>
              <View style={styles.barButtons}>
                <Button title="Cancel" variant="ghost" disabled={busy} onPress={() => setCancelOpen(true)} style={styles.barSmall} />
                <Button title={`Pay ${rupees(order.totalPaise)}`} icon="lock-closed" loading={busy} onPress={pay} style={styles.flex} />
              </View>
            </>
          ) : (
            <>
              {cancellation.allowed && cancelHint ? (
                <View style={styles.row}>
                  <Ionicons name="shield-checkmark-outline" size={14} color={colors.brand} />
                  <Text style={styles.barHint}>{cancelHint}</Text>
                </View>
              ) : null}
              <View style={styles.barButtons}>
                {cancellation.allowed && (
                  <Button title="Cancel order" variant="danger" onPress={() => setCancelOpen(true)} style={styles.flex} />
                )}
                {call && <Button title="Call kitchen" icon="call" variant={cancellation.allowed ? 'secondary' : 'primary'} onPress={call} style={styles.flex} />}
              </View>
            </>
          )}
        </View>
      )}

      <CancelSheet
        visible={cancelOpen}
        busy={busy}
        refundPaise={cancellation.refundPaise}
        onClose={() => setCancelOpen(false)}
        onConfirm={cancel}
      />
    </View>
  );
}

/** Where the order is, at a glance. */
function Progress({ order }: { order: OrderDetails }) {
  const steps = orderSteps(order.fulfillment);
  const current = steps.findIndex((s) => s.status === order.status);
  return (
    <View style={styles.progress}>
      {steps.map((step, i) => {
        const done = i <= current;
        return (
          <View key={step.status} style={styles.progressStep}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressLine, i === 0 && styles.hidden, done && styles.progressLineDone]} />
              <View style={[styles.progressDot, done && styles.progressDotDone, i === current && styles.progressDotCurrent]}>
                <Ionicons name={step.icon} size={13} color={done ? colors.onDark : colors.muted} />
              </View>
              <View
                style={[styles.progressLine, i === steps.length - 1 && styles.hidden, i < current && styles.progressLineDone]}
              />
            </View>
            <Text style={[styles.progressLabel, done && styles.progressLabelDone]} numberOfLines={1}>
              {step.short}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** Every update with its time. */
function Timeline({ order }: { order: OrderDetails }) {
  const steps = orderSteps(order.fulfillment);
  const cancelled = order.status === 'cancelled' ? reachedAt(order, 'cancelled') : undefined;
  const current = cancelled
    ? Math.max(-1, ...steps.map((s, i) => (reachedAt(order, s.status) ? i : -1)))
    : steps.findIndex((s) => s.status === order.status);
  const rows = steps.slice(0, current + 1).map((step) => ({
    label: step.label,
    time: reachedAt(order, step.status)?.createdAt,
    danger: false,
  }));
  if (cancelled) rows.push({ label: 'Cancelled', time: cancelled.createdAt, danger: true });

  return (
    <Animated.View entering={FadeIn.duration(200)} style={styles.timeline}>
      {rows.map((row, i) => (
        <View key={row.label} style={styles.stepRow}>
          <View style={styles.stepRail}>
            <View style={[styles.stepDot, row.danger && styles.stepDotDanger]} />
            {i < rows.length - 1 && <View style={styles.stepLine} />}
          </View>
          <Text style={[styles.stepLabel, row.danger && { color: colors.danger }]}>{row.label}</Text>
          {row.time ? <Text style={styles.stepTime}>{formatTime(row.time)}</Text> : null}
        </View>
      ))}
    </Animated.View>
  );
}

function CancelSheet({
  visible,
  busy,
  refundPaise,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  busy: boolean;
  refundPaise: number;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState<string>();
  useEffect(() => {
    if (!visible) setReason(undefined);
  }, [visible]);
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      icon="close-circle-outline"
      tone="danger"
      title="Cancel this order?"
      subtitle="Tell us why. It helps the kitchen plan better."
      footer={
        <>
          <Button
            title={refundPaise > 0 ? `Cancel & refund ${rupees(refundPaise)}` : 'Cancel order'}
            variant="danger"
            disabled={!reason}
            loading={busy}
            onPress={() => reason && onConfirm(reason)}
          />
          <Button title="Keep my order" variant="ghost" disabled={busy} onPress={close} />
        </>
      }>
      <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody} showsVerticalScrollIndicator={false}>
        <View style={styles.reasonList}>
          {CANCEL_REASONS.map((r) => {
            const selected = reason === r;
            return (
              <Pressable
                key={r}
                onPress={() => setReason(r)}
                style={({ pressed }) => [styles.reasonRow, selected && styles.reasonRowSelected, pressed && { opacity: 0.7 }]}>
                <Ionicons
                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={selected ? colors.danger : colors.muted}
                />
                <Text style={[styles.reasonText, selected && styles.reasonTextSelected]}>{r}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.refundSummary}>
          <Ionicons name={refundPaise > 0 ? 'wallet-outline' : 'checkmark-circle-outline'} size={18} color={colors.brand} />
          <Text style={styles.refundSummaryText}>
            {refundPaise > 0
              ? `Full refund of ${rupees(refundPaise)} to your original payment method`
              : 'Nothing has been charged for this order'}
          </Text>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

function Tag({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.tag}>
      <Ionicons name={icon} size={12} color={colors.brandDark} />
      <Text style={styles.tagText}>{text}</Text>
    </View>
  );
}

function Detail({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <View style={styles.detail}>
      <View style={styles.detailIcon}>
        <Ionicons name={icon} size={16} color={colors.brand} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.detailTitle}>{title}</Text>
        {text ? <Text style={styles.muted}>{text}</Text> : null}
      </View>
    </View>
  );
}

function ContactButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Tap disabled={disabled} onPress={onPress} style={[styles.contactButton, disabled && { opacity: 0.4 }]}>
      <Ionicons name={icon} size={18} color={colors.brand} />
      <Text style={styles.contactLabel}>{label}</Text>
    </Tap>
  );
}

function BillRow({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.billRow}>
      <Text style={styles.billLabel}>{label}</Text>
      <Text style={styles.billValue}>{rupees(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  itemPriceCol: { alignItems: 'flex-end' },
  itemPriceOld: { fontSize: 12, color: colors.muted, textDecorationLine: 'line-through' },
  billSaving: { color: colors.brand, fontWeight: '700', flexShrink: 1 },
  sheetScroll: { flexGrow: 0 },
  sheetBody: { paddingTop: 14, gap: 12 },
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1 },
  hidden: { opacity: 0 },
  muted: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  cardLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },

  // Status
  hero: { gap: 14 },
  hero_live: { backgroundColor: colors.brandSoft },
  hero_done: { backgroundColor: colors.card },
  hero_cancelled: { backgroundColor: colors.dangerSoft },
  hero_unpaid: { backgroundColor: colors.accentSoft },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  heroIcon_live: { backgroundColor: colors.brand },
  heroIcon_done: { backgroundColor: colors.brand },
  heroIcon_cancelled: { backgroundColor: colors.danger },
  heroIcon_unpaid: { backgroundColor: colors.accent },
  heroTitle: { fontSize: 18, fontWeight: '800', color: colors.text, flexShrink: 1 },
  heroSubtitle: { fontSize: 13, fontWeight: '600', color: colors.text, opacity: 0.75, marginTop: 3 },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(22, 33, 27, 0.08)',
    paddingTop: 10,
  },
  heroMeta: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  heroLink: { fontSize: 12, fontWeight: '800', color: colors.brandDark },

  progress: { flexDirection: 'row' },
  progressStep: { flex: 1, alignItems: 'center', gap: 6 },
  progressTrack: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  progressLine: { flex: 1, height: 3, backgroundColor: colors.line, borderRadius: 2 },
  progressLineDone: { backgroundColor: colors.brand },
  progressDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressDotDone: { backgroundColor: colors.brand, borderColor: colors.brand },
  progressDotCurrent: { borderColor: colors.brandDark, borderWidth: 2.5 },
  progressLabel: { fontSize: 10, fontWeight: '600', color: colors.muted },
  progressLabelDone: { color: colors.brandDark, fontWeight: '800' },

  timeline: { gap: 0 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 26 },
  stepRail: { alignItems: 'center', width: 10, paddingTop: 4 },
  stepDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand },
  stepDotDanger: { backgroundColor: colors.danger },
  stepLine: { width: 2, flex: 1, minHeight: 12, backgroundColor: colors.brand, opacity: 0.35, marginTop: 2 },
  stepLabel: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.text },
  stepTime: { fontSize: 12, fontWeight: '600', color: colors.muted },

  // Refund
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.lg, padding: 14 },
  bannerGood: { backgroundColor: colors.brandSoft },
  bannerDanger: { backgroundColor: colors.dangerSoft },
  bannerTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  bannerText: { fontSize: 12, color: colors.text, opacity: 0.75, marginTop: 2, lineHeight: 17 },

  // Kitchen
  kitchenRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  kitchenIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kitchenName: { fontSize: 16, fontWeight: '800', color: colors.text },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  badgeOpen: { backgroundColor: colors.brandSoft },
  badgeClosed: { backgroundColor: colors.line },
  badgeText: { fontSize: 11, fontWeight: '800' },
  contactLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, alignSelf: 'flex-start' },
  contactText: { fontSize: 13, fontWeight: '700', color: colors.brand },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  tagText: { fontSize: 11, fontWeight: '700', color: colors.brandDark },
  contactRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  contactButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.brandSoft,
  },
  contactLabel: { fontSize: 12, fontWeight: '800', color: colors.brandDark },

  // Delivery
  detail: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 },
  detailIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 1 },
  noteBox: { backgroundColor: colors.bg, borderRadius: radius.sm, padding: 10, gap: 4, marginTop: 6 },
  noteText: { fontSize: 12, color: colors.text, lineHeight: 17 },
  noteLabel: { fontWeight: '800' },

  // Bill
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  vegMark: {
    width: 14,
    height: 14,
    borderWidth: 1.5,
    borderColor: colors.brand,
    borderRadius: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vegDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.brand },
  itemName: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.text },
  itemQty: { fontWeight: '600', color: colors.muted },
  itemPrice: { fontSize: 14, fontWeight: '700', color: colors.text },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 8 },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  billLabel: { fontSize: 13, color: colors.muted },
  billValue: { fontSize: 13, fontWeight: '600', color: colors.text },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.line,
    marginTop: 8,
    paddingTop: 10,
  },
  totalLabel: { fontSize: 15, fontWeight: '800', color: colors.text },
  totalValue: { fontSize: 16, fontWeight: '800', color: colors.text },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    padding: 10,
    marginTop: 12,
  },
  paymentMethod: { fontSize: 12, fontWeight: '700', color: colors.text },
  paymentRef: { fontSize: 11, color: colors.muted, marginTop: 2 },
  payChip: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  payChipGood: { backgroundColor: colors.brandSoft },
  payChipMuted: { backgroundColor: colors.line },
  payChipText: { fontSize: 11, fontWeight: '800' },

  infoLine: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },

  // Bottom bar
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    shadowColor: '#3b2f1a',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  barHint: { fontSize: 12, fontWeight: '600', color: colors.muted, flexShrink: 1 },
  barButtons: { flexDirection: 'row', gap: 10 },
  barSmall: { paddingHorizontal: 18 },

  // Cancel sheet
  reasonList: { gap: 8 },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
  },
  reasonRowSelected: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  reasonText: { fontSize: 14, fontWeight: '600', color: colors.text },
  reasonTextSelected: { fontWeight: '800' },
  refundSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.brandSoft,
    borderRadius: radius.sm,
    padding: 10,
  },
  refundSummaryText: { flex: 1, fontSize: 12, fontWeight: '700', color: colors.brandDark },
});
