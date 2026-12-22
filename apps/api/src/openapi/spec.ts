import type { z } from "zod";
import { customerContentSchema } from "../lib/customer-content.js";
import { opsPolicySchema } from "../lib/ops-policy.js";
import * as audit from "../routes/admin/audit.js";
import * as customers from "../routes/admin/customers.js";
import * as deliveries from "../routes/admin/deliveries.js";
import * as employees from "../routes/admin/employees.js";
import * as menus from "../routes/admin/menus.js";
import * as orders from "../routes/admin/orders.js";
import * as partners from "../routes/admin/partners.js";
import * as payments from "../routes/admin/payments.js";
import * as refunds from "../routes/admin/refunds.js";
import * as serviceConfig from "../routes/admin/service-config.js";
import * as support from "../routes/admin/support.js";
import * as auth from "../routes/auth.js";
import * as customer from "../routes/customer/index.js";
import * as customerPlans from "../routes/customer/plans.js";
import * as kitchenMenu from "../routes/partner/menu.js";
import * as kitchenOffers from "../routes/partner/offers.js";
import * as kitchenOrders from "../routes/partner/orders.js";
import * as kitchenProfile from "../routes/partner/profile.js";
import * as kitchenPlans from "../routes/partner/subscriptions.js";
import * as push from "../routes/push.js";
import {
  arr,
  bool,
  date,
  extend,
  fromZod,
  int,
  modelComponents,
  nullable,
  obj,
  page,
  paise,
  pick,
  ref,
  str,
  type Schema,
} from "./schema.js";

type Operation = {
  tag: string;
  summary: string;
  description?: string;
  /** No access token needed. */
  public?: boolean;
  query?: z.ZodType;
  /** Descriptions for path and query parameters. */
  params?: Record<string, string>;
  /** Request body schema and a valid example. */
  body?: [schema: z.ZodType, example: unknown];
  /** Success status; 200 unless given. */
  status?: number;
  response: Schema;
  /** Error codes by status, on top of the ones every endpoint of its kind can return. */
  errors?: Record<number, string>;
  /** Anything that isn't plain JSON in and out. */
  override?: Schema;
};

const ID = "cmexampleid00000000000001";

// --- Shared response shapes -------------------------------------------------

const slotEnum: Schema = { type: "string", enum: ["breakfast", "lunch", "dinner"] };
const planQuote = obj({ planType: str, meals: int, mealPricePaise: paise, totalPaise: paise, savingsPaise: paise });
const kitchenOffer = obj({
  percent: int,
  maxDiscountPaise: nullable(paise),
  minOrderPaise: paise,
  endsAt: nullable(date),
  label: str,
  badge: str,
});
const planSettings = obj({
  offersPlans: bool,
  planMealPricePaise: paise,
  planThali: nullable(str),
  planSlots: arr(slotEnum),
  limits: obj({ minPaise: paise, maxPaise: paise }),
  options: arr(planQuote),
});
const mealPlan = obj({
  id: str,
  status: str,
  planType: str,
  mealSlot: slotEnum,
  slotName: str,
  mealsTotal: int,
  mealsRemaining: int,
  mealsDelivered: int,
  mealsSkipped: int,
  mealPricePaise: paise,
  pricePaise: paise,
  startDate: str,
  endDate: nullable(str),
  notes: nullable(str),
  createdAt: date,
  kitchen: obj({ id: str, businessName: str, contactPhone: nullable(str) }),
  address: nullable(obj({ id: str, pgName: nullable(str), roomFlat: nullable(str), line1: str, landmark: nullable(str) })),
  meals: arr(obj({ id: str, date: str, status: str, changeable: bool, cutoffAt: date })),
  nextMeal: nullable(obj({ id: str, date: str, status: str, changeable: bool, cutoffAt: date })),
  refundablePaise: paise,
});

const success = obj({ success: bool });
/** Whether MealMate runs at a point; see lib/service-areas.ts. */
const areaCheck = obj({
  status: { type: "string", enum: ["open", "paused", "outside", "unrestricted"] },
  serviceable: bool,
  area: nullable(pick("ServiceArea", "id", "name", "kind", "city", "state")),
  message: nullable(str),
});
const AREA_ERRORS = "`AREA_PAUSED`, `AREA_NOT_SERVED`, `KITCHEN_AREA_PAUSED`";
const OTP_SENT = obj({ codeSent: bool, expiresInMinutes: int, resendInSeconds: int });
const RESET_SENT = obj({ success: bool, expiresInMinutes: int, resendInSeconds: int });
const roles = arr(ref("RoleName"));
const session = obj({ accessToken: str, user: obj({ id: str, email: nullable(str), fullName: nullable(str), roles }) });
const partnerBrief = pick("KitchenPartner", "id", "businessName", "status");
const contact = pick("User", "id", "email", "fullName", "phone");
const person = pick("User", "id", "email", "fullName");
/** A dish as the apps get it: its photo's address instead of where the photo is stored. */
const dish = extend(
  pick(
    "MenuItem",
    "id",
    "menuId",
    "name",
    "description",
    "pricePaise",
    "isVeg",
    "allergens",
    "dailyCapacity",
    "isAvailable",
    "createdAt",
    "updatedAt",
  ),
  {
    imageUrl: nullable({
      type: "string",
      format: "uri",
      description: "The dish photo (JPG or PNG), public. A new upload gets a new URL, so it can be cached for good.",
    }),
  },
);
const menuWithItems = extend(ref("Menu"), { items: arr(dish) });
const areas = arr(extend(pick("KitchenPartnerServiceArea", "partnerId", "serviceAreaId"), { serviceArea: ref("ServiceArea") }));
const documentBrief = pick("PartnerDocument", "id", "docType", "originalName", "mimeType", "createdAt");
const slotBrief = nullable(pick("MealSlot", "code", "displayName"));
const nextOrderStatuses = { allowedTransitions: arr(ref("OrderStatus")) };
const sections = arr(ref("AdminPermission"));
const employee = extend(pick("User", "id", "email", "fullName", "phone", "isActive", "createdAt"), {
  permissions: { ...sections, description: "The admin sections this employee can use" },
  lastSignInAt: nullable(date),
});

const customerOrder = {
  items: arr(ref("OrderItem")),
  mealSlot: nullable(ref("MealSlot")),
  address: nullable(ref("CustomerAddress")),
  partner: pick(
    "KitchenPartner",
    "id",
    "businessName",
    "contactPhone",
    "contactEmail",
    "address",
    "latitude",
    "longitude",
    "offersDelivery",
    "offersPickup",
    "isOpen",
  ),
};

const cancellation = obj({
  allowed: bool,
  until: nullable({ ...date, description: "Until when an accepted order can still be cancelled" }),
  refundPaise: paise,
  reason: nullable({ ...str, description: "Why it can't be cancelled, to show as-is" }),
});
const ticket = pick("SupportTicket", "id", "subject", "body", "status", "orderId", "createdAt", "updatedAt");
const deliveryTask = extend(ref("DeliveryTask"), {
  allowedStatuses: arr({ type: "string", enum: ["unassigned", "assigned", "picked_up", "delivered", "failed"] }),
});
const statusTotals = arr(obj({ status: ref("PaymentStatus"), count: int, amountPaise: paise }));

// --- Endpoints --------------------------------------------------------------

