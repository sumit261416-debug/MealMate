import * as Linking from 'expo-linking';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { unregisterPush } from '@mealmate/ui';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

export type RoleName = 'customer' | 'kitchen_partner' | 'admin';

export type MenuItem = {
  id: string;
  menuId: string;
  name: string;
  description: string | null;
  pricePaise: number;
  /** A lower price while the dish is on offer (null or missing: no offer). */
  offerPricePaise?: number | null;
  isVeg: boolean;
  allergens: string | null;
  dailyCapacity: number | null;
  isAvailable: boolean;
  /** The kitchen's photo of the dish, or null. */
  imageUrl: string | null;
};

export type Menu = {
  id: string;
  partnerId: string;
  title: string;
  isPublished: boolean;
  items: MenuItem[];
};

export type Point = { latitude: number; longitude: number };

export type Fulfillment = 'delivery' | 'pickup';

export type MealSlot = {
  id: string;
  code: 'breakfast' | 'lunch' | 'dinner';
  displayName: string;
  cutoffHour: number;
  cutoffMinute: number;
  cutoffPrevDay: boolean;
};

export type MealSlotCode = 'breakfast' | 'lunch' | 'dinner';
export type PlanType = 'weekly' | 'monthly';

export type PlanQuote = {
  planType: PlanType;
  meals: number;
  mealPricePaise: number;
  totalPaise: number;
  savingsPaise: number;
};

export type Kitchen = {
  id: string;
  businessName: string;
  menus: Menu[];
  distanceMeters: number;
  offersDelivery: boolean;
  offersPickup: boolean;
  /** The kitchen's meal plans, or null when it doesn't sell them (or the API is older). */
  plans?: { thali: string | null; slots: MealSlotCode[]; options: PlanQuote[] } | null;
  /** The kitchen's offer on the whole order, while it runs (missing on older APIs). */
  offer?: KitchenOffer | null;
};

export type KitchenOffer = {
  percent: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  endsAt: string | null;
  /** e.g. "20% off up to ₹50 on orders above ₹199" */
  label: string;
  /** e.g. "20% OFF" */
  badge: string;
};

/** Whether MealMate runs at a place. Admins switch cities and localities on and off. */
export type ServiceAreaCheck = {
  status: 'open' | 'paused' | 'outside' | 'unrestricted';
  serviceable: boolean;
  area: { id: string; name: string; kind: 'city' | 'area'; city: string | null; state: string | null } | null;
  /** Why it isn't serviceable, ready to show. */
  message: string | null;
};

export type KitchenSearch = {
  serviceArea?: ServiceAreaCheck;
  radiusMeters: number;
  deliveryFeePaise: number;
  platformFeePaise: number;
  kitchens: Kitchen[];
};

export type CustomerAddress = {
  id: string;
  userId: string;
  label: string | null;
  line1: string;
  line2: string | null;
  pgName: string | null;
  roomFlat: string | null;
  landmark: string | null;
  instructions: string | null;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
};

export type OrderItem = {
  id: string;
  orderId: string;
  nameSnapshot: string;
  pricePaiseSnapshot: number;
  /** The usual price when ordered on a dish offer (pricePaiseSnapshot is what was charged). */
  originalPricePaise?: number | null;
  quantity: number;
};

export type OrderStatus =
  | 'pending_payment'
  | 'payment_failed'
  | 'placed'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentStatus =
  | 'created'
  | 'requires_action'
  | 'succeeded'
  | 'failed'
  | 'refund_pending'
  | 'partially_refunded'
  | 'refunded';

export type Order = {
  id: string;
  status: OrderStatus;
  fulfillment: Fulfillment;
  distanceMeters: number | null;
  subtotalPaise: number;
  /** The kitchen offer's discount on the food. */
  discountPaise?: number;
  offerLabel?: string | null;
  deliveryFeePaise: number;
  platformFeePaise: number;
  totalPaise: number;
  deliveryDate: string;
  createdAt: string;
  items: OrderItem[];
  mealSlot?: MealSlot;
  address?: CustomerAddress;
  notes: string | null;
  taxPaise: number;
  partner?: {
    id: string;
    businessName: string;
    contactPhone: string | null;
    contactEmail: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    offersDelivery: boolean;
    offersPickup: boolean;
    isOpen: boolean;
  };
};

