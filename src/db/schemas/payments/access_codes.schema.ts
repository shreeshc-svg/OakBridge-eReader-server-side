import {
     boolean,
     integer,
     pgTable,
     timestamp,
     uuid,
     varchar,
} from 'drizzle-orm/pg-core';
import { users } from '../auth/user.schema';
import { books } from '../books/books.schema';

/**
 * Access codes: a code redeems one specific book into a reader's library at
 * no charge and with no payment step. Used for workshops and events where the
 * attendee has already paid elsewhere.
 *
 * max_uses = 1 is a single-use code; a higher number is a shared code (one
 * redemption per account, enforced by the unique index on redemptions).
 */
export const access_codes = pgTable('access_codes', {
     id: uuid('id').primaryKey().defaultRandom(),
     code: varchar('code', { length: 20 }).notNull().unique(),
     book_id: uuid('book_id')
          .notNull()
          .references(() => books.id, { onDelete: 'cascade' }),
     // What this batch was for, e.g. "DPDP Readiness Lab, 5 Feb 2027"
     label: varchar('label', { length: 160 }),
     batch: varchar('batch', { length: 80 }),
     // When set, only the account with this email may redeem the code, so a
     // forwarded code is useless to anyone else. Null = anyone signed in.
     assigned_email: varchar('assigned_email', { length: 255 }),
     // The order on the calling system that paid for this code. Unique, so a
     // repeated webhook returns the same code instead of minting another.
     order_ref: varchar('order_ref', { length: 120 }),
     max_uses: integer('max_uses').notNull().default(1),
     used_count: integer('used_count').notNull().default(0),
     expires_at: timestamp('expires_at'),
     is_active: boolean('is_active').notNull().default(true),
     created_by: uuid('created_by').references(() => users.id, {
          onDelete: 'set null',
     }),
     createdAt: timestamp('created_at').notNull().defaultNow(),
     updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

/** One row per successful redemption: who used a code, and when. */
export const access_code_redemptions = pgTable('access_code_redemptions', {
     id: uuid('id').primaryKey().defaultRandom(),
     code_id: uuid('code_id')
          .notNull()
          .references(() => access_codes.id, { onDelete: 'cascade' }),
     user_id: uuid('user_id')
          .notNull()
          .references(() => users.id, { onDelete: 'cascade' }),
     ip_address: varchar('ip_address', { length: 45 }),
     redeemed_at: timestamp('redeemed_at').notNull().defaultNow(),
});

export const partner_keys = pgTable('partner_keys', {
     id: uuid('id').primaryKey().defaultRandom(),
     name: varchar('name', { length: 80 }).notNull(),
     // First characters of the key, shown in the admin so a key is
     // recognisable without storing it.
     key_prefix: varchar('key_prefix', { length: 12 }).notNull().unique(),
     key_hash: varchar('key_hash', { length: 255 }).notNull(),
     is_active: boolean('is_active').notNull().default(true),
     last_used_at: timestamp('last_used_at'),
     createdAt: timestamp('created_at').notNull().defaultNow(),
});
