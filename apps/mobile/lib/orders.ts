import type { IconName } from '@mealmate/ui';
import type { Order, OrderStatus } from './api';

export const UNPAID_STATUSES: OrderStatus[] = ['pending_payment', 'payment_failed'];

/** Still with the kitchen: worth tracking live. */
export function isLive(status: OrderStatus) {
  return !UNPAID_STATUSES.includes(status) && status !== 'delivered' && status !== 'cancelled';
}

export function statusLabel({ status, fulfillment }: Pick<Order, 'status' | 'fulfillment'>) {
  switch (status) {
    case 'pending_payment':
      return 'Payment pending';
    case 'payment_failed':
      return 'Payment failed';
    case 'out_for_delivery':
      return 'On the way';
    case 'delivered':
      return fulfillment === 'pickup' ? 'Picked up' : 'Delivered';
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
}

export function liveStatusText({ status, fulfillment }: Pick<Order, 'status' | 'fulfillment'>) {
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

/** The steps an order goes through: `label` for the timeline, `short` and `icon` for the progress bar. */
export function orderSteps(fulfillment: Order['fulfillment']): {
  status: OrderStatus;
  label: string;
  short: string;
  icon: IconName;
}[] {
  const pickup = fulfillment === 'pickup';
  return [
    { status: 'placed', label: 'Order placed', short: 'Placed', icon: 'receipt-outline' },
    { status: 'accepted', label: 'Kitchen accepted', short: 'Accepted', icon: 'thumbs-up-outline' },
    { status: 'preparing', label: 'Cooking your food', short: 'Cooking', icon: 'flame-outline' },
    pickup
      ? { status: 'ready', label: 'Ready for pickup', short: 'Ready', icon: 'bag-check-outline' }
      : { status: 'ready', label: 'Packed & ready', short: 'Packed', icon: 'cube-outline' },
    ...(pickup ? [] : [{ status: 'out_for_delivery' as const, label: 'On the way', short: 'On the way', icon: 'bicycle-outline' as const }]),
    pickup
      ? { status: 'delivered', label: 'Picked up', short: 'Picked up', icon: 'checkmark-done-outline' }
      : { status: 'delivered', label: 'Delivered', short: 'Delivered', icon: 'home-outline' },
  ];
}

/** When each slot's food arrives; the same windows the order screen offers. */
export const SLOT_TIMES: Record<string, string> = {
  breakfast: '8:30 AM',
  lunch: '12:30 – 2 PM',
  dinner: '7:30 – 9 PM',
};

/** "Today", "Tomorrow" or "Tue, 15 Dec" for a delivery date. */
export function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "₹2,670" (Indian grouping; paise only when there are any). */
export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;

export const orderNumber = (id: string) => `#${id.slice(-6).toUpperCase()}`;

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** "14 Dec, 6:26 PM" */
export const formatDateTime = (iso: string) =>
  `${new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${formatTime(iso)}`;

/** "+919999000001" → "+91 99990 00001" */
export function formatPhone(phone: string) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  if (digits.length === 10) return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  return phone;
}

/** WhatsApp wants the number with its country code and no symbols. */
export function whatsappNumber(phone: string) {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
}
