-- On 2026-12-16 the otp_codes migration reached production before the API that replaces
-- password_resets, so the table was put back (empty) for the API still running there.
-- This drops it again, so run it together with the deploy of the new API, not before.
DROP TABLE IF EXISTS "password_resets";
