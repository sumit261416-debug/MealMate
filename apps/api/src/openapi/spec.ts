import type { z } from "zod";
import { customerContentSchema } from "../lib/customer-content.js";
import { opsPolicySchema } from "../lib/ops-policy.js";
import * as audit from "../routes/admin/audit.js";
import * as customers from "../routes/admin/customers.js";
import * as deliveries from "../routes/admin/deliveries.js";
import * as menus from "../routes/admin/menus.js";
import * as orders from "../routes/admin/orders.js";
import * as partners from "../routes/admin/partners.js";
import * as payments from "../routes/admin/payments.js";
import * as refunds from "../routes/admin/refunds.js";
import * as serviceConfig from "../routes/admin/service-config.js";
import * as support from "../routes/admin/support.js";
import * as auth from "../routes/auth.js";
import * as customer from "../routes/customer/index.js";
import * as kitchenMenu from "../routes/partner/menu.js";
import * as kitchenOrders from "../routes/partner/orders.js";
import * as kitchenProfile from "../routes/partner/profile.js";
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

const success = obj({ success: bool });
const roles = arr(ref("RoleName"));
const session = obj({ accessToken: str, user: obj({ id: str, email: nullable(str), fullName: nullable(str), roles }) });
const partnerBrief = pick("KitchenPartner", "id", "businessName", "status");
const contact = pick("User", "id", "email", "fullName", "phone");
const person = pick("User", "id", "email", "fullName");
const menuWithItems = extend(ref("Menu"), { items: arr(ref("MenuItem")) });
const areas = arr(extend(pick("KitchenPartnerServiceArea", "partnerId", "serviceAreaId"), { serviceArea: ref("ServiceArea") }));
const documentBrief = pick("PartnerDocument", "id", "docType", "originalName", "mimeType", "createdAt");
const slotBrief = nullable(pick("MealSlot", "code", "displayName"));
const nextOrderStatuses = { allowedTransitions: arr(ref("OrderStatus")) };

