# MealMate deployment hardening checklist

The API and admin panel run on Neon Functions (see "Online" in the README). Use this before any staging/production release.

## Environments

- Separate `local`, `staging`, and `production` credentials and databases.
- Never reuse production `JWT_SECRET`, DB passwords, or payment keys in lower envs.
- Commit only `.env.example`. Real `.env` / `.env.local` stay off git.

## Required secrets

| Name | Notes |
|------|--------|
| `DATABASE_URL` | Private network Postgres; TLS where supported |
| `JWT_SECRET` | ≥ 32 random chars; rotate on suspected leak |
| `CORS_ORIGINS` | Exact web origins only |
| `ADMIN_BOOTSTRAP_*` | Seed/bootstrap only; change after first login |
| `PRIVATE_STORAGE_DIR` | Outside public web root |
| `PUBLIC_STORAGE_DIR` | Local only: dish photos when there is no `media` bucket (`AWS_ENDPOINT_URL_S3` unset) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Live keys only in production; without them the API refuses new orders |
| `RAZORPAY_WEBHOOK_SECRET` | Webhook `/v1/payments/webhooks/razorpay`: `payment.captured`, `payment.failed`, `order.paid` |
| `EXPO_ACCESS_TOKEN` | Optional: only once "Enhanced security for push notifications" is on in the Expo dashboard |

## Release gates

- [ ] Protected `/v1/admin/*` requires admin role (`PASS` with automated tests)
- [ ] No secrets in client bundles / Flutter assets
- [ ] Dependency audit reviewed (`npm audit`)
- [ ] DB backups configured and restore-tested
- [ ] Rollback plan documented for migrations
- [ ] `prisma migrate deploy` run right before `neon deploy`, never on its own (a migration can drop what the live API uses)
- [ ] `media` bucket exists (public read) for dish photos
- [ ] TLS enabled end-to-end
- [ ] Rate limits active on login
- [ ] Document signed URLs expire (5m) and are audited

## Not yet production-complete

- Admin MFA and phone OTP
- Live payment gateway webhooks

## Honest status labels

Record verification as `PASS` / `FAIL` / `NOT RUN` / `NOT VERIFIED`. Do not call the system unhackable.
