import type { Order } from './types';

/** Allocate the stored bill total, including tax/charges/discounts, in cents. */
export function seatBalance(order: Order, seats: number[], includePaid = false): number {
  const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);
  const items = (order.items ?? []).filter(i => i.status !== 'CANCELLED').sort((a,b) => (a.id || '').localeCompare(b.id || ''));
  const unpaid = items.filter(i => !i.isPaid);
  const selected = items.filter(i => (includePaid || !i.isPaid) && i.seatNumber != null && seats.includes(i.seatNumber));
  if (!selected.length) return 0;
  const total = cents(order.totalAmount);
  const remaining = Math.max(0, total - cents(order.payment?.amount) + cents(order.payment?.tip));
  if (!includePaid && selected.length === unpaid.length) return remaining / 100;
  const base = items.reduce((sum,i) => sum + cents(i.totalPrice), 0);
  let allocated = 0, value = 0;
  items.forEach((item, idx) => {
    const amount = idx === items.length - 1 ? total - allocated : Math.round(total * (base > 0 ? cents(item.totalPrice) / base : 1 / items.length));
    allocated += amount;
    if (selected.includes(item)) value += amount;
  });
  return (includePaid ? value : Math.min(value, remaining)) / 100;
}
