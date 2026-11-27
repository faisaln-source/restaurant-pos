import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as ctrl from '../modules/payment/payment.controller';

const router = Router();

router.use(authenticate);
router.use(authorize('ADMIN', 'MANAGER', 'CASHIER'));

router.get('/', ctrl.listPayments);
router.get('/today', ctrl.getTodayPayments);
// ── Specific named sub-paths before /:id to avoid shadowing ───────────────
router.get('/order/:orderId', ctrl.getPaymentByOrderId);
router.get('/order/:orderId/quote', ctrl.settlementQuote);
router.get('/razorpay/config', ctrl.getRazorpayConfig);
router.post('/razorpay/order', ctrl.createRazorpayOrder);
router.post('/razorpay/verify', ctrl.verifyRazorpayPayment);
router.post('/qr/generate', ctrl.generateDynamicQR);
router.get('/qr/:orderId/status', ctrl.checkQRPaymentStatus);
router.post('/', ctrl.processPayment);
router.get('/:id', ctrl.getPaymentById);
router.post('/:id/refund', authorize('ADMIN', 'MANAGER'), ctrl.refundPayment);
router.post('/:id/settle-seats', ctrl.settleSeats);

export default router;
