import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { z } from 'zod';
import * as ctrl from '../modules/order/order.controller';
import { setOrderCustomer } from '../modules/order/order.service';

const router = Router();

router.use(authenticate);

router.get('/', ctrl.listOrders);
router.get('/today', ctrl.getTodayOrders);
router.get('/:id', ctrl.getOrderById);
router.post('/', authorize('ADMIN', 'MANAGER', 'CASHIER', 'WAITER'), ctrl.createOrder);
router.post('/:id/items', authorize('ADMIN', 'MANAGER', 'CASHIER', 'WAITER'), ctrl.addItems);
router.patch('/:id/seats', authorize('ADMIN', 'MANAGER', 'CASHIER', 'WAITER'), ctrl.updateOrderSeats);
router.patch('/:id/status', ctrl.updateOrderStatus);
router.patch('/:orderId/items/:itemId/status', ctrl.updateItemStatus);
router.post('/:id/void', authorize('ADMIN', 'MANAGER'), ctrl.voidOrder);
router.patch('/:id/customer', authorize('ADMIN', 'MANAGER', 'CASHIER'), async (req, res) => {
  const input = z.object({
    customerName: z.string().trim().max(200).optional().nullable(),
    customerPhone: z.string().trim().regex(/^\+?\d{10,15}$/, 'Enter a 10 to 15 digit phone number').optional().nullable().or(z.literal('')),
    location: z.string().trim().max(200).optional().nullable(),
  }).parse(req.body);
  const data = await setOrderCustomer(String(req.params.id), { ...input, customerPhone: input.customerPhone || null });
  req.app.get('io')?.emit('order:updated', data);
  res.json({ success: true, data });
});
router.patch('/:id/extra-charges', authorize('ADMIN', 'MANAGER', 'CASHIER'), ctrl.updateExtraCharges);

export default router;
