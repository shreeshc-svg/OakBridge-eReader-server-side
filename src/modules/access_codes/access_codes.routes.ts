import { Router } from 'express';
import { authenticate } from '../../middlewares/auth.middleware';
import { check_role } from '../../middlewares/role.middleware';
import {
     access_codes_controller,
     redeemLimiter,
} from './access_codes.controller';

const router = Router();

// Reader: redeem a code into their own library.
router.post('/redeem', authenticate, redeemLimiter, access_codes_controller.redeem);

// Admin
router.use(authenticate, check_role(['SUPERADMIN']));
router.get('/', access_codes_controller.list);
router.get('/batches', access_codes_controller.batches);
router.post('/', access_codes_controller.create);
router.get('/:id', access_codes_controller.detail);
router.patch('/:id', access_codes_controller.update);
router.delete('/:id', access_codes_controller.remove);
router.post('/delete-many', access_codes_controller.remove);

export default router;
