import Constants from 'expo-constants';

// In development the API runs on the same machine as Metro, so reuse Metro's host.
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? `http://${devHost}:4000/v1`;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      // FormData uploads must let fetch set the multipart boundary.
      ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  }).catch(() => {
    // No network, or the server can't be reached: fetch only says "fetch failed".
    throw new ApiError('Can’t reach MealMate right now. Check your internet connection and try again.', 0);
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.error ?? `Request failed (${response.status})`, response.status);
  }
  return data as T;
}

export type OrderStatus =
  | 'draft'
  | 'pending_payment'
  | 'payment_failed'
  | 'placed'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type MealSlotCode = 'breakfast' | 'lunch' | 'dinner';

export type Fulfillment = 'delivery' | 'pickup';

export type Point = { latitude: number; longitude: number };

export type Order = {
  id: string;
  status: OrderStatus;
  fulfillment: Fulfillment;
  distanceMeters: number | null;
  createdAt: string;
  notes: string | null;
  items: { id: string; nameSnapshot: string; quantity: number }[];
  mealSlot: { code: MealSlotCode; displayName: string } | null;
  address: {
    pgName: string | null;
    roomFlat: string | null;
    line1: string;
    landmark: string | null;
    instructions: string | null;
    latitude: number | null;
    longitude: number | null;
  } | null;
  allowedTransitions: OrderStatus[];
  /** Who cancelled a cancelled order and why (null otherwise). */
  cancellation?: { note: string | null; createdAt: string } | null;
};

export type OrderPage = { total: number; items: Order[] };

/** Admins switch MealMate on and off per city and locality. */
export type ServiceAreaCheck = {
  status: 'open' | 'paused' | 'outside' | 'unrestricted';
  serviceable: boolean;
  area: { id: string; name: string; kind: 'city' | 'area'; city: string | null; state: string | null } | null;
  message: string | null;
};

export type Dashboard = {
  partner: {
    businessName: string;
    status: string;
    rejectionReason: string | null;
    latitude: number | null;
    longitude: number | null;
    isOpen: boolean;
  };
  /** Whether customers can order from the kitchen's area (null until its location is set; older APIs leave it out). */
  serviceArea?: ServiceAreaCheck | null;
  dishCount: number;
  hasFssai: boolean;
  counts: {
    needsAcceptance: number;
    accepted: number;
    cooking: number;
    readyForPickup: number;
    outForDelivery: number;
    activeSubscriptions: number;
    /** Plan meals to cook today (older APIs leave it out). */
    planMealsToday?: number;
    todayMealsCount: number;
    todayGrossPaise: number;
  };
  ordersBySlot: { code: MealSlotCode; displayName: string; openOrders: number }[];
};

export type MenuItem = {
  id: string;
  name: string;
  description: string | null;
  pricePaise: number;
  /** A lower price while the dish is on offer (null: no offer). */
  offerPricePaise?: number | null;
  isVeg: boolean;
  allergens: string | null;
  dailyCapacity: number | null;
  isAvailable: boolean;
  /** The dish photo customers see, or null. */
  imageUrl: string | null;
};

export type Menu = { id: string; title: string; isPublished: boolean; items: MenuItem[] };

export type KitchenOffer = {
  percent: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  endsAt: string | null;
  label: string;
  badge: string;
};

/** GET /partner/offer */
export type Offers = {
  offer: KitchenOffer | null;
  endedOffer: Omit<KitchenOffer, 'label' | 'badge'> | null;
  dishOffers: { id: string; name: string; pricePaise: number; offerPricePaise: number; isAvailable: boolean; savePercent: number }[];
  limits: { minPercent: number; maxPercent: number; minCapPaise: number; maxCapPaise: number; maxMinOrderPaise: number; maxDays: number };
};

export type Payouts = {
  summary: {
    totalEligibleOrders: number;
    grossSalesPaise: number;
    totalDeliveryFeesPaise: number;
    totalPlatformFeesPaise: number;
    /** What the kitchen's offers took off its sales (older APIs leave it out). */
    totalOfferDiscountPaise?: number;
    netPayablePaise: number;
    nextSettlementDate: string;
  };
  ledger: {
    orderId: string;
    date: string;
    status: OrderStatus;
    itemCount: number;
    netEarningsPaise: number;
  }[];
};

export type Profile = {
  businessName: string;
  status: string;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  offersDelivery: boolean;
  offersPickup: boolean;
  user: { fullName: string | null; email: string | null; phone: string | null };
  documents: PartnerDocument[];
};

export type DocumentType = 'fssai' | 'id_proof';

export type PartnerDocument = { id: string; docType: DocumentType; originalName: string | null };

export type PlanStatus = 'active' | 'paused' | 'pending_payment' | 'cancelled' | 'expired';
export type PlanMealStatus = 'scheduled' | 'skipped' | 'out_for_delivery' | 'delivered' | 'missed';

export type Subscriptions = {
  summary: { activeCount: number; pausedCount: number; totalRemainingMeals: number };
  items: {
    id: string;
    status: PlanStatus;
    planType: 'weekly' | 'monthly';
    mealSlot: MealSlotCode;
    mealsTotal: number;
    mealsRemaining: number;
    pricePaise: number;
    startDate: string;
    endDate: string | null;
    nextMealDate: string | null;
    notes: string | null;
    customer: { fullName: string | null; phone: string | null };
    address: { pgName: string | null; roomFlat: string | null; line1: string } | null;
  }[];
};

export type PlanDelivery = {
  id: string;
  status: PlanMealStatus;
  allowedTransitions: PlanMealStatus[];
  customer: { fullName: string | null; phone: string | null };
  address: { pgName: string | null; roomFlat: string | null; line1: string; landmark: string | null; instructions: string | null } | null;
  notes: string | null;
  mealsRemaining: number;
  mealsTotal: number;
};

export type PlanDeliveries = {
  date: string;
  today: string;
  counts: { toCook: number; delivered: number; skipped: number };
  slots: { code: MealSlotCode; displayName: string; final: boolean; skipped: number; meals: PlanDelivery[] }[];
};

export type PlanQuote = { planType: 'weekly' | 'monthly'; meals: number; mealPricePaise: number; totalPaise: number; savingsPaise: number };

export type PlanSettings = {
  offersPlans: boolean;
  planMealPricePaise: number;
  planThali: string | null;
  planSlots: MealSlotCode[];
  limits: { minPaise: number; maxPaise: number };
  options: PlanQuote[];
};
