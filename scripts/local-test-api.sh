#!/bin/bash
# Runs the API on this laptop for the test apps (APP_VARIANT=test builds, see scripts/build-android.sh).
# It uses the local mealmate_test database and keeps files on this disk, never the production
# database or buckets that apps/api/.env points at. Phones on the same Wi-Fi reach it on port 4000.
# Usage: scripts/local-test-api.sh          (runs in this terminal)
#        scripts/local-test-api.sh --detach (keeps running after the terminal closes; log below)
set -euo pipefail
cd "$(dirname "$0")/../apps/api"

db=postgresql://$(whoami)@localhost:5432/mealmate_test
log=$HOME/Library/Logs/mealmate-local-test-api.log

if lsof -nP -iTCP:4000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Something is already running on port 4000." >&2
  exit 1
fi

# Filling a new dish from its photo: GEMINI_API_KEY=... in .env.gemini.local (free tier), or the
# Neon AI Gateway: `neon env pull --file .env.ai-gateway.local -s ai-gateway`.
for f in .env.gemini.local .env.ai-gateway.local; do
  if [ -f "$f" ]; then set -a; . "./$f"; set +a; fi
done
# Email for sign-up and password-reset codes: only the SMTP settings from the production file.
# Read with dotenv, as the API reads its files (quotes, spaces in an app password).
if [ -f .env.production.local ]; then
  eval "$(node -e '
    const env = require("dotenv").parse(require("fs").readFileSync(".env.production.local"));
    for (const [k, v] of Object.entries(env))
      if (/^(SMTP_[A-Z]+|MAIL_FROM)$/.test(k)) console.log(`export ${k}=` + "\x27" + v.replaceAll("\x27", "\x27\\\x27\x27") + "\x27");
  ')"
fi
# The variables set here win over apps/api/.env.
export NODE_ENV=development PORT=4000 DATABASE_URL=$db DATABASE_URL_UNPOOLED=$db AWS_ENDPOINT_URL_S3=

if ! psql -h localhost -d mealmate_test -Atc 'select 1' >/dev/null 2>&1; then
  createdb -h localhost mealmate_test
  echo "Created mealmate_test. Add test accounts with:"
  echo "  ADMIN_BOOTSTRAP_EMAIL=admin@mealmate.local ADMIN_BOOTSTRAP_PASSWORD=... DEMO_PASSWORD=... \\"
  echo "  DATABASE_URL=$db DATABASE_URL_UNPOOLED=$db AWS_ENDPOINT_URL_S3= npx tsx prisma/seed.ts"
fi
npx prisma migrate deploy >/dev/null 2>&1 || { echo "Migrating mealmate_test failed:" >&2; npx prisma migrate deploy; exit 1; }

# Test apps are built for http://localhost:4000/v1 and reach this laptop over USB (adb reverse).
../../scripts/keep-phone-tunnel.sh --detach
echo "API for test apps: http://localhost:4000/v1 over USB (or http://$(ipconfig getifaddr en0 || echo '<laptop IP>'):4000/v1 on Wi-Fi)"
if [ "${1:-}" = "--detach" ]; then
  nohup npx tsx src/index.ts >"$log" 2>&1 &
  echo "Running in the background (pid $!). Log: $log"
else
  exec npx tsx src/index.ts
fi
