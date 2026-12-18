# MealMate NCR

Daily tiffin marketplace for a bounded NCR pilot.

## Stack

- **Admin + web:** Next.js (`apps/web`)
- **API:** Node.js + Express + Prisma + PostgreSQL (`apps/api`)
- **Mobile:** Expo — customer app (`apps/mobile`), kitchen partner app (`apps/partner`)
- **Shared mobile UI:** `packages/ui` (`@mealmate/ui`) — theme tokens, components, motion helpers (Reanimated) and the bottom-sheet dialog used by both apps

## Admin panel (Phase 1 + ops polish)

Screens: login, dashboard, partners, customers, menus, orders, deliveries, refunds, payments, service config, support, app content, audit log, employees.

Super admins (the `admin` role) add staff under **Employees** and tick the sections each one can use. An employee signs in to the same panel and sees only those sections; the API checks the section on every request, so a change applies to their next click. Deactivating an employee or setting a new password signs them out everywhere. Only super admins can manage employees.

See also `docs/DEPLOYMENT.md` for staging/production hardening checklist.

Security baseline:

- Admin-only JWT (`audience: mealmate-admin`)
- HttpOnly session cookie on the web BFF (token not in `localStorage`)
- Argon2id passwords
- Rate-limited login
- Server-side role and section checks on every `/v1/admin/*` route
- Audited partner/menu/config/support changes
- Pagination caps; no bulk export

## Local setup

### 1. PostgreSQL

```bash
brew install postgresql@16
brew services start postgresql@16
createuser -s mealmate || true
createdb mealmate -O mealmate || createdb mealmate
psql -d mealmate -c "ALTER USER mealmate WITH PASSWORD 'mealmate';" || true
```

Or any Postgres instance — set `DATABASE_URL` accordingly.

### 2. Environment

```bash
cp .env.example apps/api/.env
# edit JWT_SECRET to a long random value and choose the two passwords
cp .env.example apps/web/.env.local
# keep API_BASE_URL=http://localhost:4000
```

### 3. Install & migrate

```bash
npm install
cd apps/api && npx prisma migrate dev --name init && npm run db:seed
```

Default admin (change after first login in real deploys):

- Email: `admin@mealmate.local`
- Password: value of `ADMIN_BOOTSTRAP_PASSWORD` in `apps/api/.env`

### 4. Run

```bash
# terminal 1
npm run dev:api

# terminal 2
npm run dev:web

# terminal 3 — kitchen partner app on the iOS simulator
npm run dev:partner -- --ios
```

API docs (Swagger): http://localhost:4000/docs. After changing an endpoint, update `apps/api/src/openapi/spec.ts` and run `npm run openapi --workspace=@mealmate/api`.

### Online

The admin panel, the API and its docs run on Neon Functions, next to the database:

- Admin panel: https://br-weathered-forest-bi3y7hkk-admin.compute.c-5.ap-southeast-1.aws.neon.tech
- API: https://br-weathered-forest-bi3y7hkk-api.compute.c-5.ap-southeast-1.aws.neon.tech
- Docs: https://br-weathered-forest-bi3y7hkk-docs.compute.c-5.ap-southeast-1.aws.neon.tech

All of them use real data. To publish changes, run this in `apps/api`:

```bash
npx prisma migrate deploy   # only if the schema changed
npx prisma generate
neon deploy --env .env.production.local --no-env-pull
```

Run the three back to back: a migration can drop something the API that is still online uses. Note that `apps/api/.env` may point at the online database. Prisma migrations use `DATABASE_URL_UNPOOLED`, so when you mean a local database, set both URLs and check the host `npx prisma migrate status` prints first.

`.env.production.local` holds the online secrets and stays off git. Changing `JWT_SECRET` signs everyone out.

### Sign-up and password reset codes (OTP)

Both apps verify a new account with a 6-digit code sent to its email, and email a reset code when someone forgets their password. The email uses the MealMate template in `apps/api/src/lib/code-email.ts`. Add the SMTP settings from `.env.example` to `.env.production.local`, then deploy.

