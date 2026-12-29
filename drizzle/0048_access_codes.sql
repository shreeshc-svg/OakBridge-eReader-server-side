-- Access codes: redeem a specific book into a library at no charge.
--
-- max_uses = 1 is single-use; a higher number is a shared code. One
-- redemption per account is enforced by the unique index below, so a shared
-- code cannot be used twice by the same reader.
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS "access_codes" (
     "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
     "code"        varchar(20) NOT NULL UNIQUE,
     "book_id"     uuid NOT NULL REFERENCES "books"("id") ON DELETE cascade,
     "label"       varchar(160),
     "batch"       varchar(80),
     "max_uses"    integer NOT NULL DEFAULT 1,
     "used_count"  integer NOT NULL DEFAULT 0,
     "expires_at"  timestamp,
     "is_active"   boolean NOT NULL DEFAULT true,
     "created_by"  uuid REFERENCES "users"("id") ON DELETE set null,
     "created_at"  timestamp NOT NULL DEFAULT now(),
     "updated_at"  timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "access_code_redemptions" (
     "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
     "code_id"     uuid NOT NULL REFERENCES "access_codes"("id") ON DELETE cascade,
     "user_id"     uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
     "ip_address"  varchar(45),
     "redeemed_at" timestamp NOT NULL DEFAULT now()
);

-- One redemption per account per code.
CREATE UNIQUE INDEX IF NOT EXISTS "access_code_redemptions_code_user_unique"
     ON "access_code_redemptions" ("code_id", "user_id");

CREATE INDEX IF NOT EXISTS "access_codes_book_idx" ON "access_codes" ("book_id");
CREATE INDEX IF NOT EXISTS "access_codes_batch_idx" ON "access_codes" ("batch");
CREATE INDEX IF NOT EXISTS "access_code_redemptions_code_idx"
     ON "access_code_redemptions" ("code_id");