const customerOrder = {
  items: arr(ref("OrderItem")),
  mealSlot: nullable(ref("MealSlot")),
  address: nullable(ref("CustomerAddress")),
  partner: pick("KitchenPartner", "id", "businessName", "contactPhone", "address", "latitude", "longitude"),
};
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
  "POST /v1/auth/customer/signup": {
    tag: "Auth",
    summary: "Create a customer account",
    public: true,
    body: [
      auth.accountSchema,
      { fullName: "Asha Verma", email: "asha@example.com", phone: "+919800000000", password: "at-least-8-characters" },
    ],
    status: 201,
    response: session,
    errors: { 409: "`ACCOUNT_EXISTS`", 429: "`RATE_LIMITED`: 10 sign-ups per hour" },
  },
  "POST /v1/auth/partner/signup": {
    tag: "Auth",
    summary: "Create a kitchen partner account",
    description: "The kitchen starts as `draft`. Submit it for review with `POST /v1/partner/profile/submit`.",
    public: true,
    body: [
      auth.partnerSignupSchema,
      {
        fullName: "Asha Verma",
        businessName: "Asha's Kitchen",
        email: "asha@example.com",
        phone: "+919800000000",
        password: "at-least-8-characters",
      },
    ],
    status: 201,
    response: session,
    errors: { 409: "`ACCOUNT_EXISTS`", 429: "`RATE_LIMITED`: 10 sign-ups per hour" },
  },
  "POST /v1/auth/partner/forgot-password": {
    tag: "Auth",
    summary: "Ask for a password reset code (kitchen partner)",
    description:
      "Opens a support ticket; an admin then calls the registered number with a code. The answer is the same whether or not the email has an account.",
    public: true,
    body: [auth.forgotPasswordSchema, { email: "asha@example.com" }],
    response: success,
    errors: { 429: "`RATE_LIMITED`: 20 attempts per 15 minutes, shared with reset-password" },
  },
  "POST /v1/auth/partner/reset-password": {
    tag: "Auth",
    summary: "Set a new password with a reset code (kitchen partner)",
    description: "A code works once, for 30 minutes and 5 attempts. Every existing session is signed out.",
    public: true,
    body: [auth.resetPasswordSchema, { email: "asha@example.com", code: "01234567", password: "at-least-8-characters" }],
    response: success,
    errors: { 400: "`INVALID_RESET_CODE`", 429: "`RATE_LIMITED`: 20 attempts per 15 minutes, shared with forgot-password" },
  },
  "GET /v1/auth/me": {
    tag: "Auth",
    summary: "Get the signed-in user",
    response: extend(contact, { roles, partner: nullable(partnerBrief) }),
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
    description: "Includes published menus. A kitchen's address and phone are shared only after an order is placed.",
    public: true,
    query: customer.nearbySchema,
    params: { lat: "Latitude", lng: "Longitude" },
    response: obj({
      radiusMeters: int,
      deliveryFeePaise: paise,
      platformFeePaise: paise,
      kitchens: arr(
        extend(pick("KitchenPartner", "id", "businessName", "offersDelivery", "offersPickup"), {
          menus: arr(menuWithItems),
          distanceMeters: int,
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
    response: ref("CustomerAddress"),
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
    response: extend(ref("Order"), { ...customerOrder, statusHistory: arr(ref("OrderStatusHistory")) }),
  },
  "POST /v1/customer/orders": {
    tag: "Customer: orders",
    summary: "Place an order",
    description: "Prices and fees are calculated by the API. `deliveryDate` defaults to today.",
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
      400: "`INVALID_ADDRESS`, `KITCHEN_CLOSED`, `INVALID_MEAL_SLOT`, `OUT_OF_RANGE`, `FULFILLMENT_UNAVAILABLE`, `ITEMS_UNAVAILABLE`",
      404: "`PARTNER_NOT_FOUND`",
    },
  },
  "GET /v1/customer/subscriptions": {
    tag: "Customer: orders",
    summary: "List my meal plans",
    response: arr(ref("Subscription")),
  },
  "POST /v1/customer/subscriptions": {
    tag: "Customer: orders",
    summary: "Start a meal plan",
    description: "`weekly` is 7 meals and `monthly` is 30, at ₹99 a meal.",
    body: [
      customer.createSubscriptionSchema,
      { partnerId: ID, addressId: ID, mealSlotId: ID, planType: "weekly", startDate: "2026-12-05" },
    ],
    status: 201,
    response: ref("Subscription"),
    errors: { 404: "`PARTNER_NOT_FOUND`" },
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
    errors: { 400: "`INVALID_KITCHEN_TRANSITION`" },
  },
  "GET /v1/partner/subscriptions": {
    tag: "Partner: orders",
    summary: "List meal plans bought from my kitchen",
    response: obj({
      summary: obj({ activeCount: int, pausedCount: int, totalRemainingMeals: int }),
      items: arr(extend(ref("Subscription"), { customer: pick("User", "id", "fullName", "phone") })),
    }),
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
    response: ref("MenuItem"),
  },
  "PATCH /v1/partner/menu/items/{id}": {
    tag: "Partner: menu",
    summary: "Update a dish",
    body: [kitchenMenu.updateItemSchema, { pricePaise: 10900, isAvailable: false }],
    response: ref("MenuItem"),
  },
  "DELETE /v1/partner/menu/items/{id}": {
    tag: "Partner: menu",
    summary: "Delete a dish",
    response: obj({ success: bool, deletedId: str }),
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
    summary: "Create a password reset code for a kitchen",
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
      payments: arr(pick("Payment", "id", "status", "amountPaise", "currency", "provider", "providerRef", "createdAt")),
      deliveryTask: nullable(ref("DeliveryTask")),
      ...nextOrderStatuses,
    }),
  },
  "PATCH /v1/admin/orders/{id}/status": {
    tag: "Admin: orders",
    summary: "Change an order's status",
    description: "`allowedTransitions` on the order lists the statuses you can send.",
    body: [orders.statusSchema, { status: "cancelled", note: "Customer called to cancel" }],
    response: extend(ref("Order"), nextOrderStatuses),
    errors: { 400: "`INVALID_TRANSITION`" },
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
    description: "`decisionNote` is required when rejecting. This records the decision; it does not move money.",
    body: [refunds.decideSchema, { decision: "approved" }],
    response: ref("Refund"),
    errors: { 400: "`INVALID_STATE`" },
  },
  "GET /v1/admin/service-config": {
    tag: "Admin: settings",
    summary: "Get service areas, meal slots and the operations policy",
    response: obj({ serviceAreas: arr(ref("ServiceArea")), mealSlots: arr(ref("MealSlot")), policy: ref("OpsPolicy") }),
  },
  "POST /v1/admin/service-config/areas": {
    tag: "Admin: settings",
    summary: "Add a service area",
    body: [serviceConfig.areaSchema, { name: "Noida Sector 62", code: "noida-62" }],
    status: 201,
    response: ref("ServiceArea"),
  },
  "PATCH /v1/admin/service-config/areas/{id}": {
    tag: "Admin: settings",
    summary: "Update a service area",
    body: [serviceConfig.areaSchema.partial(), { isActive: false }],
    response: ref("ServiceArea"),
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

**Roles:** \`/v1/admin\` needs an admin and \`/v1/partner\` a kitchen partner. \`/v1/customer\` needs a customer; admins can use it too, except to delete an account.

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