Free setup with Gmail: turn on 2-Step Verification, create an app password, then set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` (the Gmail address), `SMTP_PASS` (the app password) and `MAIL_FROM`.

Without SMTP settings online, codes are off: sign-up needs no code, and a reset request goes to the admin support queue, where an admin calls the registered number and creates a code. On a laptop, codes print in the API log.

### Online payments (Razorpay)

Orders start as `pending_payment`; the customer app opens a payment page and the kitchen only sees the order once the API has verified the payment. On a laptop without Razorpay keys that page is a test checkout (no real money) with Pay and "Simulate a failed payment" buttons.

To take real payments:

1. Create a Razorpay account and copy the API keys (Account & Settings → API Keys). Use the `rzp_test_` keys first.
2. Add a webhook (Account & Settings → Webhooks) for `https://<API URL>/v1/payments/webhooks/razorpay` with the events `payment.captured`, `payment.failed` and `order.paid`, and choose a secret.
3. Put `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in `.env.production.local` (or `apps/api/.env` on a laptop), then deploy.

Without the keys online, the API refuses new orders rather than taking them unpaid. Unpaid orders are cancelled after 30 minutes; a payment that still arrives for a cancelled order goes to the admin refunds queue.

Refunds: when a customer or an admin cancels a paid order, the API refunds whatever is still paid on it through Razorpay straight away (never more than was paid; open refund requests on that payment are closed). Approving a refund request in the admin console sends it the same way. A refund Razorpay doesn't take stays "approved, not sent" under Admin → Refunds, with **Send refund** to try again and **Refunded by hand** for money returned outside Razorpay. Kitchens see who cancelled an order and why, and orders cancelled before payment never reach them.

### Dish photos

Kitchens add a photo when they add a dish, or by tapping the photo square next to a dish on the Menu tab (Choose / Remove). The app opens the phone's photos, crops the photo square and saves it as a 1080 px JPEG of about 200 KB before uploading (`PUT /v1/partner/menu/items/{id}/photo`).

Customers see the photos in the kitchen list, with the Add button on the photo's edge, and in the cart. Admins see them under Menu review and on each kitchen's page, and can remove one with a reason. The kitchen then gets a notification and can upload another.

- Photos are public, so the API removes their metadata first: a phone photo's EXIF data holds where it was taken, and a kitchen's exact location stays private until someone orders. Only the orientation is kept.
- Online, photos go to the public `media` bucket in Neon Object Storage (declared in `apps/api/neon.ts`; `neon deploy` creates it). Apps load them straight from the bucket.
- Every upload gets a new file name, so phones and browsers can keep a copy for a year. A replaced, removed or deleted dish's photo is deleted.
- Without a bucket (no `AWS_ENDPOINT_URL_S3`), photos stay in `apps/api/storage/public` (or `PUBLIC_STORAGE_DIR`) and the API serves them at `/v1/media/…`.

### Push notifications

Both apps get push notifications through Expo's push service:

- Customers: each step of their order (accepted, cooking, ready, out for delivery, delivered), a cancellation by the kitchen or MealMate with the refund, refunds sent later, and support ticket updates.
- Kitchens: new paid orders, cancelled orders ("don't prepare it"), approval or suspension, their menu going live, and a dish photo removed by MealMate.

Tapping one opens the order (customer) or the orders list (kitchen); while the app is open it shows as a banner and refreshes the screen. The apps ask for permission after sign-in and register the phone with `POST /v1/push/devices`; signing out unregisters it. Account → Notifications shows whether they are on.

Push needs an installed build: Expo Go has no push since SDK 53. To make it work for real:

1. In each app folder run `npx eas-cli@latest init` once, which adds `extra.eas.projectId` to `app.json`.
2. iOS: a paid Apple Developer account. Let `eas build` (or `eas credentials`) create the Apple Push Notifications key.
3. Android: a Firebase project with both Android apps (`com.mealmatencr.customer`, `com.mealmatencr.partner`). Put each `google-services.json` in its app and set `android.googleServicesFile` in `app.json`. Upload the FCM V1 service account key with `eas credentials` (Android → Google Service Account → Push Notifications (FCM V1)). Keep that key out of git.
4. Build the apps (`eas build`, or `npx expo run:ios|android` for a development build) and sign in.

To test without real delivery, set `EXPO_PUSH_URL` on the API to a local stand-in for the push service. On the iOS Simulator, `xcrun simctl push <device> com.mealmatencr.customer payload.json` shows a notification in a development build.

Partner app login (seed): `kitchen.demo@mealmate.local` with the `DEMO_PASSWORD` value.

Open http://localhost:3000/login

## Verification honesty

Until you run migrate/seed/dev servers yourself on a live Postgres, DB connectivity is **NOT VERIFIED** in a fresh clone.