export type RefundStatus = 'requested' | 'approved' | 'rejected' | 'processed';

/** One order with everything its details screen shows. */
export type OrderDetails = Order & {
  statusHistory: { id: string; fromStatus: OrderStatus | null; toStatus: OrderStatus; note: string | null; createdAt: string }[];
  payments: {
    provider: string;
    providerRef: string | null;
    status: PaymentStatus;
    amountPaise: number;
    createdAt: string;
    updatedAt: string;
    refunds: { amountPaise: number; status: RefundStatus; createdAt: string }[];
  }[];
  /** Whether the customer can cancel it now, worked out by the API from the cancellation policy. */
  cancellation: { allowed: boolean; until: string | null; refundPaise: number; reason: string | null };
};

export type PlanMealStatus = 'scheduled' | 'skipped' | 'out_for_delivery' | 'delivered' | 'missed';

export type PlanMeal = {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  status: PlanMealStatus;
  /** It can still be skipped (or brought back) now. */
  changeable: boolean;
  cutoffAt: string;
};

export type MealPlan = {
  id: string;
  status: 'active' | 'pending_payment' | 'paused' | 'cancelled' | 'expired';
  planType: PlanType;
  mealSlot: MealSlotCode;
  slotName: string;
  mealsTotal: number;
  mealsRemaining: number;
  mealsDelivered: number;
  mealsSkipped: number;
  mealPricePaise: number;
  pricePaise: number;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  createdAt: string;
  kitchen: { id: string; businessName: string; contactPhone: string | null };
  address: { id: string; pgName: string | null; roomFlat: string | null; line1: string; landmark: string | null } | null;
  meals: PlanMeal[];
  nextMeal: PlanMeal | null;
  refundablePaise: number;
};

export type PlanOverview = {
  plans: MealPlan[];
  slots: { code: MealSlotCode; displayName: string; firstDate: string; changesUntil: string }[];
  maxStartDays: number;
};

export type CartItem = {
  item: MenuItem;
  kitchenId: string;
  kitchenName: string;
  quantity: number;
};

// API Host Resolution
function getBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL;
  }
  // If running on Android emulator, 10.0.2.2 points to host machine
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000/v1';
  }
  // iOS simulator or Web
  return 'http://localhost:4000/v1';
}

export const API_BASE_URL = getBaseUrl();

