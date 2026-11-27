import prisma from '../../lib/prisma';
import { notFoundError, conflict } from '../../lib/errors';

export interface GenerateQRInput {
  orderId: string;
  amount?: number;
}

// Plain UPI payment link (any UPI app can scan it). Payment is collected outside
// the POS; staff still confirm it manually, so nothing here marks an order paid.
export async function generateDynamicQR(input: GenerateQRInput) {
  const order = await prisma.order.findUnique({ where: { id: input.orderId }, include: { payment: true } });
  if (!order) throw notFoundError('Order not found');
  if (order.payment) throw conflict('Order already settled');

  const upiId = process.env.RESTAURANT_UPI_ID || 'quickserve.pos@okaxis';
  const restaurantName = process.env.RESTAURANT_NAME || 'QuickServe Dining';
  const amount = Number(order.totalAmount);
  const upiPayload = `upi://pay?pa=${upiId}&pn=${encodeURIComponent(restaurantName)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Table Bill #${order.orderNumber}`)}&tr=${order.id.slice(-12)}`;

  return { orderId: order.id, orderNumber: order.orderNumber, amount, currency: 'INR', upiId, restaurantName, upiPayload };
}

// Reports whether staff have recorded the payment for this order.
export async function checkQRPaymentStatus(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { payment: true } });
  if (!order) throw notFoundError('Order not found');
  return order.payment?.status === 'COMPLETED' ? { paid: true, payment: order.payment } : { paid: false };
}
