import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type RoleName = 'customer' | 'kitchen_partner' | 'admin';

export type MenuItem = {
  id: string;
  menuId: string;
  name: string;
  description: string | null;
  pricePaise: number;
  isVeg: boolean;
  allergens: string | null;
  dailyCapacity: number | null;
  isAvailable: boolean;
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

export type Kitchen = {
  id: string;
  businessName: string;
  menus: Menu[];
  distanceMeters: number;
  offersDelivery: boolean;
  offersPickup: boolean;
};

export type KitchenSearch = {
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
  quantity: number;
};

export type Order = {
  id: string;
  status:
    | 'placed'
    | 'accepted'
    | 'preparing'
    | 'ready'
    | 'out_for_delivery'
    | 'delivered'
    | 'cancelled';
  fulfillment: Fulfillment;
  distanceMeters: number | null;
  subtotalPaise: number;
  deliveryFeePaise: number;
  platformFeePaise: number;
  totalPaise: number;
  deliveryDate: string;
  createdAt: string;
  items: OrderItem[];
  mealSlot?: MealSlot;
  address?: CustomerAddress;
  partner?: {
    id: string;
    businessName: string;
    contactPhone: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
  };
};

export type Subscription = {
  id: string;
  partnerId: string;
  status: 'active' | 'pending_payment' | 'paused' | 'cancelled' | 'expired';
  mealsTotal: number;
  mealsRemaining: number;
  pricePaise: number;
  startDate: string;
  endDate: string | null;
  createdAt: string;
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

export function getCartTotalPaise(): number {
  return cart.reduce((acc, c) => acc + c.item.pricePaise * c.quantity, 0);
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

export const signUp = (input: { fullName: string; email: string; phone: string; password: string }) =>
  startSession('/auth/customer/signup', input);

export function signOut() {
  clearCart();
  setToken(null);
}

/** Device GPS position, or null if location access is denied or no fix is available. */
export async function devicePoint(): Promise<Point | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  try {
    const { coords } = await Location.getCurrentPositionAsync();
    return { latitude: coords.latitude, longitude: coords.longitude };
  } catch {
    // Location services off or no fix yet: callers show their own message, not the native error chain.
    return null;
  }
}

/** Map pin of a saved address; addresses saved before pins existed have none. */
export function addressPoint(address?: CustomerAddress): Point | null {
  return address?.latitude != null && address.longitude != null
    ? { latitude: address.latitude, longitude: address.longitude }
    : null;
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
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    // Expired session or deleted account: return to the sign-in screen.
    if (response.status === 401 && currentToken) signOut();
    const errorMsg = data?.error || `Request failed with status ${response.status}`;
    throw new Error(errorMsg);
  }

  return data as T;
}

// API Services
export const CustomerService = {
  getMe: () => apiFetch<Me>('/auth/me'),
  deleteAccount: () => apiFetch<{ success: true }>('/customer/account', { method: 'DELETE' }),
  getMealSlots: () => apiFetch<MealSlot[]>('/customer/meal-slots'),
  getKitchens: ({ latitude, longitude }: Point) =>
    apiFetch<KitchenSearch>(`/customer/kitchens?lat=${latitude}&lng=${longitude}`),
  getAddresses: () => apiFetch<CustomerAddress[]>('/customer/addresses'),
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
    apiFetch<CustomerAddress>('/customer/addresses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getOrders: () => apiFetch<Order[]>('/customer/orders'),
  getOrderDetails: (id: string) => apiFetch<Order>(`/customer/orders/${id}`),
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
  getSubscriptions: () => apiFetch<Subscription[]>('/customer/subscriptions'),
  createSubscription: (payload: {
    partnerId: string;
    addressId: string;
    mealSlotId: string;
    planType: 'weekly' | 'monthly';
    startDate: string;
  }) =>
    apiFetch<Subscription>('/customer/subscriptions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getContent: () => apiFetch<CustomerContent>('/customer/content'),
  getTickets: () => apiFetch<SupportTicket[]>('/customer/support/tickets'),
  createTicket: (payload: { subject: string; body: string; orderId?: string }) =>
    apiFetch<SupportTicket>('/customer/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
