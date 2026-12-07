# MealMate NCR

Daily tiffin marketplace for a bounded NCR pilot.

## Stack

- **Admin + web:** Next.js (`apps/web`)
- **API:** Node.js + Express + Prisma + PostgreSQL (`apps/api`)
- **Mobile:** Expo — customer app (`apps/mobile`), kitchen partner app (`apps/partner`)
- **Shared mobile UI:** `packages/ui` (`@mealmate/ui`) — theme tokens, components, motion helpers (Reanimated) and the bottom-sheet dialog used by both apps

## Admin panel (Phase 1 + ops polish)

Screens: login, dashboard, partners, customers, menus, orders, deliveries, refunds, payments, service config, support, audit log.

See also `docs/DEPLOYMENT.md` for staging/production hardening checklist.

Security baseline:

- Admin-only JWT (`audience: mealmate-admin`)
- HttpOnly session cookie on the web BFF (token not in `localStorage`)
- Argon2id passwords
- Rate-limited login
- Server-side role checks on every `/v1/admin/*` route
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

`.env.production.local` holds the online secrets and stays off git. Changing `JWT_SECRET` signs everyone out.

Partner app login (seed): `kitchen.demo@mealmate.local` with the `DEMO_PASSWORD` value.

Open http://localhost:3000/login

## Verification honesty

Until you run migrate/seed/dev servers yourself on a live Postgres, DB connectivity is **NOT VERIFIED** in a fresh clone.
