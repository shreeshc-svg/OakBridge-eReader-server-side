-- Bind an access code to one email address.
--
-- NULL keeps the existing behaviour (any signed-in account may redeem).
-- When set, only an account whose email matches may redeem the code, so a
-- forwarded code is useless to anyone else.
--
-- Safe to run more than once.

ALTER TABLE "access_codes"
     ADD COLUMN IF NOT EXISTS "assigned_email" varchar(255);

CREATE INDEX IF NOT EXISTS "access_codes_assigned_email_idx"
     ON "access_codes" (lower("assigned_email"));