function getInitialToken(): string | null {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(TOKEN_KEY);
    }
    return null;
  }
  try {
    return SecureStore.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

// Session: the token lives in SecureStore so customers stay signed in across launches.
const TOKEN_KEY = 'customer_token';
let currentToken: string | null = getInitialToken();
let authListeners: (() => void)[] = [];

// Cart State (In-Memory with subscribers)
let cart: CartItem[] = [];
let cartListeners: (() => void)[] = [];

export function getCart(): CartItem[] {
  return [...cart];
}

export function subscribeCart(listener: () => void) {
  cartListeners.push(listener);
  return () => {
    cartListeners = cartListeners.filter((l) => l !== listener);
  };
}

function notifyCart() {
  cartListeners.forEach((l) => l());
}

export function addToCart(item: MenuItem, kitchen: Kitchen) {
  const existing = cart.find((c) => c.item.id === item.id);
  if (existing) {
    existing.quantity += 1;
  } else {
    // If cart has items from another kitchen, clear cart (one kitchen per order for meal fresh delivery)
    if (cart.length > 0 && cart[0].kitchenId !== kitchen.id) {
      cart = [];
    }
    cart.push({
      item,
      kitchenId: kitchen.id,
      kitchenName: kitchen.businessName,
      quantity: 1,
    });
  }
  notifyCart();
}

export function removeFromCart(itemId: string) {
  const index = cart.findIndex((c) => c.item.id === itemId);
  if (index >= 0) {
    if (cart[index].quantity > 1) {
      cart[index].quantity -= 1;
    } else {
      cart.splice(index, 1);
    }
    notifyCart();
  }
}

export function clearCart() {
  cart = [];
  notifyCart();
}

/** What one portion costs now: the dish's offer price while it has one (the API charges the same). */
export function dishPrice(item: Pick<MenuItem, 'pricePaise' | 'offerPricePaise'>): number {
  const offer = item.offerPricePaise;
  return offer != null && offer > 0 && offer < item.pricePaise ? offer : item.pricePaise;
}

/** The kitchen offer's discount on a food subtotal, worked out as the API does (0 below its minimum). */
export function kitchenDiscount(offer: KitchenOffer | null | undefined, subtotalPaise: number): number {
  if (!offer || subtotalPaise <= 0 || subtotalPaise < offer.minOrderPaise) return 0;
  const discount = Math.round((subtotalPaise * offer.percent) / 100);
  return Math.min(discount, offer.maxDiscountPaise ?? discount, subtotalPaise);
}

export function getCartTotalPaise(): number {
  return cart.reduce((acc, c) => acc + dishPrice(c.item) * c.quantity, 0);
}

export function getCartCount(): number {
  return cart.reduce((acc, c) => acc + c.quantity, 0);
}

// Authentication
export type Me = { id: string; email: string | null; fullName: string | null; phone: string | null };

/** Account tab info pages; the text is edited by admins, the timings come from the ops policy. */
export type CustomerContent = {
  foodSafety: { fssaiLicenseNumber: string; intro: string; points: string[] };
  support: { phone: string; whatsapp: string; email: string; hours: string; note: string };
  cancellation: { intro: string; points: string[] };
  policy: { cancellationCutoffMinutes: number; refundWindowHours: number };
};

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export type SupportTicket = {
  id: string;
  subject: string;
  body: string;
  status: TicketStatus;
  orderId: string | null;
  createdAt: string;
  updatedAt: string;
};

export function subscribeAuth(listener: () => void) {
  authListeners.push(listener);
  return () => {
    authListeners = authListeners.filter((l) => l !== listener);
  };
}

export function getAuthToken(): string | null {
  return currentToken;
}

function setToken(token: string | null) {
  currentToken = token;
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (token) {
        window.localStorage.setItem(TOKEN_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_KEY);
      }
    }
  } else {
    void (token ? SecureStore.setItemAsync(TOKEN_KEY, token) : SecureStore.deleteItemAsync(TOKEN_KEY));
  }
  authListeners.forEach((l) => l());
}

async function startSession(path: string, body: object) {
  const data = await apiFetch<{ accessToken: string; user: { roles: string[] } }>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (!data.user.roles.includes('customer')) {
    throw new Error('Please sign in with a customer account.');
  }
  setToken(data.accessToken);
}

export const signIn = (email: string, password: string) => startSession('/auth/login', { email, password });

export type SignUpInput = { fullName: string; email: string; phone: string; password: string };

/** How long an emailed code works, and the wait before asking for another. */
type CodeTimes = { expiresInMinutes: number; resendInSeconds: number };

/** Checks the details and emails a code. `codeSent: false`: sign up without one. */
export const requestSignupCode = (input: SignUpInput) =>
  apiFetch<CodeTimes & { codeSent: boolean }>('/auth/customer/signup/otp', {
    method: 'POST',
    body: JSON.stringify(input),
  });

export const signUp = (input: SignUpInput & { code?: string }) => startSession('/auth/customer/signup', input);