export const operations: Record<string, Operation> = {
  "GET /health": {
    tag: "System",
    summary: "Check that the API is running",
    public: true,
    response: obj({ status: str }),
  },

  // Auth
  "POST /v1/auth/login": {
    tag: "Auth",
    summary: "Sign in",
    description:
      "One login for admins, kitchen partners and customers. Send the returned `accessToken` as a Bearer token; it lasts 30 days.",
    public: true,
    body: [auth.loginSchema, { email: "customer@example.com", password: "your-password" }],
    response: extend(session, { partner: nullable(partnerBrief) }),
    errors: {
      401: "`INVALID_CREDENTIALS`",
      403: "`NO_PARTNER_PROFILE`, `ACCOUNT_SUSPENDED`",
      429: "`RATE_LIMITED`: 20 attempts per 15 minutes",
    },
  },
  "POST /v1/auth/customer/signup/otp": {
    tag: "Auth",
    summary: "Email a sign-up OTP (customer)",
    description:
      "Checks the details, then emails a 6-digit OTP to the address. Send it as `code` to `POST /v1/auth/customer/signup`. `codeSent: false` means OTPs are off and no OTP is needed.",
    public: true,
    body: [
      auth.accountSchema,
      { fullName: "Asha Verma", email: "asha@example.com", phone: "+919800000000", password: "at-least-8-characters" },
    ],
    response: OTP_SENT,
    errors: {
      409: "`ACCOUNT_EXISTS`",
      429: "`OTP_COOLDOWN`: an OTP went out under 30 seconds ago, or 10 in the last hour; `RATE_LIMITED`: 20 requests per 15 minutes",
      502: "`OTP_NOT_SENT`",
    },
  },
  "POST /v1/auth/customer/signup": {
    tag: "Auth",
    summary: "Create a customer account",
    description: "Send the `code` that `signup/otp` emailed. It works for 10 minutes and 5 attempts.",
    public: true,
    body: [
      auth.customerSignupSchema,
      {
        fullName: "Asha Verma",
        email: "asha@example.com",
        phone: "+919800000000",
        password: "at-least-8-characters",
        code: "123456",
      },
    ],
    status: 201,
    response: session,
    errors: {
      400: "`OTP_REQUIRED`, `INVALID_OTP`",
      409: "`ACCOUNT_EXISTS`",
      429: "`RATE_LIMITED`: 10 sign-ups per hour",
    },
  },
  "POST /v1/auth/partner/signup/otp": {
    tag: "Auth",
    summary: "Email a sign-up OTP (kitchen partner)",
    description:
      "Same as the customer version, with the kitchen's `businessName`. Send the OTP to `POST /v1/auth/partner/signup`.",
    public: true,
    body: [
      auth.partnerAccountSchema,
      {
        fullName: "Asha Verma",
        businessName: "Asha's Kitchen",
        email: "asha@example.com",
        phone: "+919800000000",
        password: "at-least-8-characters",
      },
    ],
    response: OTP_SENT,
    errors: {
      409: "`ACCOUNT_EXISTS`",
      429: "`OTP_COOLDOWN`, `RATE_LIMITED`: 20 requests per 15 minutes",
      502: "`OTP_NOT_SENT`",
    },
  },
  "POST /v1/auth/partner/signup": {
    tag: "Auth",
    summary: "Create a kitchen partner account",
    description:
      "Send the `code` that `signup/otp` emailed. The kitchen starts as `draft`. Submit it for review with `POST /v1/partner/profile/submit`.",
    public: true,
    body: [
      auth.partnerSignupSchema,
      {
        fullName: "Asha Verma",
        businessName: "Asha's Kitchen",
        email: "asha@example.com",
        phone: "+919800000000",
        password: "at-least-8-characters",
        code: "123456",
      },
    ],
    status: 201,
    response: session,
    errors: {
      400: "`OTP_REQUIRED`, `INVALID_OTP`",
      409: "`ACCOUNT_EXISTS`",
      429: "`RATE_LIMITED`: 10 sign-ups per hour",
    },
  },
  "POST /v1/auth/partner/forgot-password": {
    tag: "Auth",
    summary: "Ask for a password reset OTP (kitchen partner)",
    description:
      "Emails a 6-digit OTP to the account. If it can't be sent, it opens a support ticket and an admin calls the registered number with an OTP. The answer is the same whether or not the email has an account.",
    public: true,
    body: [auth.forgotPasswordSchema, { email: "asha@example.com" }],
    response: RESET_SENT,
    errors: { 429: "`RATE_LIMITED`: 20 attempts per 15 minutes, shared with reset-password" },
  },
  "POST /v1/auth/partner/reset-password": {
    tag: "Auth",
    summary: "Set a new password with a reset OTP (kitchen partner)",
    description:
      "Takes the OTP from the email (10 minutes) or one an admin read out (30 minutes). An OTP works once, for 5 attempts, and only the newest OTP works. Every existing session is signed out.",
    public: true,
    body: [auth.resetPasswordSchema, { email: "asha@example.com", code: "012345", password: "at-least-8-characters" }],
    response: success,
    errors: { 400: "`INVALID_RESET_CODE`", 429: "`RATE_LIMITED`: 20 attempts per 15 minutes, shared with forgot-password" },
  },
  "POST /v1/auth/customer/forgot-password": {
    tag: "Auth",
    summary: "Ask for a password reset OTP (customer)",
    description:
      "Emails a 6-digit OTP to the account. If it can't be sent, it opens a support ticket and an admin calls the registered number with an OTP. The answer is the same whether or not the email has an account.",
    public: true,
    body: [auth.forgotPasswordSchema, { email: "asha@example.com" }],
    response: RESET_SENT,
    errors: { 429: "`RATE_LIMITED`: 20 attempts per 15 minutes, shared with reset-password" },
  },
  "POST /v1/auth/customer/reset-password": {
    tag: "Auth",
    summary: "Set a new password with a reset OTP (customer)",
    description:
      "Takes the OTP from the email (10 minutes) or one an admin read out (30 minutes). An OTP works once, for 5 attempts, and only the newest OTP works. Every existing session is signed out.",
    public: true,
    body: [auth.resetPasswordSchema, { email: "asha@example.com", code: "012345", password: "at-least-8-characters" }],
    response: success,
    errors: { 400: "`INVALID_RESET_CODE`", 429: "`RATE_LIMITED`: 20 attempts per 15 minutes, shared with forgot-password" },
  },
  "GET /v1/auth/me": {
    tag: "Auth",
    summary: "Get the signed-in user",
    response: extend(contact, {
      roles,
      partner: nullable(partnerBrief),
      adminAccess: nullable({
        ...obj({ superAdmin: bool, permissions: sections }),
        description:
          "What the admin panel shows. A super admin has every section; an employee only the ones a super admin gave them. Null for other accounts.",
      }),
    }),
  },
  "POST /v1/push/devices": {
    tag: "Auth",
    summary: "Register this phone for push notifications",
    description:
      "Call after sign-in and on every app launch with the Expo push token from `getExpoPushTokenAsync`. `app` is the app asking: customer accounts get order, refund and support updates; kitchen accounts get new and cancelled orders, approval and menu updates. A token already registered moves to the signed-in account. Tapping a notification opens `data.url` in the app.",
    body: [push.registerSchema, { token: "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", app: "customer", platform: "ios", voiceAlerts: true }],
    status: 201,
    response: success,
    errors: { 403: "`FORBIDDEN`: the account doesn't have that app's role" },
  },
  "DELETE /v1/push/devices": {
    tag: "Auth",
    summary: "Stop push notifications on this phone",
    description: "Call before signing out, while the session still works.",
    body: [push.unregisterSchema, { token: "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]" }],
    response: success,
  },

  // Customer
  "GET /v1/customer/meal-slots": {
    tag: "Customer: kitchens",
    summary: "List active meal slots",
    public: true,
    response: arr(ref("MealSlot")),
  },
  "GET /v1/customer/kitchens": {
    tag: "Customer: kitchens",
    summary: "List open kitchens near a point, nearest first",
    description:
      "Includes published menus. A kitchen's address and phone are shared only after an order is placed. `serviceArea` says whether MealMate runs at the point; when it doesn't, `kitchens` is empty and `serviceArea.message` says why.",
    public: true,
    query: customer.nearbySchema,
    params: { lat: "Latitude", lng: "Longitude" },
    response: obj({
      serviceArea: areaCheck,
      radiusMeters: int,
      deliveryFeePaise: paise,
      platformFeePaise: paise,
      kitchens: arr(
        extend(pick("KitchenPartner", "id", "businessName", "offersDelivery", "offersPickup"), {
          menus: arr(menuWithItems),
          distanceMeters: int,
          plans: nullable(obj({ thali: nullable(str), slots: arr(slotEnum), options: arr(planQuote) })),
          offer: nullable(kitchenOffer),
        }),
      ),
    }),
  },
  "GET /v1/customer/addresses": {
    tag: "Customer: account",
    summary: "List my addresses, default first",
    response: arr(ref("CustomerAddress")),
  },
  "POST /v1/customer/addresses": {
    tag: "Customer: account",
    summary: "Add an address",
    description: "A new address becomes the default unless `isDefault` is false.",
    body: [
      customer.createAddressSchema,
      { label: "PG / Hostel", pgName: "Sunrise PG", roomFlat: "204", line1: "Sector 62", latitude: 28.6271, longitude: 77.3725 },
    ],
    status: 201,
    response: extend(ref("CustomerAddress"), { serviceArea: areaCheck }),
  },
  "DELETE /v1/customer/addresses/{id}": {
    tag: "Customer: account",
    summary: "Delete an address",
    response: success,
  },
  "DELETE /v1/customer/account": {
    tag: "Customer: account",
    summary: "Delete my account",
    description:
      "Cannot be undone. Accounts with past orders, subscriptions, tickets or reviews are deactivated and their personal data erased.",
    response: success,
    errors: { 400: "`ACTIVE_ORDERS`" },
  },
  "GET /v1/customer/orders": {
    tag: "Customer: orders",
    summary: "List my orders, newest first",
    response: arr(extend(ref("Order"), customerOrder)),
  },
  "GET /v1/customer/orders/{id}": {
    tag: "Customer: orders",
    summary: "Get one of my orders with its status history",
    description:
      "Includes the kitchen's contact details, payments with their refunds, and whether the customer can cancel it now (`cancellation`).",
    response: extend(ref("Order"), {
      ...customerOrder,
      statusHistory: arr(ref("OrderStatusHistory")),
      payments: arr(
        extend(pick("Payment", "provider", "providerRef", "status", "amountPaise", "createdAt", "updatedAt"), {
          refunds: arr(pick("Refund", "amountPaise", "status", "createdAt")),
        }),
      ),
      cancellation,
    }),
  },
  "POST /v1/customer/orders": {
    tag: "Customer: orders",
    summary: "Place an order",
    description:
      "Prices and fees are calculated by the API. `deliveryDate` defaults to today. The order starts as `pending_payment`; pay for it with `POST /v1/customer/orders/{id}/pay`. Kitchens only see it once it is paid (`placed`).",
    body: [
      customer.placeOrderSchema,
      {
        partnerId: ID,
        addressId: ID,
        mealSlotId: ID,
        fulfillment: "delivery",
        deliveryDate: "2026-12-05",
        items: [{ menuItemId: ID, quantity: 2 }],
      },
    ],
    status: 201,
    response: extend(ref("Order"), customerOrder),
    errors: {
      400: `\`INVALID_ADDRESS\`, \`KITCHEN_CLOSED\`, \`INVALID_MEAL_SLOT\`, \`OUT_OF_RANGE\`, ${AREA_ERRORS}, \`FULFILLMENT_UNAVAILABLE\`, \`ITEMS_UNAVAILABLE\``,
      404: "`PARTNER_NOT_FOUND`",
      503: "`PAYMENTS_UNAVAILABLE`: no payment gateway is set up",
    },
  },
  "POST /v1/customer/orders/{id}/pay": {
    tag: "Customer: orders",
    summary: "Start paying for an order",
    description:
      "Open `checkoutPath` (after the API base URL, e.g. `http://localhost:4000/v1`) in an in-app browser. When the customer is done, the page goes to `returnUrl` with `status` (`success`, `failed` or `cancelled`) and `orderId` added. That is only a hint: read the result from `GET /v1/customer/orders/{id}/payment`. The link works for 30 minutes; call again to retry. Unpaid orders are cancelled 30 minutes after they are placed.",
    body: [customer.startPaymentSchema, { returnUrl: "mealmate://payment-result" }],
    response: obj({ paymentId: str, provider: { type: "string", enum: ["razorpay", "demo_gateway"] }, checkoutPath: str }),
    errors: {
      400: "`INVALID_RETURN_URL`: only `mealmate://` links (and `mealmate-test://` or `exp://` outside production)",
      409: "`ALREADY_PAID`, `ORDER_NOT_PAYABLE`, `ORDER_EXPIRED`",
      502: "`PAYMENT_GATEWAY_ERROR`",
      503: "`PAYMENTS_UNAVAILABLE`",
    },
  },
  "GET /v1/customer/orders/{id}/payment": {
    tag: "Customer: orders",
    summary: "Check an order's payment",
    description:
      "The source of truth after the payment page closes. If the result hasn't arrived yet, the API asks the gateway first.",
    response: obj({ orderStatus: ref("OrderStatus"), paymentStatus: nullable(ref("PaymentStatus")), totalPaise: paise }),
  },
  "POST /v1/customer/orders/{id}/cancel": {
    tag: "Customer: orders",
    summary: "Cancel an order",
    description:
      "Unpaid orders, orders the kitchen hasn't accepted yet, and accepted orders until the cancellation window before the slot's cut-off closes. Paid orders are refunded in full straight away: `refund.status` is `processed` once the gateway took it, or `approved` if an admin still has to send it.",
    body: [customer.cancelOrderSchema, { reason: "Ordered by mistake" }],
    response: obj({
      success: bool,
      refund: nullable(obj({ amountPaise: paise, status: { type: "string", enum: ["processed", "approved"] } })),
    }),
    errors: { 409: "`ORDER_NOT_CANCELLABLE` (the message says why), `ORDER_CHANGED`" },
  },
  "GET /v1/payments/checkout/{token}": {
    tag: "Payments",
    summary: "Payment page",
    description:
      "The page `checkoutPath` points to, for the in-app browser. Shows Razorpay Checkout, or outside production without Razorpay keys a test page that takes no money. Sends the customer to the return link when the order is already paid or can't be paid.",
    public: true,
    response: {},
    override: {
      responses: {
        200: { description: "HTML page", content: { "text/html": {} } },
        303: { description: "Back to the app's return link" },
        401: { description: "The link has expired (HTML page)", content: { "text/html": {} } },
        404: { description: "Payment not found (HTML page)", content: { "text/html": {} } },
      },
    },
  },
  "POST /v1/payments/callback/{token}": {
    tag: "Payments",
    summary: "Payment result from the payment page",
    description:
      "Razorpay posts `razorpay_payment_id`, `razorpay_order_id` and `razorpay_signature` (or `error[...]` fields) here; the signature is checked before the order is placed. Then the customer goes back to the app.",
    public: true,
    response: {},
    override: {
      requestBody: {
        required: true,
        content: {
          "application/x-www-form-urlencoded": {
            schema: obj({ razorpay_payment_id: str, razorpay_order_id: str, razorpay_signature: str }),
          },
        },
      },
      responses: {
        303: { description: "Back to the app's return link, with `status` and `orderId`" },
        401: { description: "The link has expired (HTML page)", content: { "text/html": {} } },
      },
    },
  },
  "POST /v1/payments/webhooks/razorpay": {
    tag: "Payments",
    summary: "Razorpay webhook",
    description:
      "Set this URL in Razorpay → Webhooks with the events `payment.captured`, `payment.failed` and `order.paid`, and put its secret in `RAZORPAY_WEBHOOK_SECRET`. Signed with `X-Razorpay-Signature`; repeated events are ignored.",
    public: true,
    response: obj({ ok: bool }),
    errors: { 400: "`INVALID_SIGNATURE`", 500: "`WEBHOOK_FAILED`: Razorpay retries" },
  },
  "GET /v1/customer/plans": {
    tag: "Customer: meal plans",
    summary: "List my meal plans, with each day's meal",
    description:
      "`slots` gives each meal's first open day (for a new plan's start date) and when a day's meal can still be skipped. Unpaid plans older than 30 minutes are dropped.",
    response: obj({
      plans: arr(mealPlan),
      slots: arr(obj({ code: slotEnum, displayName: str, firstDate: str, changesUntil: str })),
      maxStartDays: int,
    }),
  },
  "POST /v1/customer/plans": {
    tag: "Customer: meal plans",
    summary: "Choose a meal plan (it starts once paid)",
    description:
      "`weekly` is 7 daily meals at the kitchen's plan price and `monthly` 30 meals, 10% cheaper. Then pay with `POST /v1/customer/plans/{id}/pay`.",
    body: [
      customerPlans.createPlanSchema,
      { partnerId: ID, addressId: ID, planType: "weekly", mealSlot: "lunch", startDate: "2026-12-20" },
    ],
    status: 201,
    response: mealPlan,
    errors: {
      400: `\`OUT_OF_RANGE\`, ${AREA_ERRORS}, \`PLANS_UNAVAILABLE\`, \`INVALID_MEAL_SLOT\`, \`INVALID_START_DATE\`, \`INVALID_ADDRESS\``,
      409: "`PLAN_EXISTS`: a running plan for that meal",
      503: "`PAYMENTS_UNAVAILABLE`",
    },
  },
  "POST /v1/customer/plans/{id}/pay": {
    tag: "Customer: meal plans",
    summary: "Start paying for a plan",
    description: "Open `checkoutPath` on the API in a browser, as for orders.",
    body: [customer.startPaymentSchema, { returnUrl: "mealmate://payment-result" }],
    response: obj({ paymentId: str, provider: str, checkoutPath: str }),
    errors: { 409: "`ALREADY_PAID`, `PLAN_NOT_PAYABLE`" },
  },
  "GET /v1/customer/plans/{id}/payment": {
    tag: "Customer: meal plans",
    summary: "Where a plan's payment stands",
    response: obj({ planStatus: str, paymentStatus: nullable(str) }),
  },
  "POST /v1/customer/plans/{id}/skip": {
    tag: "Customer: meal plans",
    summary: "Skip one day (a day is added at the end)",
    body: [customerPlans.planDaySchema, { date: "2026-12-20" }],
    response: mealPlan,
    errors: { 400: "`PAST_CUTOFF`, `NO_MEAL`, `PLAN_NOT_ACTIVE`" },
  },
  "POST /v1/customer/plans/{id}/unskip": {
    tag: "Customer: meal plans",
    summary: "Bring back a skipped day",
    body: [customerPlans.planDaySchema, { date: "2026-12-20" }],
    response: mealPlan,
    errors: { 400: "`PAST_CUTOFF`, `NOT_SKIPPED`" },
  },
  "POST /v1/customer/plans/{id}/pause": {
    tag: "Customer: meal plans",
    summary: "Pause a plan from the next open day",
    response: mealPlan,
  },
  "POST /v1/customer/plans/{id}/resume": {
    tag: "Customer: meal plans",
    summary: "Resume a paused plan from the next open day",
    response: mealPlan,
  },
  "POST /v1/customer/plans/{id}/cancel": {
    tag: "Customer: meal plans",
    summary: "Cancel a plan",
    description: "Meals not yet cooked are refunded to the original payment method by the support team (a ticket is opened).",
    body: [customerPlans.cancelPlanSchema, { reason: "Moving out of the PG" }],
    response: obj({ refundPaise: paise }),
    errors: { 400: "`PLAN_ENDED`" },
  },
  "GET /v1/customer/subscriptions": {
    tag: "Customer: meal plans",
    summary: "List my meal plans (older app versions)",
    response: arr(ref("Subscription")),
  },
  "POST /v1/customer/subscriptions": {
    tag: "Customer: meal plans",
    summary: "Retired: start a meal plan (older app versions)",
    description: "Always answers 410 `APP_UPDATE_REQUIRED`. Plans are bought with `POST /v1/customer/plans`.",
    body: [
      customer.createSubscriptionSchema,
      { partnerId: ID, addressId: ID, mealSlotId: ID, planType: "weekly", startDate: "2026-12-05" },
    ],
    status: 410,
    response: obj({ error: str, code: str }),
  },
  "GET /v1/customer/content": {
    tag: "Customer: account",
    summary: "Get the food safety, support and cancellation pages",
    public: true,
    response: extend(ref("CustomerContent"), {
      policy: obj({ cancellationCutoffMinutes: int, refundWindowHours: int }),
    }),
  },
  "GET /v1/customer/support/tickets": {
    tag: "Customer: account",
    summary: "List my latest 50 support tickets",
    response: arr(ticket),
  },
  "POST /v1/customer/support/tickets": {
    tag: "Customer: account",
    summary: "Raise a support ticket",
    body: [
      customer.createTicketSchema,
      { subject: "Order arrived late", body: "My lunch order reached one hour after the slot.", orderId: ID },
    ],
    status: 201,
    response: ticket,
    errors: { 404: "`NOT_FOUND`: the order isn't yours", 429: "`TOO_MANY_OPEN_TICKETS`: 5 open tickets at a time" },
  },

  // Kitchen partner
  "GET /v1/partner/dashboard": {
    tag: "Partner: kitchen",
    summary: "Get today's numbers and live order counts",
    response: obj({
      partner: pick("KitchenPartner", "id", "businessName", "status", "rejectionReason", "latitude", "longitude", "isOpen"),
      serviceArea: nullable(areaCheck),
      dishCount: int,
      hasFssai: bool,
      counts: obj({
        needsAcceptance: int,
        cooking: int,
        accepted: int,
        readyForPickup: int,
        outForDelivery: int,
        activeSubscriptions: int,
        todayMealsCount: int,
        todayGrossPaise: paise,
      }),
      ordersBySlot: arr(
        extend(pick("MealSlot", "code", "displayName", "cutoffHour", "cutoffMinute"), { openOrders: int, needsAttention: int }),
      ),
    }),
  },
  "GET /v1/partner/profile": {
    tag: "Partner: kitchen",
    summary: "Get my kitchen profile",
    response: extend(ref("KitchenPartner"), {
      user: contact,
      serviceAreas: areas,
      documents: arr(documentBrief),
      _count: obj({ orders: int, menus: int }),
      serviceArea: nullable(areaCheck),
    }),
  },
  "PATCH /v1/partner/profile": {
    tag: "Partner: kitchen",
    summary: "Update my kitchen profile, or open and close it",
    description: "The address and location are locked once the kitchen is approved.",
    body: [kitchenProfile.updateProfileSchema, { isOpen: true, offersPickup: true }],
    response: extend(ref("KitchenPartner"), { serviceAreas: areas, documents: arr(ref("PartnerDocument")) }),
    errors: { 403: "`LOCATION_LOCKED`" },
  },
  "POST /v1/partner/profile/submit": {
    tag: "Partner: kitchen",
    summary: "Submit my kitchen for review",
    description: "Needs a pinned location, at least one dish and an FSSAI certificate.",
    response: ref("KitchenPartner"),
    errors: { 400: "`INVALID_STATE`, `LOCATION_REQUIRED`, `MENU_REQUIRED`, `DOCUMENT_REQUIRED`" },
  },
  "DELETE /v1/partner/profile": {
    tag: "Partner: kitchen",
    summary: "Delete my account and kitchen",
    description: "Cannot be undone. Kitchens with past orders are deactivated and their personal data erased.",
    response: success,
    errors: { 400: "`ACTIVE_ORDERS`" },
  },
  "POST /v1/partner/documents": {
    tag: "Partner: kitchen",
    summary: "Upload a document",
    description: "PDF, JPG or PNG, up to 5 MB.",
    status: 201,
    response: documentBrief,
    errors: { 400: "`VALIDATION_ERROR`, `INVALID_UPLOAD`" },
    override: {
      requestBody: {
        required: true,
        content: {
          "multipart/form-data": {
            schema: obj({
              docType: { type: "string", enum: ["fssai", "id_proof"] },
              file: { type: "string", format: "binary" },
            }),
          },
        },
      },
    },
  },
  "DELETE /v1/partner/documents/{id}": {
    tag: "Partner: kitchen",
    summary: "Delete a document",
    response: success,
    errors: { 403: "`DOCUMENT_LOCKED`: the kitchen is already approved" },
  },
  "GET /v1/partner/orders": {
    tag: "Partner: orders",
    summary: "List my kitchen's orders, newest first",
    description:
      "Only orders that were paid for. `cancellation` says who cancelled a cancelled order and why; it is null otherwise.",
    query: kitchenOrders.listSchema,
    params: { status: "One or more statuses, comma-separated: `placed,accepted,preparing`" },
    response: page(
      extend(ref("Order"), {
        items: arr(ref("OrderItem")),
        mealSlot: slotBrief,
        address: nullable(
          pick("CustomerAddress", "label", "pgName", "roomFlat", "line1", "landmark", "instructions", "latitude", "longitude"),
        ),
        ...nextOrderStatuses,
        cancellation: nullable(
          obj({ note: nullable({ ...str, description: "Who cancelled it and why" }), createdAt: date }),
        ),
      }),
    ),
  },
  "GET /v1/partner/orders/{id}": {
    tag: "Partner: orders",
    summary: "Get an order with its status history",
    response: extend(ref("Order"), {
      items: arr(ref("OrderItem")),
      mealSlot: nullable(ref("MealSlot")),
      address: nullable(ref("CustomerAddress")),
      statusHistory: arr(ref("OrderStatusHistory")),
      ...nextOrderStatuses,
    }),
  },
  "PATCH /v1/partner/orders/{id}/status": {
    tag: "Partner: orders",
    summary: "Move an order to its next status",
    description: "`allowedTransitions` on the order lists the statuses you can send.",
    body: [kitchenOrders.statusSchema, { status: "accepted" }],
    response: extend(ref("Order"), nextOrderStatuses),
    errors: {
      400: "`INVALID_KITCHEN_TRANSITION`",
      409: "`ORDER_CANCELLED`: the order was cancelled (maybe just now); `ORDER_CHANGED`: it changed meanwhile",
    },
  },
  "GET /v1/partner/subscriptions": {
    tag: "Partner: meal plans",
    summary: "List meal plans bought from my kitchen",
    response: obj({
      summary: obj({ activeCount: int, pausedCount: int, totalRemainingMeals: int }),
      items: arr(extend(ref("Subscription"), { customer: pick("User", "id", "fullName", "phone") })),
    }),
  },
  "GET /v1/partner/subscriptions/deliveries": {
    tag: "Partner: meal plans",
    summary: "Plan meals to cook and deliver on a day, by meal",
    params: { date: "YYYY-MM-DD, today by default" },
    response: obj({
      date: str,
      today: str,
      counts: obj({ toCook: int, delivered: int, skipped: int }),
      slots: arr(
        obj({
          code: slotEnum,
          displayName: str,
          final: bool,
          skipped: int,
          meals: arr(
            obj({
              id: str,
              status: str,
              allowedTransitions: arr(str),
              customer: obj({ fullName: nullable(str), phone: nullable(str) }),
              address: nullable(obj({ pgName: nullable(str), roomFlat: nullable(str), line1: str })),
              notes: nullable(str),
              mealsRemaining: int,
              mealsTotal: int,
            }),
          ),
        }),
      ),
    }),
  },
  "PATCH /v1/partner/subscriptions/meals/{id}": {
    tag: "Partner: meal plans",
    summary: "Mark a plan meal out for delivery, delivered or missed",
    body: [kitchenPlans.updatePlanMealSchema, { status: "delivered" }],
    response: obj({ id: str, status: str }),
    errors: { 400: "`NOT_TODAY`, `INVALID_TRANSITION`", 409: "`CONFLICT`" },
  },
  "GET /v1/partner/subscriptions/settings": {
    tag: "Partner: meal plans",
    summary: "Get my meal plan settings and prices",
    response: planSettings,
  },
  "PUT /v1/partner/subscriptions/settings": {
    tag: "Partner: meal plans",
    summary: "Sell meal plans, and set their price and meals",
    body: [
      kitchenPlans.planSettingsSchema,
      { offersPlans: true, planMealPricePaise: 9900, planThali: "2 sabzi, dal, 4 rotis, rice", planSlots: ["lunch", "dinner"] },
    ],
    response: planSettings,
  },
  "GET /v1/partner/offer": {
    tag: "Partner: menu",
    summary: "Get my kitchen offer and the dishes on offer",
    response: obj({
      offer: nullable(kitchenOffer),
      endedOffer: nullable(obj({ percent: int, maxDiscountPaise: nullable(paise), minOrderPaise: paise, endsAt: nullable(date) })),
      dishOffers: arr(obj({ id: str, name: str, pricePaise: paise, offerPricePaise: paise, isAvailable: bool, savePercent: int })),
      limits: obj({ minPercent: int, maxPercent: int, minCapPaise: paise, maxCapPaise: paise, maxMinOrderPaise: paise, maxDays: int }),
    }),
  },
  "PUT /v1/partner/offer": {
    tag: "Partner: menu",
    summary: "Start or change my kitchen offer",
    description: "A percentage off the food in every order (never the fees), paid for by the kitchen. Customers see it at once.",
    body: [kitchenOffers.kitchenOfferSchema, { percent: 20, maxDiscountPaise: 5000, minOrderPaise: 19900, endsOn: "2026-12-31" }],
    response: obj({ offer: nullable(kitchenOffer) }),
    errors: { 400: "`INVALID_END_DATE`" },
  },
  "DELETE /v1/partner/offer": {
    tag: "Partner: menu",
    summary: "Stop my kitchen offer",
    response: obj({ offer: nullable(kitchenOffer) }),
  },
  "GET /v1/partner/payouts": {
    tag: "Partner: orders",
    summary: "Get earnings, per order and in total",
    response: obj({
      summary: obj({
        totalEligibleOrders: int,
        grossSalesPaise: paise,
        totalDeliveryFeesPaise: paise,
        totalPlatformFeesPaise: paise,
        /** What the kitchen's offers took off its food sales (already out of grossSalesPaise). */
        totalOfferDiscountPaise: paise,
        netPayablePaise: paise,
        payoutStatus: str,
        nextSettlementDate: date,
      }),
      ledger: arr(
        obj({
          orderId: str,
          date,
          status: ref("OrderStatus"),
          itemCount: int,
          grossAmountPaise: paise,
          offerDiscountPaise: paise,
          deliveryFeePaise: paise,
          platformDeductionPaise: paise,
          netEarningsPaise: paise,
        }),
      ),
    }),
  },
  "GET /v1/partner/menu": {
    tag: "Partner: menu",
    summary: "Get my menus with their dishes",
    description: "Creates an unpublished menu the first time.",
    response: arr(menuWithItems),
  },
  "POST /v1/partner/menu/items": {
    tag: "Partner: menu",
    summary: "Add a dish",
    description: "Goes to the kitchen's first menu unless `menuId` is given.",
    body: [kitchenMenu.createItemSchema, { name: "Rajma Chawal", pricePaise: 9900, isVeg: true, dailyCapacity: 40 }],
    status: 201,
    response: dish,
  },
  "PATCH /v1/partner/menu/items/{id}": {
    tag: "Partner: menu",
    summary: "Update a dish",
    body: [kitchenMenu.updateItemSchema, { pricePaise: 10900, isAvailable: false }],
    response: dish,
  },
  "DELETE /v1/partner/menu/items/{id}": {
    tag: "Partner: menu",
    summary: "Delete a dish",
    response: obj({ success: bool, deletedId: str }),
  },
  "POST /v1/partner/menu/items/photo-details": {
    tag: "Partner: menu",
    summary: "Suggest a new dish's details from its photo",
    description:
      "An AI model (Gemini with `GEMINI_API_KEY`, else the Neon AI Gateway) reads the photo and suggests what the partner would otherwise type. Nothing is saved: the app fills the empty fields and the partner checks them. The photo's metadata is removed before it is sent. 30 photos an hour per kitchen.",
    response: obj({
      name: str,
      description: nullable(str),
      isVeg: nullable({ ...bool, description: "Null when the photo doesn't show it" }),
      allergens: nullable({ ...str, description: "Comma-separated, e.g. `Dairy, Gluten`" }),
      pricePaise: nullable({ ...int, description: "A suggested price, ₹1 – ₹2000" }),
    }),
    errors: {
      400: "`INVALID_PHOTO`: not a JPG or PNG, too big, or unreadable",
      422: "`NOT_A_DISH`: the photo doesn't show food",
      429: "`RATE_LIMITED`: 30 photos read this hour",
      502: "`PHOTO_NOT_READ`: the AI service failed or answered nonsense",
      503: "`PHOTO_FILL_UNAVAILABLE`: no AI service is set up, or it refused (no credits, quota used up)",
    },
    override: {
      requestBody: {
        required: true,
        content: { "multipart/form-data": { schema: obj({ photo: { type: "string", format: "binary" } }) } },
      },
    },
  },
  "POST /v1/partner/menu/items/menu-card": {
    tag: "Partner: menu",
    summary: "Read every dish and price from a photo of my menu card",
    description:
      "An AI model (as for dish photos) lists the dishes on a printed, board or handwritten menu, with their prices. Nothing is saved: the partner reviews the list and adds the dishes with `POST /v1/partner/menu/items/bulk`. `alreadyOnMenu` marks names the kitchen already has. 10 menus an hour per kitchen.",
    response: obj({
      dishes: arr(
        obj({
          name: str,
          description: nullable(str),
          pricePaise: nullable({ ...int, description: "As printed; null when the card shows none" }),
          isVeg: nullable(bool),
          section: nullable(str),
          alreadyOnMenu: bool,
        }),
      ),
    }),
    errors: {
      400: "`INVALID_PHOTO`",
      422: "`NOT_A_MENU`, `NO_DISHES`",
      429: "`RATE_LIMITED`: 10 menus read this hour",
      502: "`MENU_NOT_READ`, `PHOTO_NOT_READ`",
      503: "`PHOTO_FILL_UNAVAILABLE`",
    },
    override: {
      requestBody: {
        required: true,
        content: { "multipart/form-data": { schema: obj({ photo: { type: "string", format: "binary" } }) } },
      },
    },
  },
  "POST /v1/partner/menu/items/bulk": {
    tag: "Partner: menu",
    summary: "Add many dishes at once (from a menu card)",
    description: "Dishes whose name is already on the menu are skipped. Photos are added to each dish later.",
    body: [
      kitchenMenu.bulkItemsSchema,
      { items: [{ name: "Rajma Chawal", pricePaise: 9000, isVeg: true }, { name: "Aloo Paratha", pricePaise: 6000, isVeg: true }] },
    ],
    status: 201,
    response: obj({ added: int, skipped: int, items: arr(ref("MenuItem")) }),
  },
  "PUT /v1/partner/menu/items/{id}/photo": {
    tag: "Partner: menu",
    summary: "Upload or replace a dish photo",
    description:
      "JPG or PNG, up to 5 MB; the apps send a 1200 px JPEG. The photo's metadata (EXIF place and time, text) is removed before it is stored, since customers see it before they learn where the kitchen is.",
    response: dish,
    errors: {
      400: "`INVALID_PHOTO`: not a JPG or PNG, too big, or unreadable",
      409: "`PHOTO_CHANGED`: another upload or removal finished first",
    },
    override: {
      requestBody: {
        required: true,
        content: { "multipart/form-data": { schema: obj({ photo: { type: "string", format: "binary" } }) } },
      },
    },
  },
  "DELETE /v1/partner/menu/items/{id}/photo": {
    tag: "Partner: menu",
    summary: "Remove a dish photo",
    response: dish,
    errors: { 409: "`PHOTO_CHANGED`: another upload finished first" },
  },

  // Admin
  "GET /v1/admin/dashboard": {
    tag: "Admin: overview",
    summary: "Get platform totals and chart data",
    response: obj({
      pendingPartners: int,
      approvedPartners: int,
      openOrders: int,
      openTickets: int,
      customers: int,
      menusPendingReview: int,
      refundRequested: int,
      refundApproved: { ...int, description: "Approved refunds the gateway hasn't taken yet" },
      unassignedDeliveries: int,
      ordersBySlot: arr(extend(pick("MealSlot", "code", "displayName"), { openOrders: int })),
      charts: obj({
        ordersByStatus: arr(obj({ status: ref("OrderStatus"), count: int })),
        paymentsByStatus: statusTotals,
      }),
    }),
  },
  "GET /v1/admin/audit": {
    tag: "Admin: overview",
    summary: "List audit log entries, newest first",
    query: audit.listSchema,
    params: { entityType: "For example `order` or `kitchen_partner`" },
    response: page(extend(ref("AuditLog"), { actor: nullable(person) })),
  },
  "GET /v1/admin/employees": {
    tag: "Admin: employees",
    summary: "List employees",
    description: "Super admins only, like every employees endpoint. Newest first.",
    response: arr(employee),
  },
  "POST /v1/admin/employees": {
    tag: "Admin: employees",
    summary: "Add an employee",
    description: "They sign in to the admin panel with this email and password and see only the sections in `permissions`.",
    body: [
      employees.createSchema,
      {
        fullName: "Ravi Kumar",
        email: "ravi@example.com",
        phone: "+919876543210",
        password: "at-least-10-characters",
        permissions: ["orders", "deliveries", "support"],
      },
    ],
    status: 201,
    response: employee,
    errors: { 409: "`ACCOUNT_EXISTS`" },
  },
  "PATCH /v1/admin/employees/{id}": {
    tag: "Admin: employees",
    summary: "Change an employee's details, sections or status",
    description:
      "Send only what changes; `permissions` replaces the whole list. Applies from the employee's next request. `isActive: false` signs them out everywhere and stops sign-in.",
    body: [employees.updateSchema, { permissions: ["orders", "deliveries", "support", "refunds"] }],
    response: employee,
    errors: { 409: "`ACCOUNT_EXISTS`" },
  },
  "POST /v1/admin/employees/{id}/password": {
    tag: "Admin: employees",
    summary: "Set an employee's password",
    description: "Signs them out everywhere. Give them the new password in person.",
    body: [employees.passwordSchema, { password: "a-new-strong-password" }],
    response: success,
  },
  "GET /v1/admin/partners": {
    tag: "Admin: partners",
    summary: "List kitchen partners",
    query: partners.listSchema,
    params: { q: "Search kitchen name, email or phone", status: "`pending` covers submitted and under review" },
    response: page(
      extend(ref("KitchenPartner"), { user: contact, serviceAreas: areas, _count: obj({ menus: int, orders: int }) }),
    ),
  },
  "GET /v1/admin/partners/{id}": {
    tag: "Admin: partners",
    summary: "Get a kitchen with its menus and documents",
    response: extend(ref("KitchenPartner"), {
      user: contact,
      serviceAreas: areas,
      menus: arr(menuWithItems),
      documents: arr(documentBrief),
      serviceRadiusMeters: int,
      nearbyCustomers: nullable(int),
      allowedStatuses: arr(ref("PartnerStatus")),
    }),
  },
  "PATCH /v1/admin/partners/{id}/status": {
    tag: "Admin: partners",
    summary: "Approve, reject, suspend or review a kitchen",
    description: "`rejectionReason` is required when rejecting. `allowedStatuses` on the kitchen lists what you can send.",
    body: [partners.statusSchema, { status: "rejected", rejectionReason: "FSSAI certificate has expired" }],
    response: ref("KitchenPartner"),
    errors: { 400: "`INVALID_TRANSITION`, `LOCATION_REQUIRED`" },
  },
  "POST /v1/admin/partners/{id}/password-reset-code": {
    tag: "Admin: partners",
    summary: "Create a password reset OTP for a kitchen",
    description: "Shown once. Call the registered number and confirm it is the owner before reading it out.",
    status: 201,
    response: obj({ code: str, expiresInMinutes: int }),
    errors: { 400: "`INVALID_STATE`" },
  },
  "POST /v1/admin/partners/{id}/documents/{docId}/access": {
    tag: "Admin: partners",
    summary: "Get a 5-minute link to a partner document",
    response: obj({ token: str, expiresInSeconds: int, viewPath: str }),
  },
  "GET /v1/admin/documents/view": {
    tag: "Admin: partners",
    summary: "Open a partner document",
    description: "Use the `viewPath` from the access endpoint. The admin token is still required.",
    response: {},
    errors: { 400: "`VALIDATION_ERROR`", 401: "The link has expired", 404: "`NOT_FOUND`" },
    override: {
      parameters: [{ name: "token", in: "query", required: true, schema: { type: "string", minLength: 20 } }],
      responses: {
        200: {
          description: "The file",
          content: { "application/pdf": {}, "image/jpeg": {}, "image/png": {} },
        },
      },
    },
  },
  "GET /v1/admin/customers": {
    tag: "Admin: customers",
    summary: "List customers",
    query: customers.listSchema,
    params: { q: "Search name, email or phone" },
    response: page(
      extend(pick("User", "id", "email", "phone", "fullName", "isActive", "createdAt"), {
        _count: obj({ orders: int, addresses: int }),
      }),
    ),
  },
  "POST /v1/admin/customers/{id}/password-reset-code": {
    tag: "Admin: customers",
    summary: "Create a password reset OTP for a customer",
    description: "Shown once. Call the registered number and confirm it is the customer before reading it out.",
    status: 201,
    response: obj({ code: str, expiresInMinutes: int }),
    errors: { 400: "`INVALID_STATE`", 404: "`NOT_FOUND`" },
  },
  "GET /v1/admin/support": {
    tag: "Admin: customers",
    summary: "List support tickets",
    query: support.listSchema,
    response: page(
      extend(ref("SupportTicket"), {
        requester: contact,
        assignee: nullable(person),
        order: nullable(pick("Order", "id", "status")),
      }),
    ),
  },
  "PATCH /v1/admin/support/{id}": {
    tag: "Admin: customers",
    summary: "Update a ticket's status, priority or assignee",
    body: [support.updateSchema, { status: "resolved" }],
    response: ref("SupportTicket"),
  },
  "GET /v1/admin/menus": {
    tag: "Admin: menus",
    summary: "List menus",
    query: menus.listSchema,
    params: { q: "Search menu title or kitchen name" },
    response: page(extend(menuWithItems, { partner: partnerBrief, _count: obj({ items: int }) })),
  },
  "DELETE /v1/admin/menus/items/{itemId}/photo": {
    tag: "Admin: menus",
    summary: "Take down a dish photo",
    description: "The kitchen gets a notification with the reason and can upload a new photo.",
    body: [menus.removePhotoSchema, { reason: "Please show the dish itself." }],
    response: dish,
    errors: { 409: "`PHOTO_CHANGED`: the kitchen changed the photo meanwhile" },
  },
  "PATCH /v1/admin/menus/{id}/publish": {
    tag: "Admin: menus",
    summary: "Publish or unpublish a menu",
    body: [menus.publishSchema, { isPublished: true }],
    response: ref("Menu"),
    errors: { 400: "`INVALID_STATE`: the kitchen isn't approved" },
  },
  "GET /v1/admin/orders": {
    tag: "Admin: orders",
    summary: "List orders, newest first",
    query: orders.listSchema,
    params: { q: "Search order ID, customer email or kitchen name" },
    response: page(
      extend(pick("Order", "id", "status", "totalPaise", "deliveryDate", "createdAt"), {
        customer: contact,
        partner: pick("KitchenPartner", "id", "businessName"),
        mealSlot: slotBrief,
        serviceArea: nullable(pick("ServiceArea", "name", "code")),
      }),
    ),
  },
  "GET /v1/admin/orders/{id}": {
    tag: "Admin: orders",
    summary: "Get an order with its items, history, payments and delivery",
    response: extend(ref("Order"), {
      customer: contact,
      partner: partnerBrief,
      address: nullable(ref("CustomerAddress")),
      mealSlot: nullable(ref("MealSlot")),
      serviceArea: nullable(ref("ServiceArea")),
      items: arr(ref("OrderItem")),
      statusHistory: arr(ref("OrderStatusHistory")),
      payments: arr(
        extend(pick("Payment", "id", "status", "amountPaise", "currency", "provider", "providerRef", "createdAt"), {
          refunds: arr(pick("Refund", "id", "status", "amountPaise", "decisionNote", "createdAt")),
        }),
      ),
      deliveryTask: nullable(ref("DeliveryTask")),
      ...nextOrderStatuses,
    }),
  },
  "PATCH /v1/admin/orders/{id}/status": {
    tag: "Admin: orders",
    summary: "Change an order's status",
    description:
      "`allowedTransitions` on the order lists the statuses you can send. The customer sees `note` on a cancelled order. Cancelling a paid order refunds it in full: `refund.status` is `processed` once the gateway took it, or `approved` if it still has to be sent from the Refunds page.",
    body: [orders.statusSchema, { status: "cancelled", note: "Customer called to cancel" }],
    response: extend(ref("Order"), {
      ...nextOrderStatuses,
      refund: nullable(obj({ amountPaise: paise, status: { type: "string", enum: ["processed", "approved"] } })),
    }),
    errors: { 400: "`INVALID_TRANSITION`", 409: "`ORDER_CHANGED`: the order changed meanwhile" },
  },
  "GET /v1/admin/deliveries": {
    tag: "Admin: orders",
    summary: "List rider deliveries",
    query: deliveries.listSchema,
    params: { q: "Search order ID, rider or kitchen name" },
    response: page(
      extend(deliveryTask, {
        order: extend(pick("Order", "id", "status", "totalPaise", "deliveryDate"), {
          customer: pick("User", "fullName", "phone", "email"),
          partner: pick("KitchenPartner", "businessName"),
          mealSlot: slotBrief,
          address: nullable(pick("CustomerAddress", "line1", "pgName", "roomFlat", "landmark")),
        }),
      }),
    ),
  },
  "POST /v1/admin/deliveries": {
    tag: "Admin: orders",
    summary: "Send a rider for an order",
    description: "For active delivery orders only. Leave `assigneeName` out to assign the rider later.",
    body: [deliveries.createSchema, { orderId: ID, assigneeName: "Ravi" }],
    status: 201,
    response: deliveryTask,
    errors: { 400: "`INVALID_STATE`", 404: "`NOT_FOUND`: no such order", 409: "`CONFLICT`: the order already has a rider task" },
  },
  "PATCH /v1/admin/deliveries/{id}": {
    tag: "Admin: orders",
    summary: "Assign a rider or update a delivery",
    description:
      "`allowedStatuses` on the delivery lists the statuses you can send. Picked up and delivered also move the order forward; `orderStatus` is its new status, or null if it didn't change.",
    body: [deliveries.updateSchema, { status: "delivered", podNote: "Handed to customer" }],
    response: extend(deliveryTask, { orderStatus: nullable(ref("OrderStatus")) }),
    errors: { 400: "`INVALID_TRANSITION`" },
  },
  "GET /v1/admin/payments": {
    tag: "Admin: payments",
    summary: "List payments, with totals by status",
    query: payments.listSchema,
    params: { q: "Search payment ID, provider reference or order ID" },
    response: page(
      extend(ref("Payment"), {
        order: nullable(
          extend(pick("Order", "id", "status", "totalPaise"), { customer: pick("User", "email", "fullName") }),
        ),
        refunds: arr(pick("Refund", "id", "status", "amountPaise")),
      }),
      { summary: statusTotals },
    ),
  },
  "GET /v1/admin/refunds": {
    tag: "Admin: payments",
    summary: "List refund requests",
    query: refunds.listSchema,
    params: { q: "Search refund ID, order ID or reason" },
    response: page(
      extend(ref("Refund"), {
        payment: extend(pick("Payment", "id", "amountPaise", "status", "provider", "providerRef"), {
          order: nullable(extend(pick("Order", "id", "status", "totalPaise"), { customer: person })),
        }),
      }),
    ),
  },
  "PATCH /v1/admin/refunds/{id}/decision": {
    tag: "Admin: payments",
    summary: "Approve, reject or complete a refund",
    description:
      "`decisionNote` is required when rejecting. Approving also sends the money back through the payment gateway when it can; the refund comes back `processed` then, or stays `approved` to send again later. `processed` records a refund made by hand.",
    body: [refunds.decideSchema, { decision: "approved" }],
    response: ref("Refund"),
    errors: {
      400: "`INVALID_STATE`; `REFUND_TOO_LARGE`: it would refund more than the customer paid",
      409: "`REFUND_CHANGED`: someone else decided it meanwhile",
    },
  },
  "POST /v1/admin/refunds/{id}/send": {
    tag: "Admin: payments",
    summary: "Send an approved refund through the payment gateway again",
    response: ref("Refund"),
    errors: {
      400: "`INVALID_STATE`: only approved refunds can be sent",
      404: "`NOT_FOUND`",
      502: "`REFUND_NOT_SENT`: the gateway didn't take it; it stays approved",
    },
  },
  "GET /v1/admin/service-config": {
    tag: "Admin: settings",
    summary: "Get service areas, meal slots and the operations policy",
    description:
      "`restricted` is false while no area has a centre: MealMate then runs everywhere. `blockedKitchens` counts approved kitchens outside every open area.",
    response: obj({
      serviceAreas: arr(extend(ref("ServiceArea"), { kitchenCount: int, orderCount: int })),
      restricted: bool,
      blockedKitchens: int,
      kitchens: arr(obj({ id: str, businessName: str, latitude: { type: "number" }, longitude: { type: "number" }, serviceable: bool })),
      mealSlots: arr(ref("MealSlot")),
      policy: ref("OpsPolicy"),
    }),
  },
  "GET /v1/admin/service-config/check": {
    tag: "Admin: settings",
    summary: "Check whether MealMate runs at a point",
    query: customer.nearbySchema,
    params: { lat: "Latitude", lng: "Longitude" },
    response: areaCheck,
  },
  "POST /v1/admin/service-config/areas": {
    tag: "Admin: settings",
    summary: "Add a city or locality where MealMate runs",
    description:
      "A circle of `radiusMeters` around the centre. Switching a city off (`isActive: false`) pauses every locality inside it; customers there see `pausedMessage`.",
    body: [
      serviceConfig.areaSchema,
      { name: "Noida", code: "noida", kind: "city", state: "Uttar Pradesh", latitude: 28.5355, longitude: 77.391, radiusMeters: 15000 },
    ],
    status: 201,
    response: ref("ServiceArea"),
    errors: { 409: "`AREA_EXISTS`: the code is taken" },
  },
  "PATCH /v1/admin/service-config/areas/{id}": {
    tag: "Admin: settings",
    summary: "Update a service area, or switch it on or off",
    body: [serviceConfig.areaSchema.partial(), { isActive: false, pausedMessage: "Back on Monday!" }],
    response: ref("ServiceArea"),
    errors: { 404: "`NOT_FOUND`", 409: "`AREA_EXISTS`" },
  },
  "DELETE /v1/admin/service-config/areas/{id}": {
    tag: "Admin: settings",
    summary: "Delete a service area with no orders",
    response: success,
    errors: { 404: "`NOT_FOUND`", 409: "`AREA_IN_USE`: it has orders; switch it off instead" },
  },
  "PATCH /v1/admin/service-config/slots/{code}": {
    tag: "Admin: settings",
    summary: "Update a meal slot",
    params: { code: "`breakfast`, `lunch` or `dinner`" },
    body: [serviceConfig.slotUpdateSchema, { cutoffHour: 10, cutoffMinute: 30 }],
    response: ref("MealSlot"),
  },
  "PUT /v1/admin/service-config/policy": {
    tag: "Admin: settings",
    summary: "Update fees, service radius and cancellation rules",
    description: "Fields you leave out keep their value.",
    body: [opsPolicySchema.partial(), { deliveryFeePaise: 500, serviceRadiusMeters: 1000 }],
    response: ref("OpsPolicy"),
  },
  "GET /v1/admin/app-content": {
    tag: "Admin: settings",
    summary: "Get the customer app's info pages",
    response: ref("CustomerContent"),
  },
  "PUT /v1/admin/app-content": {
    tag: "Admin: settings",
    summary: "Replace the customer app's info pages",
    body: [
      customerContentSchema,
      {
        foodSafety: { fssaiLicenseNumber: "", intro: "Every kitchen is reviewed.", points: ["Meals are cooked fresh."] },
        support: { phone: "", whatsapp: "", email: "", hours: "9 AM – 9 PM", note: "Raise a ticket any time." },
        cancellation: { intro: "Plans change.", points: ["Raise a ticket before the cutoff."] },
      },
    ],
    response: ref("CustomerContent"),
  },
};

