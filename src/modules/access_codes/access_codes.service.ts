import crypto from 'crypto';
import { and, asc, count, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/db';
import {
     access_code_redemptions,
     access_codes,
     books,
     bookshelves,
     users,
} from '../../db/schemas';
import { logActivity } from '../../utils/audit_logger';
import { get_event_book } from './event_books';

/**
 * Access codes.
 *
 * A code unlocks exactly one book, free, with no payment step. Redeeming
 * writes the same bookshelf row a purchase writes, so the book behaves like
 * any owned book and stays in the library.
 */

// No 0/O, 1/I/L — these get mistyped off a printed sheet or a slide.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GROUP = 4;
const GROUPS = 3; // XXXX-XXXX-XXXX = 14 chars, inside the 8–20 rule

const randomGroup = (): string => {
     let out = '';
     const bytes = crypto.randomBytes(GROUP * 2);
     for (let i = 0; out.length < GROUP; i++) {
          // Rejection sampling keeps every character equally likely.
          const b = bytes[i % bytes.length] ^ crypto.randomBytes(1)[0];
          if (b < Math.floor(256 / ALPHABET.length) * ALPHABET.length) {
               out += ALPHABET[b % ALPHABET.length];
          }
     }
     return out;
};

/** e.g. DPDP-7K4M-QX9T when a prefix is given, else XXXX-XXXX-XXXX. */
export const generateCode = (prefix?: string): string => {
     const clean = (prefix || '')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 6);

     const groups: string[] = [];
     if (clean) groups.push(clean);
     while (groups.length < GROUPS) groups.push(randomGroup());

     return groups.join('-').slice(0, 20);
};

export const normaliseEmail = (raw: string): string =>
     String(raw || '').trim().toLowerCase();

/** p****@gmail.com - enough for the right person, useless to anyone else. */
export const maskEmail = (email: string): string => {
     const [name, domain] = String(email || '').split('@');
     if (!domain) return 'the address it was issued to';
     const head = name.slice(0, 1);
     return `${head}${'*'.repeat(Math.max(3, name.length - 1))}@${domain}`;
};

export const normaliseCode = (raw: string): string =>
     String(raw || '').trim().toUpperCase().replace(/\s+/g, '');

export interface CreateCodesInput {
     book_id: string;
     quantity: number;
     max_uses?: number;
     expires_at?: string | null;
     label?: string;
     batch?: string;
     prefix?: string;
     created_by?: string;
     /** One single-use code per address; the code only works for that account. */
     emails?: string[];
}

