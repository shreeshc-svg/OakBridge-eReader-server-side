/**
 * Creates an API key for another Oakbridge system and prints it once.
 *
 *   npx tsx scripts/create_partner_key.ts "oakbridge.in events"
 *
 * The key is shown only here: only its hash is stored. Losing it means
 * creating a new one, which is the point.
 */
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { db } from '../src/db/db';
import { partner_keys } from '../src/db/schemas';

const main = async () => {
     const name = (process.argv[2] || '').trim();
     if (!name) {
          console.error('Usage: npx tsx scripts/create_partner_key.ts "<name>"');
          process.exit(1);
     }

     const prefix = crypto.randomBytes(4).toString('hex');
     const secret = crypto.randomBytes(24).toString('base64url');
     const key = `oak_${prefix}_${secret}`;

     await db.insert(partner_keys).values({
          name,
          key_prefix: prefix,
          key_hash: await bcrypt.hash(key, 10),
     });

     console.log('\nAPI key for %s - shown once, store it now:\n', name);
     console.log('  %s\n', key);
     console.log('Send it as the X-Api-Key header.\n');
     process.exit(0);
};

main().catch((e) => {
     console.error(e);
     process.exit(1);
});
