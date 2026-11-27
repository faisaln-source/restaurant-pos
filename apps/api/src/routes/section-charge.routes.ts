import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as ctrl from '../modules/section-charge/section-charge.controller';

const router = Router();
router.use(authenticate);

router.get('/', ctrl.list);
router.post('/', authorize('ADMIN', 'MANAGER'), ctrl.create);
router.patch('/:id', authorize('ADMIN', 'MANAGER'), ctrl.update);
router.delete('/:id', authorize('ADMIN', 'MANAGER'), ctrl.remove);

export default router;