// --- Document ---------------------------------------------------------------

const INTRO = `API behind the MealMate customer app, kitchen partner app and admin panel.

**Signing in:** call \`POST /v1/auth/login\` and send its \`accessToken\` with each request as \`Authorization: Bearer <accessToken>\`. The same token works for every endpoint your role can use.

**Roles:** \`/v1/admin\` needs a super admin (the \`admin\` role) or an employee. An employee can use only the sections a super admin gave them (\`adminAccess\` in \`GET /v1/auth/me\`); \`/v1/admin/employees\` is for super admins only. \`/v1/partner\` needs a kitchen partner. \`/v1/customer\` needs a customer; admins can use it too, except to delete an account.

**Money** is in paise: 9900 means ₹99. **Dates** are ISO 8601 in UTC.

**Errors** look like \`{ "error": "Order not found", "code": "NOT_FOUND" }\`. Check \`code\` in your app; \`error\` is text you can show people.`;

/** Errors every endpoint of this kind can return, plus its own. */
function errorResponses(path: string, op: Operation): Record<string, Schema> {
  const codes: Record<number, string[]> = {};
  const add = (status: number, text: string) => (codes[status] ??= []).push(text);
  if (op.query || op.body) add(400, "`VALIDATION_ERROR`");
  if (!op.public) add(401, "`UNAUTHENTICATED`");
  if (path.startsWith("/v1/partner/")) add(403, "`FORBIDDEN`, `NO_PARTNER_PROFILE`, `ACCOUNT_SUSPENDED`");
  else if (!op.public && path !== "/v1/auth/me") add(403, "`FORBIDDEN`");
  if (path.includes("{")) add(404, "`NOT_FOUND`");
  for (const [status, text] of Object.entries(op.errors ?? {})) add(Number(status), text);
  return Object.fromEntries(
    Object.entries(codes).map(([status, texts]) => [
      status,
      { description: texts.join(", "), content: { "application/json": { schema: ref("Error") } } },
    ]),
  );
}