/** Emails a reset code to the account. Same answer for unknown emails. */
export const requestPasswordReset = (email: string) =>
  apiFetch<CodeTimes>('/auth/customer/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

/** Sets the new password with the code, then signs in with it. */
export async function resetPassword(email: string, code: string, password: string) {
  await apiFetch<{ success: true }>('/auth/customer/reset-password', {
    method: 'POST',
    body: JSON.stringify({ email, code, password }),
  });
  await signIn(email, password);
}

export function signOut() {
  clearCart();
  // Sent while the session still works: this phone stops getting the account's notifications.
  unregisterPush((token) => apiFetch('/push/devices', { method: 'DELETE', body: JSON.stringify({ token }) }));
  setToken(null);
}

const GPS_WAIT_MS = 15_000;
const GEOCODE_WAIT_MS = 10_000;
const RECENT_FIX_MS = 10 * 60_000;
const QUICK_FIX_MS = 2 * 60_000;

/** Device GPS position, or null if location access is denied or no fix is available. */
export async function devicePoint(): Promise<Point | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  try {
    // A fix from the last couple of minutes is good enough and instant, so the home screen opens fast.
    const recent = await Location.getLastKnownPositionAsync({ maxAge: QUICK_FIX_MS, requiredAccuracy: 200 });
    if (recent) return { latitude: recent.coords.latitude, longitude: recent.coords.longitude };
    // Indoors a fresh GPS fix can take minutes, so after a while settle for a recent known one.
    const fresh = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), GPS_WAIT_MS));
    const position =
      (await Promise.race([fresh, timeout])) ??
      (await Location.getLastKnownPositionAsync({ maxAge: RECENT_FIX_MS }));
    if (!position) return null;
    return { latitude: position.coords.latitude, longitude: position.coords.longitude };
  } catch {
    // Location services off or no fix yet: callers show their own message, not the native error chain.
    return null;
  }
}

/** Places a typed address on the map, or null if it can't be found there. */
export async function findOnMap(address: string): Promise<Point | null> {
  try {
    // Android's geocoder only answers once location permission was asked for.
    await Location.requestForegroundPermissionsAsync();
    // Without a network the lookup can hang, so give up after a while rather than spin forever.
    const timeout = new Promise<[]>((resolve) => setTimeout(() => resolve([]), GEOCODE_WAIT_MS));
    const [match] = await Promise.race([Location.geocodeAsync(address), timeout]);
    return match ? { latitude: match.latitude, longitude: match.longitude } : null;
  } catch {
    return null;
  }
}

/** The area around a point, like "Sector 62, Noida", or null if the phone can't look it up. */
export async function placeName(point: Point): Promise<string | null> {
  try {
    const timeout = new Promise<[]>((resolve) => setTimeout(() => resolve([]), GEOCODE_WAIT_MS));
    const [place] = await Promise.race([Location.reverseGeocodeAsync(point), timeout]);
    const parts = [place?.district ?? place?.subregion, place?.city].filter((part): part is string => Boolean(part));
    return [...new Set(parts)].join(', ') || null;
  } catch {
    return null;
  }
}

/** The street address at a point, like "B-14, Block C, Sector 62, Noida 201309", or null if the phone can't look it up. */
export async function streetAddress(point: Point): Promise<string | null> {
  try {
    const [place] = await Location.reverseGeocodeAsync(point);
    if (!place) return null;
    // Android gives a ready-made line; iOS gives the pieces.
    if (place.formattedAddress) return place.formattedAddress.replace(/,\s*India$/i, '');
    const street = [place.streetNumber, place.street].filter(Boolean).join(' ');
    const city = [place.city, place.postalCode].filter(Boolean).join(' ');
    // iOS repeats pieces in different shapes ("A14, Industrial Area" and "A14 Industrial Area"), so compare letters only.
    const letters = (text: string) => text.toLowerCase().replace(/[\s,.#/-]/g, '');
    const parts: string[] = [];
    for (const part of [place.name, street, place.district, city]) {
      if (part && !parts.some((kept) => letters(kept).includes(letters(part)))) parts.push(part);
    }
    return parts.join(', ') || null;
  } catch {
    return null;
  }
}

/** 350 m, 1 km, 1.5 km. */
export const formatDistance = (meters: number) =>
  meters < 1000 ? `${meters} m` : `${Number((meters / 1000).toFixed(1))} km`;

/** Map pin of a saved address; addresses saved before pins existed have none. */
export function addressPoint(address?: CustomerAddress): Point | null {
  return address?.latitude != null && address.longitude != null
    ? { latitude: address.latitude, longitude: address.longitude }
    : null;
}

/** An error from the API, with its `code` (e.g. ORDER_EXPIRED) for the app to act on. */
export class ApiError extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

// API Fetcher Helper
export async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');

  if (currentToken) {
    headers.set('Authorization', `Bearer ${currentToken}`);
  }

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers,
  }).catch(() => {
    // No network, or the server can't be reached: fetch only says "fetch failed".
    throw new ApiError('Can’t reach MealMate right now. Check your internet connection and try again.', 'NETWORK_ERROR');
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    // Expired session or deleted account: return to the sign-in screen.
    if (response.status === 401 && currentToken) signOut();
    const errorMsg = data?.error || `Request failed with status ${response.status}`;
    throw new ApiError(errorMsg, data?.code);
  }

  return data as T;
}

