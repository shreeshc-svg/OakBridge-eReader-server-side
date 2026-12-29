-- Let another Oakbridge system (oakbridge.in) issue access codes over the API.
--
-- partner_keys holds hashed API keys, one row per calling system, so a key can
-- be switched off without a deploy.
--
-- access_codes.order_ref ties a code to the order that paid for it. The unique
-- index is the idempotency guard: a retried or duplicated webhook returns the
-- code that already exists instead of minting a second one.
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS "partner_keys" (
     "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
     "name" varchar(80) NOT NULL,
     "key_prefix" varchar(12) NOT NULL,
     "key_hash" varchar(255) NOT NULL,
     "is_active" boolean DEFAULT true NOT NULL,
     "last_used_at" timestamp,
     "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_keys_prefix_unique"
     ON "partner_keys" ("key_prefix");

ALTER TABLE "access_codes"
     ADD COLUMN IF NOT EXISTS "order_ref" varchar(120);

CREATE UNIQUE INDEX IF NOT EXISTS "access_codes_order_ref_unique"
     ON "access_codes" ("order_ref")
     WHERE "order_ref" IS NOT NULL;
