import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as ctrl from '../modules/table/table.controller';

const router = Router();

router.use(authenticate);

router.get('/', ctrl.listTables);
router.get('/sections', ctrl.getFloorSections);
router.get('/:id', ctrl.getTableById);
router.post('/', authorize('ADMIN', 'MANAGER'), ctrl.createTable);
router.patch('/:id', authorize('ADMIN', 'MANAGER'), ctrl.updateTable);
router.patch('/:id/status', authorize('ADMIN', 'MANAGER', 'CASHIER', 'WAITER'), ctrl.updateTableStatus);
router.delete('/:id', authorize('ADMIN', 'MANAGER'), ctrl.deleteTable);

export default router;