function parameters(path: string, op: Operation): Schema[] {
  const query = op.query ? fromZod(op.query) : {};
  const required = (query.required ?? []) as string[];
  return [
    ...[...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: "path", required: true, schema: str })),
    ...Object.entries((query.properties ?? {}) as Record<string, Schema>).map(([name, schema]) => ({
      name,
      in: "query",
      required: required.includes(name),
      schema,
    })),
  ].map((param) => ({ ...param, ...(op.params?.[param.name] ? { description: op.params[param.name] } : {}) }));
}

function build(key: string, op: Operation): [path: string, method: string, operation: Schema] {
  const [method, path] = key.split(" ");
  const { responses, ...override } = (op.override ?? {}) as { responses?: Schema };
  return [
    path,
    method.toLowerCase(),
    {
      tags: [op.tag],
      summary: op.summary,
      ...(op.description ? { description: op.description } : {}),
      ...(op.public ? { security: [] } : {}),
      parameters: parameters(path, op),
      ...(op.body
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: fromZod(op.body[0]), example: op.body[1] } },
            },
          }
        : {}),
      responses: {
        [op.status ?? 200]: { description: "Success", content: { "application/json": { schema: op.response } } },
        ...errorResponses(path, op),
        ...responses,
      },
      ...override,
    },
  ];
}

const paths: Record<string, Schema> = {};
for (const [key, op] of Object.entries(operations)) {
  const [path, method, operation] = build(key, op);
  (paths[path] ??= {})[method] = operation;
}

export const openApiDocument = {
  openapi: "3.1.0",
  info: { title: "MealMate API", version: "1.0.0", description: INTRO },
  servers: [{ url: "http://localhost:4000", description: "Local development" }],
  security: [{ bearerAuth: [] }],
  tags: [...new Set(Object.values(operations).map((op) => op.tag))].map((name) => ({ name })),
  paths,
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Paste the `accessToken` from `POST /v1/auth/login`.",
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error", "code"],
        properties: {
          error: str,
          code: str,
          details: {
            ...arr(obj({ path: str, message: str })),
            description: "Every invalid field; only with VALIDATION_ERROR",
          },
        },
      },
      CustomerContent: fromZod(customerContentSchema),
      OpsPolicy: fromZod(opsPolicySchema),
      ...modelComponents,
    },
  },
};
