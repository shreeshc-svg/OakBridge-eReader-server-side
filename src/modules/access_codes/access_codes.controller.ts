import { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { access_codes_service } from './access_codes.service';

/** Wrong codes are cheap to guess at scale; cap attempts per account and IP. */
export const redeemLimiter = rateLimit({
     windowMs: 15 * 60 * 1000,
     max: 10,
     standardHeaders: true,
     legacyHeaders: false,
     keyGenerator: (req: Request) => (req as any).user?.id || req.ip || 'anon',
     message: {
          success: false,
          message: 'Too many attempts. Wait 15 minutes and try again.',
     },
});

export const access_codes_controller = {
     // ── Reader ──────────────────────────────────────────────────────────
     async redeem(req: Request, res: Response): Promise<any> {
          try {
               const userId = (req as any).user?.id;
               if (!userId) {
                    return res.status(401).json({ success: false, message: 'Sign in to redeem a code' });
               }

               const result = await access_codes_service.redeem(
                    req.body?.code,
                    userId,
                    req.ip
               );

               return res.status(200).json({
                    success: true,
                    message: result.alreadyRedeemed
                         ? `"${result.book.title}" is already in your library`
                         : `"${result.book.title}" has been added to your library`,
                    data: result,
               });
          } catch (error: any) {
               return res.status(400).json({
                    success: false,
                    message: error.message || 'That code is not valid',
               });
          }
     },

     // ── Admin ───────────────────────────────────────────────────────────
     async create(req: Request, res: Response): Promise<any> {
          try {
               const data = await access_codes_service.create_codes({
                    book_id: String(req.body?.book_id || ''),
                    quantity: Number(req.body?.quantity) || 1,
                    max_uses: Number(req.body?.max_uses) || 1,
                    expires_at: req.body?.expires_at ?? null,
                    label: req.body?.label,
                    batch: req.body?.batch,
                    prefix: req.body?.prefix,
                    emails: Array.isArray(req.body?.emails) ? req.body.emails.map(String) : undefined,
                    created_by: (req as any).user?.id,
               });

               return res.status(201).json({
                    success: true,
                    message: `${data.codes.length} code(s) created for "${data.book.title}"`,
                    data,
               });
          } catch (error: any) {
               return res.status(400).json({
                    success: false,
                    message: error.message || 'Failed to create codes',
               });
          }
     },

     async list(req: Request, res: Response): Promise<any> {
          try {
               const data = await access_codes_service.list_codes({
                    book_id: (req.query.book_id as string) || undefined,
                    batch: (req.query.batch as string) || undefined,
                    search: (req.query.search as string) || undefined,
                    status: (req.query.status as any) || 'all',
                    page: Number(req.query.page) || 1,
                    limit: Number(req.query.limit) || 50,
               });
               return res.status(200).json({ success: true, data });
          } catch (error: any) {
               return res.status(500).json({
                    success: false,
                    message: error.message || 'Failed to load codes',
               });
          }
     },

     async batches(_req: Request, res: Response): Promise<any> {
          try {
               const data = await access_codes_service.list_batches();
               return res.status(200).json({ success: true, data });
          } catch (error: any) {
               return res.status(500).json({
                    success: false,
                    message: error.message || 'Failed to load batches',
               });
          }
     },

     async detail(req: Request, res: Response): Promise<any> {
          try {
               const data = await access_codes_service.get_code(String(req.params.id));
               return res.status(200).json({ success: true, data });
          } catch (error: any) {
               return res.status(404).json({
                    success: false,
                    message: error.message || 'Code not found',
               });
          }
     },

     async update(req: Request, res: Response): Promise<any> {
          try {
               const data = await access_codes_service.update_code(
                    String(req.params.id),
                    req.body || {},
                    (req as any).user?.id
               );
               return res.status(200).json({ success: true, message: 'Code updated', data });
          } catch (error: any) {
               return res.status(400).json({
                    success: false,
                    message: error.message || 'Failed to update the code',
               });
          }
     },

     async remove(req: Request, res: Response): Promise<any> {
          try {
               const ids: string[] = Array.isArray(req.body?.ids)
                    ? req.body.ids.map(String)
                    : [String(req.params.id)].filter(Boolean);

               const data = await access_codes_service.delete_codes(
                    ids,
                    (req as any).user?.id,
                    req.body?.force === true
               );

               return res.status(200).json({
                    success: true,
                    message: data.skipped
                         ? `Deleted ${data.deleted}; kept ${data.skipped} that had already been redeemed`
                         : `Deleted ${data.deleted} code(s)`,
                    data,
               });
          } catch (error: any) {
               return res.status(400).json({
                    success: false,
                    message: error.message || 'Failed to delete codes',
               });
          }
     },
};
