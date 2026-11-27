import prisma from '../../lib/prisma';
import { badRequest, conflict, notFoundError } from '../../lib/errors';
import type { ProcessPaymentInput } from './payment.schema';

const cents = (n: unknown) => Math.round(Number(n ?? 0) * 100);
const include = { items: true, payment: true } as const;
type Bill = Awaited<ReturnType<typeof loadBill>>;
async function loadBill(id: string) {
  const order = await prisma.order.findUnique({ where: { id }, include });
  if (!order) throw notFoundError('Order not found');
  return order;
}
export function quoteBill(order: Bill, seats?: number[]) {
  if (['COMPLETED', 'CANCELLED', 'VOIDED'].includes(order.status)) throw conflict('This order is already closed');
  if (order.payment && order.payment.status !== 'COMPLETED') throw conflict('Resolve the existing payment before settling this order');
  const items = order.items.filter(i => i.status !== 'CANCELLED').sort((a,b) => a.id.localeCompare(b.id));
  const unpaid = items.filter(i => !i.isPaid);
  const selected = seats ? unpaid.filter(i => i.seatNumber !== null && seats.includes(i.seatNumber)) : unpaid;
  if (seats && (!seats.length || !selected.length)) throw badRequest('No unpaid items belong to the selected seats');
  const total = cents(order.totalAmount);
  const paid = order.payment ? cents(order.payment.amount) - cents(order.payment.tip) : 0;
  const remaining = total - paid;
  if (remaining <= 0) throw conflict('This order has no outstanding balance');
  const weights = items.map(i => cents(i.totalPrice));
  const base = weights.reduce((s,n) => s+n, 0);
  let allocated = 0, selectedTotal = 0;
  items.forEach((item, idx) => {
    const amount = idx === items.length - 1 ? total - allocated : Math.round(total * (base > 0 ? weights[idx] / base : 1 / items.length));
    allocated += amount;
    if (selected.some(i => i.id === item.id)) selectedTotal += amount;
  });
  const amount = !seats || selected.length === unpaid.length ? remaining : Math.min(remaining, selectedTotal);
  if (amount <= 0) throw badRequest('No payment is due for these seats');
  return { amount: amount / 100, remaining: remaining / 100, orderNumber: order.orderNumber, seatNumbers: seats ?? null };
}
export async function getSettlementQuote(id: string, seats?: number[]) { return quoteBill(await loadBill(id), seats); }

export async function settleOrder(input: ProcessPaymentInput, seats?: number[]) {
  const initial = await loadBill(input.orderId);
  return prisma.$transaction(async tx => {
    const lock = initial.tableId ? `table:${initial.tableId}` : `order:${initial.id}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`;
    const order = await tx.order.findUnique({ where: { id: input.orderId }, include });
    if (!order) throw notFoundError('Order not found');
    const quote = quoteBill(order, seats);
    const tip = Number(input.tip ?? 0);
    if (!Number.isFinite(input.amount) || !Number.isFinite(tip) || tip < 0 || cents(input.amount) !== cents(quote.amount) + cents(tip)) throw conflict('The outstanding amount changed. Review the bill again before confirming payment.');
    const now = new Date();
    const targets = order.items.filter(i => !i.isPaid && i.status !== 'CANCELLED' && (!seats || (i.seatNumber !== null && seats.includes(i.seatNumber))));
    await tx.orderItem.updateMany({ where: { id: { in: targets.map(i => i.id) } }, data: { isPaid: true, paidAt: now } });
    const reference = `${input.method}:${input.amount.toFixed(2)}:${seats ? `seats=${seats.join(',')}` : 'balance'}${input.reference ? `:${input.reference}` : ''}`;
    const payment = order.payment
      ? await tx.payment.update({ where: { id: order.payment.id }, data: { amount: { increment: input.amount }, tip: { increment: tip }, method: order.payment.method === input.method ? input.method : 'SPLIT', reference: [order.payment.reference, reference].filter(Boolean).join('; ') } })
      : await tx.payment.create({ data: { orderId: order.id, method: input.method, amount: input.amount, tip, status: 'COMPLETED', reference } });
    const unpaid = await tx.orderItem.count({ where: { orderId: order.id, isPaid: false, status: { not: 'CANCELLED' } } });
    const allPaid = unpaid === 0 && cents(payment.amount) - cents(payment.tip) === cents(order.totalAmount);
    await tx.order.update({ where: { id: order.id }, data: { ...(allPaid ? { status: 'COMPLETED' as const } : {}), ...(seats ? { seatNumbers: order.seatNumbers.filter(s => !seats.includes(s)) } : {}) } });
    let tableFreed = false;
    if (order.tableId && allPaid) {
      const other = await tx.order.count({ where: { tableId: order.tableId, status: { notIn: ['COMPLETED', 'CANCELLED', 'VOIDED'] } } });
      if (other === 0) { await tx.table.update({ where: { id: order.tableId }, data: { status: 'AVAILABLE' } }); tableFreed = true; }
    }
    return { payment, allPaid, tableFreed, tableId: order.tableId };
  }, { timeout: 15000 });
}