// API Services
export const CustomerService = {
  /** Registers this phone's Expo push token for order, refund and support updates. */
  registerPush: (token: string, { voiceAlerts }: { voiceAlerts: boolean }) =>
    apiFetch<{ success: true }>('/push/devices', {
      method: 'POST',
      body: JSON.stringify({ token, app: 'customer', platform: Platform.OS, voiceAlerts }),
    }),
  getMe: () => apiFetch<Me>('/auth/me'),
  deleteAccount: () => apiFetch<{ success: true }>('/customer/account', { method: 'DELETE' }),
  getMealSlots: () => apiFetch<MealSlot[]>('/customer/meal-slots'),
  getKitchens: ({ latitude, longitude }: Point) =>
    apiFetch<KitchenSearch>(`/customer/kitchens?lat=${latitude}&lng=${longitude}`),
  getAddresses: () => apiFetch<CustomerAddress[]>('/customer/addresses'),
  deleteAddress: (id: string) => apiFetch<{ success: true }>(`/customer/addresses/${id}`, { method: 'DELETE' }),
  createAddress: (payload: {
    label?: string;
    pgName?: string;
    roomFlat?: string;
    line1: string;
    landmark?: string;
    instructions?: string;
    latitude: number;
    longitude: number;
    isDefault?: boolean;
  }) =>
    apiFetch<CustomerAddress & { serviceArea?: ServiceAreaCheck }>('/customer/addresses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getOrders: () => apiFetch<Order[]>('/customer/orders'),
  getOrderDetails: (id: string) => apiFetch<OrderDetails>(`/customer/orders/${id}`),
  placeOrder: (payload: {
    partnerId: string;
    addressId: string;
    mealSlotId: string;
    fulfillment: Fulfillment;
    deliveryDate?: string;
    notes?: string;
    items: { menuItemId: string; quantity: number }[];
  }) =>
    apiFetch<Order>('/customer/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  startPayment: (orderId: string, returnUrl: string) =>
    apiFetch<{ paymentId: string; provider: 'razorpay' | 'demo_gateway'; checkoutPath: string }>(
      `/customer/orders/${orderId}/pay`,
      { method: 'POST', body: JSON.stringify({ returnUrl }) },
    ),
  getPayment: (orderId: string) =>
    apiFetch<{ orderStatus: OrderStatus; paymentStatus: PaymentStatus | null; totalPaise: number }>(
      `/customer/orders/${orderId}/payment`,
    ),
  cancelOrder: (orderId: string, reason?: string) =>
    apiFetch<{ success: true; refund: { amountPaise: number; status: 'processed' | 'approved' } | null }>(
      `/customer/orders/${orderId}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
  getPlans: () => apiFetch<PlanOverview>('/customer/plans'),
  createPlan: (payload: {
    partnerId: string;
    addressId: string;
    planType: PlanType;
    mealSlot: MealSlotCode;
    startDate?: string;
    notes?: string;
  }) => apiFetch<MealPlan>('/customer/plans', { method: 'POST', body: JSON.stringify(payload) }),
  skipPlanDay: (id: string, date: string) =>
    apiFetch<MealPlan>(`/customer/plans/${id}/skip`, { method: 'POST', body: JSON.stringify({ date }) }),
  unskipPlanDay: (id: string, date: string) =>
    apiFetch<MealPlan>(`/customer/plans/${id}/unskip`, { method: 'POST', body: JSON.stringify({ date }) }),
  pausePlan: (id: string) => apiFetch<MealPlan>(`/customer/plans/${id}/pause`, { method: 'POST' }),
  resumePlan: (id: string) => apiFetch<MealPlan>(`/customer/plans/${id}/resume`, { method: 'POST' }),
  cancelPlan: (id: string, reason?: string) =>
    apiFetch<{ refundPaise: number }>(`/customer/plans/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  getContent: () => apiFetch<CustomerContent>('/customer/content'),
  getTickets: () => apiFetch<SupportTicket[]>('/customer/support/tickets'),
  createTicket: (payload: { subject: string; body: string; orderId?: string }) =>
    apiFetch<SupportTicket>('/customer/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

// Payments

/** The link the payment page opens when it is done; `+native-intent` keeps the router off it. */
export const PAYMENT_RETURN_PATH = 'payment-result';

/**
 * - paid: the kitchen has the order.
 * - failed: the payment was declined; the customer can try again.
 * - cancelled: the customer closed the payment page without paying.
 * - processing: the bank hasn't confirmed yet; it shows up in My orders once it does.
 * - closed: the order can't be paid any more (e.g. it expired); place it again.
 */
export type PaymentOutcome = 'paid' | 'failed' | 'cancelled' | 'processing' | 'closed';

const PAID_STATUSES: OrderStatus[] = ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery', 'delivered'];

/**
 * Opens the payment page for an unpaid order in an in-app browser and returns what the API
 * recorded. The page's own "success" is never trusted: the API checks the gateway's signature.
 */
export async function payForOrder(orderId: string): Promise<PaymentOutcome> {
  if (Platform.OS === 'web') throw new ApiError('Online payment works in the MealMate app.');
  const returnUrl = Linking.createURL(PAYMENT_RETURN_PATH);
  const { checkoutPath } = await CustomerService.startPayment(orderId, returnUrl);
  const result = await WebBrowser.openAuthSessionAsync(`${API_BASE_URL}${checkoutPath}`, returnUrl, {
    // No "wants to use … to sign in" prompt on iOS, and no cookies kept from the payment.
    preferEphemeralSession: true,
  });
  const { orderStatus, paymentStatus } = await CustomerService.getPayment(orderId);
  if (PAID_STATUSES.includes(orderStatus)) return 'paid';
  if (orderStatus === 'cancelled') return 'closed';
  if (paymentStatus === 'failed') return 'failed';
  // The page said it worked but the API hasn't seen it yet (e.g. a UPI app still confirming).
  if (result.type === 'success' && result.url.includes('status=success')) return 'processing';
  return 'cancelled';
}

/** Opens the payment page for an unpaid meal plan, like `payForOrder`. 'paid' means the plan has started. */
export async function payForPlan(planId: string): Promise<PaymentOutcome> {
  if (Platform.OS === 'web') throw new ApiError('Online payment works in the MealMate app.');
  const returnUrl = Linking.createURL(PAYMENT_RETURN_PATH);
  const { checkoutPath } = await apiFetch<{ checkoutPath: string }>(`/customer/plans/${planId}/pay`, {
    method: 'POST',
    body: JSON.stringify({ returnUrl }),
  });
  const result = await WebBrowser.openAuthSessionAsync(`${API_BASE_URL}${checkoutPath}`, returnUrl, {
    preferEphemeralSession: true,
  });
  const { planStatus, paymentStatus } = await apiFetch<{ planStatus: MealPlan['status']; paymentStatus: PaymentStatus | null }>(
    `/customer/plans/${planId}/payment`,
  );
  if (paymentStatus === 'succeeded' || planStatus === 'active') return 'paid';
  if (planStatus !== 'pending_payment') return 'closed';
  if (paymentStatus === 'failed') return 'failed';
  if (result.type === 'success' && result.url.includes('status=success')) return 'processing';
  return 'cancelled';
}