export const access_codes_service = {
     /** Generate a batch. Collisions are retried, so codes stay unique. */
     async create_codes(input: CreateCodesInput) {
          // One code per address when emails are supplied: quantity and uses
          // follow from the list, so the two cannot disagree.
          const emails = [
               ...new Set(
                    (input.emails || [])
                         .map(normaliseEmail)
                         .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
               ),
          ].slice(0, 500);

          const perEmail = emails.length > 0;
          const quantity = perEmail
               ? emails.length
               : Math.min(500, Math.max(1, Number(input.quantity) || 1));
          const maxUses = perEmail
               ? 1
               : Math.min(10000, Math.max(1, Number(input.max_uses) || 1));

          if (perEmail) {
               const clash = await db
                    .select({ code: access_codes.code, email: access_codes.assigned_email })
                    .from(access_codes)
                    .where(
                         and(
                              eq(access_codes.book_id, input.book_id),
                              inArray(access_codes.assigned_email, emails)
                         )
                    );
               if (clash.length) {
                    throw new Error(
                         `These addresses already have a code for this book: ${clash
                              .map((c) => c.email)
                              .slice(0, 5)
                              .join(', ')}${clash.length > 5 ? ` and ${clash.length - 5} more` : ''}`
                    );
               }
          }

          const [book] = await db
               .select({
                    id: books.id,
                    title: books.title,
                    set_parent_id: books.set_parent_id,
                    access_period_days: books.access_period_days,
               })
               .from(books)
               .where(eq(books.id, input.book_id))
               .limit(1);

          if (!book) throw new Error('Book not found');
          if (book.set_parent_id) {
               throw new Error('Issue codes for the set, not one of its volumes');
          }
          if (book.access_period_days && book.access_period_days > 0) {
               throw new Error(
                    `"${book.title}" has a ${book.access_period_days}-day access period, so a redeemed copy would expire. ` +
                         'Clear the access period on the book before issuing codes for it.'
               );
          }

          const expiresAt = input.expires_at ? new Date(input.expires_at) : null;
          if (expiresAt && Number.isNaN(expiresAt.getTime())) {
               throw new Error('Invalid expiry date');
          }

          const created: { id: string; code: string; assigned_email: string | null }[] = [];

          for (let i = 0; i < quantity; i++) {
               let attempt = 0;
               // Collisions are vanishingly unlikely; retry anyway.
               for (;;) {
                    attempt += 1;
                    const code = generateCode(input.prefix);
                    try {
                         const [row] = await db
                              .insert(access_codes)
                              .values({
                                   code,
                                   book_id: input.book_id,
                                   label: input.label?.slice(0, 160) || null,
                                   batch: input.batch?.slice(0, 80) || null,
                                   max_uses: maxUses,
                                   expires_at: expiresAt,
                                   assigned_email: perEmail ? emails[i] : null,
                                   created_by: input.created_by || null,
                              })
                              .returning({
                                   id: access_codes.id,
                                   code: access_codes.code,
                                   assigned_email: access_codes.assigned_email,
                              });
                         created.push(row);
                         break;
                    } catch (err: any) {
                         if (attempt >= 5) throw err;
                    }
               }
          }

          await logActivity(input.created_by, null, 'ACCESS_CODES_CREATED', {
               bookId: input.book_id,
               bookTitle: book.title,
               quantity: created.length,
               maxUses,
               perEmail,
               batch: input.batch || null,
          });

          return { book: { id: book.id, title: book.title }, codes: created };
     },

     async list_codes(params: {
          book_id?: string;
          batch?: string;
          search?: string;
          status?: 'all' | 'active' | 'used' | 'disabled' | 'expired';
          page?: number;
          limit?: number;
     }) {
          const page = Math.max(1, Number(params.page) || 1);
          const limit = Math.min(500, Math.max(1, Number(params.limit) || 50));

          const where = [];
          if (params.book_id) where.push(eq(access_codes.book_id, params.book_id));
          if (params.batch) where.push(eq(access_codes.batch, params.batch));
          if (params.search) {
               const term = params.search.trim();
               where.push(
                    term.includes('@')
                         ? ilike(access_codes.assigned_email, `%${normaliseEmail(term)}%`)
                         : ilike(access_codes.code, `%${normaliseCode(term)}%`)
               );
          }
          if (params.status === 'disabled') where.push(eq(access_codes.is_active, false));
          if (params.status === 'used') {
               where.push(sql`${access_codes.used_count} >= ${access_codes.max_uses}`);
          }
          if (params.status === 'active') {
               where.push(eq(access_codes.is_active, true));
               where.push(sql`${access_codes.used_count} < ${access_codes.max_uses}`);
               where.push(
                    sql`(${access_codes.expires_at} IS NULL OR ${access_codes.expires_at} > now())`
               );
          }
          if (params.status === 'expired') {
               where.push(sql`${access_codes.expires_at} IS NOT NULL AND ${access_codes.expires_at} <= now()`);
          }

          const condition = where.length ? and(...where) : undefined;

          const rows = await db
               .select({
                    id: access_codes.id,
                    code: access_codes.code,
                    book_id: access_codes.book_id,
                    book_title: books.title,
                    label: access_codes.label,
                    batch: access_codes.batch,
                    assigned_email: access_codes.assigned_email,
                    max_uses: access_codes.max_uses,
                    used_count: access_codes.used_count,
                    expires_at: access_codes.expires_at,
                    is_active: access_codes.is_active,
                    created_at: access_codes.createdAt,
               })
               .from(access_codes)
               .innerJoin(books, eq(books.id, access_codes.book_id))
               .where(condition)
               .orderBy(desc(access_codes.createdAt), asc(access_codes.code))
               .limit(limit)
               .offset((page - 1) * limit);

          const [{ value: total }] = await db
               .select({ value: count() })
               .from(access_codes)
               .where(condition);

          return { codes: rows, total: Number(total), page, limit };
     },

     /** Batches, for the admin filter and for "generate more like this". */
     async list_batches() {
          const rows = await db
               .select({
                    batch: access_codes.batch,
                    book_id: access_codes.book_id,
                    book_title: books.title,
                    codes: count(access_codes.id),
                    redeemed: sql<number>`COALESCE(SUM(${access_codes.used_count}), 0)`,
               })
               .from(access_codes)
               .innerJoin(books, eq(books.id, access_codes.book_id))
               .groupBy(access_codes.batch, access_codes.book_id, books.title)
               .orderBy(desc(sql`MAX(${access_codes.createdAt})`));

          return rows.map((r) => ({
               ...r,
               codes: Number(r.codes),
               redeemed: Number(r.redeemed),
          }));
     },

     async get_code(id: string) {
          const [code] = await db
               .select({
                    id: access_codes.id,
                    code: access_codes.code,
                    book_id: access_codes.book_id,
                    book_title: books.title,
                    label: access_codes.label,
                    batch: access_codes.batch,
                    assigned_email: access_codes.assigned_email,
                    max_uses: access_codes.max_uses,
                    used_count: access_codes.used_count,
                    expires_at: access_codes.expires_at,
                    is_active: access_codes.is_active,
                    created_at: access_codes.createdAt,
               })
               .from(access_codes)
               .innerJoin(books, eq(books.id, access_codes.book_id))
               .where(eq(access_codes.id, id))
               .limit(1);

          if (!code) throw new Error('Code not found');

          const redemptions = await db
               .select({
                    id: access_code_redemptions.id,
                    user_id: access_code_redemptions.user_id,
                    username: users.username,
                    email: users.email,
                    ip_address: access_code_redemptions.ip_address,
                    redeemed_at: access_code_redemptions.redeemed_at,
               })
               .from(access_code_redemptions)
               .innerJoin(users, eq(users.id, access_code_redemptions.user_id))
               .where(eq(access_code_redemptions.code_id, id))
               .orderBy(desc(access_code_redemptions.redeemed_at));

          return { ...code, redemptions };
     },

     async update_code(
          id: string,
          data: {
               is_active?: boolean;
               expires_at?: string | null;
               max_uses?: number;
               label?: string;
               assigned_email?: string | null;
          },
          adminId?: string
     ) {
          const [existing] = await db
               .select({ id: access_codes.id, used_count: access_codes.used_count })
               .from(access_codes)
               .where(eq(access_codes.id, id))
               .limit(1);

          if (!existing) throw new Error('Code not found');

          const update: Record<string, unknown> = { updatedAt: new Date() };

          if (typeof data.is_active === 'boolean') update.is_active = data.is_active;
          if (data.label !== undefined) update.label = data.label?.slice(0, 160) || null;
          if (data.assigned_email !== undefined) {
               update.assigned_email = data.assigned_email
                    ? normaliseEmail(data.assigned_email).slice(0, 255)
                    : null;
          }
          if (data.expires_at !== undefined) {
               update.expires_at = data.expires_at ? new Date(data.expires_at) : null;
          }
          if (data.max_uses !== undefined) {
               const next = Math.min(10000, Math.max(1, Number(data.max_uses)));
               if (next < existing.used_count) {
                    throw new Error(
                         `This code has already been redeemed ${existing.used_count} time(s); the limit cannot go below that`
                    );
               }
               update.max_uses = next;
          }

          const [updated] = await db
               .update(access_codes)
               .set(update as any)
               .where(eq(access_codes.id, id))
               .returning();

          await logActivity(adminId, null, 'ACCESS_CODE_UPDATED', { codeId: id, ...data });
          return updated;
     },

     /** Delete codes. Redeemed ones are kept unless force is set. */
     async delete_codes(ids: string[], adminId?: string, force = false) {
          if (!ids.length) return { deleted: 0, skipped: 0 };

          const rows = await db
               .select({ id: access_codes.id, used_count: access_codes.used_count })
               .from(access_codes)
               .where(inArray(access_codes.id, ids));

          const deletable = force
               ? rows.map((r) => r.id)
               : rows.filter((r) => r.used_count === 0).map((r) => r.id);

          if (deletable.length) {
               await db.delete(access_codes).where(inArray(access_codes.id, deletable));
          }

          await logActivity(adminId, null, 'ACCESS_CODES_DELETED', {
               deleted: deletable.length,
               requested: ids.length,
               force,
          });

          return { deleted: deletable.length, skipped: rows.length - deletable.length };
     },

     /**
      * Redeem a code for a reader. Grants the book permanently and records who
      * used it. Returns the book so the client can send them straight to it.
      */

     /**
      * Issue one code for a paid order on another Oakbridge system.
      *
      * Idempotent on order_ref: a retried or duplicated webhook gets the code
      * that already exists, never a second one. If the same person already
      * holds an unredeemed code for that book under a different order, that
      * code is returned too, so nobody ends up with two.
      */
     async issue_for_order(input: {
          email: string;
          event_key: string;
          order_ref: string;
          partner_name?: string;
          /** Marks the code as a test so it is obvious and deletable in admin. */
          test?: boolean;
     }) {
          const email = normaliseEmail(input.email);
          const orderRef = String(input.order_ref || '').trim().slice(0, 120);

          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
               throw new Error('A valid email address is required');
          }
          if (!orderRef) {
               throw new Error('order_ref is required');
          }

          const event = get_event_book(input.event_key);
          if (!event) {
               throw new Error(`Unknown event_key: ${input.event_key}`);
          }

          const [book] = await db
               .select({ id: books.id, title: books.title })
               .from(books)
               .where(eq(books.id, event.book_id))
               .limit(1);

          if (!book) {
               throw new Error('The book for this event is no longer available');
          }

          const describe = (row: { code: string; expires_at: Date | null }, created: boolean) => ({
               created,
               code: row.code,
               book_id: book.id,
               book_title: book.title,
               email,
               expires_at: row.expires_at ? row.expires_at.toISOString().slice(0, 10) : null,
               redeem_url: `${(process.env.CLIENT_URL || 'https://ebooks.oakbridge.in').replace(/\/$/, '')}/redeem?code=${row.code}`,
          });

          // Same order again -> the same code.
          const [byOrder] = await db
               .select()
               .from(access_codes)
               .where(eq(access_codes.order_ref, orderRef))
               .limit(1);

          if (byOrder) return describe(byOrder, false);

          // Same person, same book, code still unused -> reuse it.
          const [byEmail] = await db
               .select()
               .from(access_codes)
               .where(
                    and(
                         eq(access_codes.book_id, book.id),
                         eq(access_codes.assigned_email, email),
                         eq(access_codes.is_active, true),
                         sql`${access_codes.used_count} < ${access_codes.max_uses}`
                    )
               )
               .limit(1);

          if (byEmail) {
               // A code minted by hand in the admin has no order_ref. Stamp
               // this order onto it, otherwise the order and the code are
               // never linked and /status cannot report it.
               if (!byEmail.order_ref) {
                    await db
                         .update(access_codes)
                         .set({ order_ref: orderRef, updatedAt: new Date() })
                         .where(eq(access_codes.id, byEmail.id));
                    byEmail.order_ref = orderRef;
               }
               return describe(byEmail, false);
          }

          let lastError: unknown = null;

          for (let attempt = 0; attempt < 5; attempt++) {
               try {
                    const [row] = await db
                         .insert(access_codes)
                         .values({
                              code: generateCode('DPDP'),
                              book_id: book.id,
                              label: input.test ? `TEST - ${event.label}` : event.label,
                              batch: input.test ? 'TEST' : event.batch,
                              assigned_email: email,
                              order_ref: orderRef,
                              max_uses: 1,
                              expires_at: new Date(`${event.expires_at}T23:59:59Z`),
                         })
                         .returning();

                    await logActivity(null, null, 'ACCESS_CODE_ISSUED_FOR_ORDER', {
                         partner: input.partner_name || 'partner',
                         code: row.code,
                         email,
                         orderRef,
                         bookTitle: book.title,
                    }).catch(() => undefined);

                    return describe(row, true);
               } catch (error: any) {
                    lastError = error;

                    // Two webhooks landing together: whoever lost the race
                    // reads back the winner's code rather than erroring.
                    if (String(error?.message || '').includes('access_codes_order_ref_unique')) {
                         const [raced] = await db
                              .select()
                              .from(access_codes)
                              .where(eq(access_codes.order_ref, orderRef))
                              .limit(1);
                         if (raced) return describe(raced, false);
                    }
                    // Otherwise assume a code collision and try another code.
               }
          }

          throw lastError instanceof Error
               ? lastError
               : new Error('Could not issue a code, please retry');
     },


     /**
      * One row per code issued for an event, for the calling system's admin.
      * Includes whether it has been redeemed, which only this platform knows.
      */
     async order_status(params: {
          event_key?: string;
          order_ref?: string;
          email?: string;
          include_tests?: boolean;
     }) {
          const where = [sql`${access_codes.order_ref} IS NOT NULL`];

          if (params.event_key) {
               const event = get_event_book(params.event_key);
               if (!event) throw new Error(`Unknown event_key: ${params.event_key}`);
               where.push(eq(access_codes.book_id, event.book_id));
          }
          if (params.order_ref) {
               where.push(eq(access_codes.order_ref, String(params.order_ref).trim()));
          }
          if (params.email) {
               where.push(eq(access_codes.assigned_email, normaliseEmail(params.email)));
          }
          if (!params.include_tests) {
               where.push(sql`COALESCE(${access_codes.batch}, '') <> 'TEST'`);
          }

          const rows = await db
               .select({
                    order_ref: access_codes.order_ref,
                    code: access_codes.code,
                    email: access_codes.assigned_email,
                    book_id: access_codes.book_id,
                    book_title: books.title,
                    issued_at: access_codes.createdAt,
                    expires_at: access_codes.expires_at,
                    is_active: access_codes.is_active,
                    used_count: access_codes.used_count,
                    redeemed_at: access_code_redemptions.redeemed_at,
               })
               .from(access_codes)
               .innerJoin(books, eq(books.id, access_codes.book_id))
               .leftJoin(
                    access_code_redemptions,
                    eq(access_code_redemptions.code_id, access_codes.id)
               )
               .where(and(...where))
               .orderBy(desc(access_codes.createdAt));

          const now = new Date();
          const out = rows.map((r) => {
               const status = !r.is_active
                    ? 'cancelled'
                    : r.redeemed_at
                      ? 'redeemed'
                      : r.expires_at && now > r.expires_at
                        ? 'expired'
                        : 'issued';

               return {
                    order_ref: r.order_ref,
                    email: r.email,
                    code: r.code,
                    book_id: r.book_id,
                    book_title: r.book_title,
                    status,
                    issued_at: r.issued_at?.toISOString() || null,
                    redeemed_at: r.redeemed_at?.toISOString() || null,
                    expires_at: r.expires_at ? r.expires_at.toISOString().slice(0, 10) : null,
               };
          });

          const tally = (s: string) => out.filter((r) => r.status === s).length;

          return {
               totals: {
                    total: out.length,
                    issued: tally('issued'),
                    redeemed: tally('redeemed'),
                    cancelled: tally('cancelled'),
                    expired: tally('expired'),
               },
               codes: out,
          };
     },

     /**
      * Cancel a code: a corrected email address, or a cancelled booking.
      *
      * An unredeemed code is simply switched off. A redeemed one is left alone
      * unless revoke_access is set, because by default a book that reached
      * someone's library stays there.
      */
     async cancel_order(input: {
          order_ref: string;
          reason?: string;
          revoke_access?: boolean;
          partner_name?: string;
     }) {
          const orderRef = String(input.order_ref || '').trim();
          if (!orderRef) throw new Error('order_ref is required');

          const [row] = await db
               .select()
               .from(access_codes)
               .where(eq(access_codes.order_ref, orderRef))
               .limit(1);

          if (!row) {
               const err: any = new Error(`No code was issued for ${orderRef}`);
               err.status = 404;
               throw err;
          }

          const [redemption] = await db
               .select()
               .from(access_code_redemptions)
               .where(eq(access_code_redemptions.code_id, row.id))
               .limit(1);

          if (redemption && !input.revoke_access) {
               const err: any = new Error(
                    'That code has already been redeemed. Send revoke_access to take the book back as well.'
               );
               err.status = 409;
               err.redeemed_at = redemption.redeemed_at?.toISOString();
               throw err;
          }

          await db.transaction(async (tx) => {
               await tx
                    .update(access_codes)
                    .set({ is_active: false, updatedAt: new Date() })
                    .where(eq(access_codes.id, row.id));

               if (redemption && input.revoke_access) {
                    await tx
                         .delete(bookshelves)
                         .where(
                              and(
                                   eq(bookshelves.user_id, redemption.user_id),
                                   eq(bookshelves.book_id, row.book_id)
                              )
                         );
               }
          });

          await logActivity(null, null, 'ACCESS_CODE_CANCELLED', {
               partner: input.partner_name || 'partner',
               code: row.code,
               orderRef,
               reason: input.reason || null,
               accessRevoked: Boolean(redemption && input.revoke_access),
          }).catch(() => undefined);

          return {
               order_ref: orderRef,
               code: row.code,
               cancelled: true,
               was_redeemed: Boolean(redemption),
               access_revoked: Boolean(redemption && input.revoke_access),
          };
     },

     async redeem(rawCode: string, userId: string, ip?: string) {
          const [account] = await db
               .select({ email: users.email })
               .from(users)
               .where(eq(users.id, userId))
               .limit(1);

          const code = normaliseCode(rawCode);
          if (!code) throw new Error('Enter your access code');

          const [row] = await db
               .select()
               .from(access_codes)
               .where(eq(access_codes.code, code))
               .limit(1);

          // Same message for "no such code" and "wrong book" so the endpoint
          // can't be used to discover which codes exist.
          if (!row) throw new Error('That code is not valid');
          if (!row.is_active) throw new Error('That code has been switched off');
          if (row.expires_at && new Date() > row.expires_at) {
               throw new Error('That code has expired');
          }

          // Bound codes only work for the account they were issued to, so a
          // forwarded code is useless to anyone else. The masked address tells
          // the right person which account to sign in with.
          if (row.assigned_email) {
               if (normaliseEmail(account?.email || '') !== normaliseEmail(row.assigned_email)) {
                    throw new Error(
                         `This code was issued to ${maskEmail(row.assigned_email)}. Sign in with that email to redeem it.`
                    );
               }
          }

          const [already] = await db
               .select({ id: access_code_redemptions.id })
               .from(access_code_redemptions)
               .where(
                    and(
                         eq(access_code_redemptions.code_id, row.id),
                         eq(access_code_redemptions.user_id, userId)
                    )
               )
               .limit(1);

          const [book] = await db
               .select({ id: books.id, title: books.title, slug: books.slug })
               .from(books)
               .where(eq(books.id, row.book_id))
               .limit(1);

          if (!book) throw new Error('The book for this code is no longer available');

          if (already) {
               // Idempotent: the reader already has it, so say so without
               // spending a use.
               return { book, alreadyRedeemed: true, usesLeft: row.max_uses - row.used_count };
          }

          if (row.used_count >= row.max_uses) {
               throw new Error('That code has already been used');
          }

          await db.transaction(async (tx) => {
               // Claim a use first: the WHERE guard makes two simultaneous
               // redemptions of the last use impossible.
               const claimed = await tx
                    .update(access_codes)
                    .set({ used_count: sql`${access_codes.used_count} + 1`, updatedAt: new Date() })
                    .where(
                         and(
                              eq(access_codes.id, row.id),
                              eq(access_codes.is_active, true),
                              sql`${access_codes.used_count} < ${access_codes.max_uses}`
                         )
                    )
                    .returning({ id: access_codes.id });

               if (!claimed[0]) throw new Error('That code has already been used');

               await tx.insert(access_code_redemptions).values({
                    code_id: row.id,
                    user_id: userId,
                    ip_address: ip?.slice(0, 45) || null,
               });

               const existingShelf = await tx
                    .select({ id: bookshelves.id })
                    .from(bookshelves)
                    .where(
                         and(eq(bookshelves.user_id, userId), eq(bookshelves.book_id, row.book_id))
                    )
                    .limit(1);

               if (!existingShelf[0]) {
                    await tx.insert(bookshelves).values({
                         id: crypto.randomUUID(),
                         user_id: userId,
                         book_id: row.book_id,
                         shelf_name: 'Purchased',
                         added_at: new Date(),
                         createdAt: new Date(),
                         updatedAt: new Date(),
                    });
               }
          });

          await logActivity(userId, null, 'ACCESS_CODE_REDEEMED', {
               codeId: row.id,
               code: row.code,
               bookId: row.book_id,
               bookTitle: book.title,
          });

          const usesLeft = row.max_uses - row.used_count - 1;
          return { book, alreadyRedeemed: false, usesLeft };
     },
};
