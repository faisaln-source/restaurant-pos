import { useEffect, useState } from 'react';
import api from '../lib/api';
import type { Order, Table } from '../lib/types';
import { fetchOrdersByTable } from '../services/order.service';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { Button } from './ui/button';

export default function SeatReservationModal({ order, table, onClose, onSaved }: { order: Order; table: Table; onClose: () => void; onSaved: () => void }) {
  const [selected, setSelected] = useState(new Set(order.seatNumbers || []));
  const [occupied, setOccupied] = useState<Set<number> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void fetchOrdersByTable(table.id).then(orders => {
      if (current) setOccupied(new Set(orders.filter(o => o.id !== order.id && !['COMPLETED','CANCELLED','VOIDED'].includes(o.status)).flatMap(o => [...(o.seatNumbers || []), ...o.items.filter(i => !i.isPaid && i.status !== 'CANCELLED').flatMap(i => i.seatNumber ? [i.seatNumber] : [])])));
    }).catch(() => { if (current) setError('Could not load current seat availability'); });
    return () => { current = false; };
  }, [table.id, order.id]);
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="sm:max-w-md">
    <DialogHeader><DialogTitle>Seats for order #{order.orderNumber}</DialogTitle><DialogDescription>Table {table.name}. Select every seat belonging to this group, even if a seat has no dish assigned yet.</DialogDescription></DialogHeader>
    <div className="flex flex-wrap gap-3">{Array.from({ length: table.capacity }, (_, i) => i + 1).map(seat => <Button key={seat} type="button" variant={selected.has(seat) ? 'default' : 'outline'} className="h-12 w-12" disabled={busy || !occupied || occupied.has(seat)} aria-pressed={selected.has(seat)} onClick={() => setSelected(prev => { const next = new Set(prev); next.has(seat) ? next.delete(seat) : next.add(seat); return next; })}>{seat}</Button>)}</div>
    <p className="text-sm text-muted-foreground">Seats occupied by another group are unavailable. Seats with unpaid dishes cannot be removed.</p>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <div className="flex justify-end gap-3"><Button disabled={busy} variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !occupied || selected.size === 0} onClick={async () => {
      setBusy(true); setError('');
      try { await api.patch(`/api/orders/${order.id}/seats`, { seatNumbers: [...selected] }); onSaved(); }
      catch (e) { setError(e instanceof Error ? e.message : 'Could not update seats'); }
      finally { setBusy(false); }
    }}>{busy ? 'Saving…' : 'Save seats'}</Button></div>
  </DialogContent></Dialog>;
}
