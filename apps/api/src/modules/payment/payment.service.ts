import { settleOrder } from './settlement.service';
import prisma from '../../lib/prisma';
import { notFoundError, badRequest, conflict } from '../../lib/errors';
import type { ProcessPaymentInput } from './payment.schema';

// ── Process payment ────────────────────────────────────────────────────────

export async function processPayment(input: ProcessPaymentInput) { return settleOrder(input); }

export async function getPaymentById(id: string) {
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { order: { select: { id: true, orderNumber: true, totalAmount: true } } },
  });
  if (!payment) throw notFoundError('Payment not found');
  return payment;
}

// ── Get payment by order ID ────────────────────────────────────────────────

export async function getPaymentByOrderId(orderId: string) {
  const payment = await prisma.payment.findUnique({
    where: { orderId },
    include: { order: { select: { id: true, orderNumber: true, totalAmount: true } } },
  });
  if (!payment) throw notFoundError('No payment found for this order');
  return payment;
}

// ── List payments ──────────────────────────────────────────────────────────

export async function listPayments(filters?: {
  from?: Date;
  to?: Date;
  method?: string;
  status?: string;
}) {
  const where: Record<string, unknown> = {};

  if (filters?.method) where.method = filters.method;
  if (filters?.status) where.status = filters.status;
  if (filters?.from || filters?.to) {
    where.createdAt = {
      ...(filters?.from && { gte: filters.from }),
      ...(filters?.to && { lte: filters.to }),
    };
  }

  return prisma.payment.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: { order: { select: { id: true, orderNumber: true, type: true } } },
  });
}

// ── Refund payment ─────────────────────────────────────────────────────────

export async function refundPayment(id: string) {
  const payment = await prisma.payment.findUnique({ where: { id } });
  if (!payment) throw notFoundError('Payment not found');
  if (payment.status === 'REFUNDED') throw conflict('Payment already refunded');

  return prisma.payment.update({
    where: { id },
    data: { status: 'REFUNDED' },
  });
}

// ── Today's payments ───────────────────────────────────────────────────────

export async function getTodayPayments() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return listPayments({ from: today });
}

// ── Settle a subset of seats (partial billing) ──────────────────────────────
/**
 * Marks the order items belonging to `seatNumbers` as paid (isPaid=true).
 * Creates a Payment record for the partial amount.
 * If ALL non-cancelled items in the order are now paid, completes the order
 * and frees the table.
 * Returns { payment, allPaid } where allPaid signals the order is fully settled.
 */
export async function settleSeats(input: { orderId: string; seatNumbers: number[]; method: 'CASH' | 'CARD' | 'UPI' | 'WALLET' | 'SPLIT'; amount: number; tip?: number; reference?: string | null }) {
  return settleOrder({ ...input, tip: input.tip ?? 0, paymentConfirmed: true }, input.seatNumbers);
}
