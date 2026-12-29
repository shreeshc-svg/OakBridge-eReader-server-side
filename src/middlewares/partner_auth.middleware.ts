import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db } from '../db/db';
import { partner_keys } from '../db/schemas';

declare global {
     namespace Express {
          interface Request {
               partner?: { id: string; name: string };
          }
     }
}

/**
 * Authenticates another Oakbridge system (not a person) by API key.
 *
 * The key is sent whole as X-Api-Key and looks like oak_<prefix>_<secret>.
 * Only the prefix is stored in the clear, so a stolen database does not hand
 * over working keys, and the prefix still makes a key identifiable in the
 * admin and in logs.
 */
export const partner_auth = async (
     req: Request,
     res: Response,
     next: NextFunction
): Promise<any> => {
     try {
          const raw = String(req.headers['x-api-key'] || '').trim();

          if (!raw) {
               return res.status(401).json({
                    success: false,
                    message: 'API key is missing',
               });
          }

          const parts = raw.split('_');
          const prefix = parts.length >= 3 ? parts[1] : '';

          if (!prefix) {
               return res.status(401).json({
                    success: false,
                    message: 'API key is not in the expected format',
               });
          }

          const [row] = await db
               .select()
               .from(partner_keys)
               .where(eq(partner_keys.key_prefix, prefix))
               .limit(1);

          // Compare even when the prefix is unknown, so a wrong prefix and a
          // wrong secret take the same time to answer.
          const hash = row?.key_hash || '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
          const matches = await bcrypt.compare(raw, hash);

          if (!row || !matches || !row.is_active) {
               return res.status(401).json({
                    success: false,
                    message: 'API key is not valid',
               });
          }

          req.partner = { id: row.id, name: row.name };

          // Best-effort: a failed touch must not fail the request.
          db.update(partner_keys)
               .set({ last_used_at: new Date() })
               .where(eq(partner_keys.id, row.id))
               .catch(() => undefined);

          return next();
     } catch (error) {
          console.error('partner_auth error:', error);
          return res.status(500).json({
               success: false,
               message: 'Could not check the API key',
          });
     }
};
