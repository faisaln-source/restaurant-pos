import { useEffect, useState } from 'react';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import type { Order, Payment } from '../lib/types';
import { normalizePayment } from '../services/payment.service';
import { shareOrderOnWhatsApp, escapeHtml } from '../lib/kitchenTicket';
import { savedPrinter, printSavedHtml } from '../lib/printer';
import toast from 'react-hot-toast';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { Select, SelectContent, SelectTrigger, SelectValue, SelectItem } from './ui/select';
import { Button } from './ui/button';

export default function PaymentConfirmationModal({ order, seats, onClose, onSettled }: { order: Order; seats?: number[]; onClose: () => void; onSettled: (payment: Payment) => void }) {
  const allowed = useAuthStore(s => ['ADMIN', 'MANAGER', 'CASHIER'].includes(s.profile?.role || ''));
  const [quote, setQuote] = useState<{ amount: number; remaining: number } | null>(null);
  const [method, setMethod] = useState('CASH');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [customerName, setCustomerName] = useState(order.customerName ?? '');
  const [customerPhone, setCustomerPhone] = useState(order.customerPhone ?? '');
  const [area, setArea] = useState('');
  const phone = customerPhone.replace(/[\s-]/g, '');
  const phoneInvalid = phone !== '' && !/^\+?\d{10,15}$/.test(phone);
  useEffect(() => {
    let current = true;
    if (allowed) void api.get<{ amount: number; remaining: number }>(`/api/payments/order/${order.id}/quote${seats ? `?seats=${seats.join(',')}` : ''}`)
      .then(data => { if (current) setQuote(data); }).catch(e => { if (current) setError(e instanceof Error ? e.message : 'Could not load bill'); });
    return () => { current = false; };
  }, [order.id, seats?.join(','), allowed]);
  if (!allowed) return null;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="sm:max-w-md">
    <DialogHeader><DialogTitle>Confirm payment received</DialogTitle><DialogDescription>Order #{order.orderNumber}{seats ? ` · Seats ${seats.join(', ')}` : ''}. Nothing is settled until you confirm receipt of payment.</DialogDescription></DialogHeader>
    {quote && <div className="space-y-4">
      <div className="rounded-xl bg-muted p-4"><p className="text-sm text-muted-foreground">Amount to collect</p><p className="text-3xl font-semibold tabular-nums">₹{quote.amount.toFixed(2)}</p></div>
      <fieldset className="space-y-2" disabled={busy}>
        <legend className="mb-1 text-sm font-medium">Customer (optional, for offers and regular customers)</legend>
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Customer name" placeholder="Name" value={customerName} onChange={e => setCustomerName(e.target.value)} maxLength={200} className="h-11 rounded-lg border bg-background px-3 text-base" />
          <input aria-label="Customer phone" type="tel" inputMode="tel" placeholder="Phone number" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} className={`h-11 rounded-lg border bg-background px-3 text-base ${phoneInvalid ? 'border-destructive' : ''}`} />
        </div>
        <input aria-label="Customer area" placeholder="Area or place" value={area} onChange={e => setArea(e.target.value)} maxLength={200} className="h-11 w-full rounded-lg border bg-background px-3 text-base" />
        {phoneInvalid && <p className="text-sm text-destructive">Enter a 10 digit phone number</p>}
      </fieldset>
      <label className="block space-y-2"><span>Payment method</span><Select value={method} onValueChange={value => { setMethod(value); setConfirmed(false); }} disabled={busy}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{[['CASH','Cash'],['CARD','Card'],['UPI','UPI']].map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></label>
      <label className="flex items-start gap-3 rounded-xl border p-4 cursor-pointer"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} /><span>I confirm that the full amount of ₹{quote.amount.toFixed(2)} has been received{method === 'UPI' ? ' and the UPI payment is successful' : ''}.</span></label>
      <p className="text-sm text-muted-foreground">The table becomes available after all groups at the table are fully paid.</p>
    </div>}
    {!quote && !error && <p>Loading current bill…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <div className="grid grid-cols-2 gap-3"><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={!quote || !confirmed || busy || phoneInvalid} onClick={async () => {
      if (!quote || !confirmed || busy || phoneInvalid) return;
      setBusy(true); setError('');
      try {
        if (phone !== (order.customerPhone ?? '') || customerName.trim() !== (order.customerName ?? '') || area.trim()) {
          await api.patch(`/api/orders/${order.id}/customer`, { customerName: customerName.trim() || null, customerPhone: phone || null, location: area.trim() || null });
          order.customerName = customerName.trim() || order.customerName;
          order.customerPhone = phone || order.customerPhone;
        }
        const result = await api.post<{ payment: Payment }>(seats ? `/api/payments/${order.id}/settle-seats` : '/api/payments', { orderId: order.id, seatNumbers: seats, method, amount: quote.amount, paymentConfirmed: true });
        const payment = normalizePayment(result.payment);
        onSettled(payment);
      } catch (e) { setError(e instanceof Error ? e.message : 'Settlement failed'); setConfirmed(false); }
      finally { setBusy(false); }
    }}>{busy ? 'Settling…' : 'Confirm & settle'}</Button></div>
  </DialogContent></Dialog>;
}
