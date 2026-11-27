import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, CreditCard, Package, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchActiveOrders, fetchTodayOrders, updateOrderStatus, voidOrder } from '../services/order.service';
import { useAuthStore } from '../store/authStore';
import { getPaymentByOrderId } from '../services/payment.service';
import { useSocketEvent } from '../lib/socket';
import type { Order, Payment } from '../lib/types';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import PaymentConfirmationModal from '../components/PaymentConfirmationModal';
import ReceiptModal from '../components/ReceiptModal';

const typeLabel: Record<string, string> = { DINE_IN: 'Dine in', TAKEAWAY: 'Parcel', DELIVERY: 'Delivery' };
const stepLabel: Record<string, string> = {
  PENDING: 'Waiting', CONFIRMED: 'Accepted', PREPARING: 'Cooking', READY: 'Food ready', SERVED: 'Served',
};
const rupees = (value: number) => `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const time = (value?: string) => value ? new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
const where = (order: Order) => order.tableName ? `Table ${order.tableName}` : typeLabel[order.type] ?? order.type;

/** One place to settle every open bill, alongside settling from Tables. */
export default function BillsPage() {
  const [open, setOpen] = useState<Order[]>();
  const [paid, setPaid] = useState<Order[]>([]);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('ALL');
  const [settling, setSettling] = useState<Order | null>(null);
  const [receipt, setReceipt] = useState<{ order: Order; payment: Payment | null } | null>(null);
  const navigate = useNavigate();
  const role = useAuthStore(state => state.profile?.role || '');
  const canPay = ['ADMIN', 'MANAGER', 'CASHIER'].includes(role);
  const canCancel = ['ADMIN', 'MANAGER'].includes(role);

  async function markServed(order: Order) {
    try { await updateOrderStatus(order.id, 'SERVED', order.tableId ?? undefined); toast.success(`Bill #${order.orderNumber} served`); void load(); }
    catch { toast.error('Could not update the bill'); }
  }
  async function cancelBill(order: Order) {
    if (!confirm(`Cancel bill #${order.orderNumber}? This cannot be undone.`)) return;
    try { await voidOrder(order.id); toast.success(`Bill #${order.orderNumber} cancelled`); void load(); }
    catch { toast.error('Could not cancel the bill'); }
  }

  const load = () => Promise.all([fetchActiveOrders(), fetchTodayOrders()]).then(([active, today]) => {
    setOpen(active.filter(order => !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(order.status)));
    setPaid(today.filter(order => ['COMPLETED', 'CANCELLED', 'VOIDED'].includes(order.status)));
  }).catch(err => toast.error(err.message));
  useEffect(() => {
    void load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, []);
  useSocketEvent('order:new', () => { void load(); });
  useSocketEvent('order:updated', () => { void load(); });

  const matches = (order: Order) => (type === 'ALL' || order.type === type)
    && `${order.orderNumber} ${where(order)} ${order.customerName ?? ''}`.toLowerCase().includes(query.trim().toLowerCase());
  const openBills = (open ?? []).filter(matches);
  const paidBills = paid.filter(matches);
  const unpaidTotal = (open ?? []).reduce((sum, order) => sum + order.totalAmount, 0);

  async function showReceipt(order: Order) {
    const payment = await getPaymentByOrderId(order.id).catch(() => null);
    setReceipt({ order, payment });
  }

  const filters = <div className="flex flex-wrap items-center gap-2">
    <div className="relative min-w-0 flex-1 sm:max-w-xs">
      <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input aria-label="Search bills" placeholder="Bill number, table or name" value={query} onChange={event => setQuery(event.target.value)} className="h-11 pl-10 text-base" />
    </div>
    {['ALL', 'DINE_IN', 'TAKEAWAY', 'DELIVERY'].map(value => <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}
      className={`h-11 rounded-full border px-4 text-sm font-medium transition-colors ${type === value ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}>
      {value === 'ALL' ? 'All' : typeLabel[value]}
    </button>)}
  </div>;

  return <div className="mx-auto max-w-6xl space-y-4">
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-border/80 bg-card p-5"><p className="text-sm text-muted-foreground">Bills to be paid</p><p className="mt-1 text-3xl font-semibold tabular-nums">{open?.length ?? '—'}</p></div>
      <div className="rounded-2xl border border-border/80 bg-card p-5"><p className="text-sm text-muted-foreground">Amount waiting</p><p className="mt-1 text-3xl font-semibold tabular-nums">{rupees(unpaidTotal)}</p></div>
      <div className="col-span-2 rounded-2xl border border-border/80 bg-card p-5 sm:col-span-1"><p className="text-sm text-muted-foreground">Paid today</p><p className="mt-1 text-3xl font-semibold tabular-nums">{paid.filter(order => order.status === 'COMPLETED').length}</p></div>
    </div>

    <Tabs defaultValue="open">
      <TabsList className="h-auto gap-1 p-1">
        <TabsTrigger className="h-10 px-4 text-sm" value="open">To be paid</TabsTrigger>
        <TabsTrigger className="h-10 px-4 text-sm" value="paid">Closed today</TabsTrigger>
      </TabsList>

      <TabsContent value="open" className="space-y-3">
        {filters}
        {!open ? <p className="p-4">Loading</p> : openBills.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-base text-muted-foreground">
          {open.length ? 'No bill matches' : 'All bills are paid'}
        </p> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {openBills.map(order => {
            const lines = order.items.filter(item => item.status !== 'CANCELLED');
            const partPaid = lines.some(item => item.isPaid);
            return <article key={order.id} aria-label={`Bill ${order.orderNumber}`} className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-lg font-semibold">{where(order)}</p>
                  <p className="text-sm text-muted-foreground">Bill #{order.orderNumber} · {time(order.createdAt)}{order.customerName ? ` · ${order.customerName}` : ''}</p>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-sm">{stepLabel[order.status] ?? order.status}</span>
              </div>
              <p className="line-clamp-2 text-sm text-muted-foreground">{lines.map(item => `${item.quantity} × ${item.menuItemName}`).join(', ')}</p>
              <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
                <div>
                  <p className="text-2xl font-semibold tabular-nums">{rupees(order.totalAmount)}</p>
                  {partPaid && <p className="text-sm text-amber-700 dark:text-amber-400">Part paid</p>}
                </div>
                {canPay && <Button className="h-12 gap-2 px-5 text-base" onClick={() => setSettling(order)}>
                  <CreditCard size={18} /> Take payment
                </Button>}
              </div>
              {(order.status === 'READY' || canCancel) && <div className="flex flex-wrap gap-2">
                {order.status === 'READY' && <Button className="h-10 flex-1 gap-1.5 bg-emerald-600 text-white hover:bg-emerald-500" onClick={() => void markServed(order)}><Check size={16} /> Mark served</Button>}
                {canCancel && <Button variant="ghost" className="h-10 gap-1.5 text-destructive hover:bg-destructive/10" title="Void order" onClick={() => void cancelBill(order)}><Trash2 size={16} /> Cancel bill</Button>}
              </div>}
              {order.tableId && <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="h-10 gap-1.5" onClick={() => navigate(`/orders?bill=${order.id}`)}><Plus size={16} /> Add items</Button>
                <Button variant="outline" className="h-10 gap-1.5" onClick={() => navigate(`/orders?bill=${order.id}&parcel=1`)}><Package size={16} /> Add parcel items</Button>
              </div>}
            </article>;
          })}
        </div>}
      </TabsContent>

      <TabsContent value="paid" className="space-y-3">
        {filters}
        {paidBills.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-base text-muted-foreground">No closed bills yet today</p> :
          <ul className="divide-y rounded-2xl border border-border/80 bg-card">
            {paidBills.map(order => <li key={order.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-base font-medium">{where(order)} · Bill #{order.orderNumber}</p>
                <p className="text-sm text-muted-foreground">{time(order.updatedAt ?? order.createdAt)}{order.customerName ? ` · ${order.customerName}` : ''}</p>
              </div>
              <span className="text-lg font-semibold tabular-nums">{rupees(order.totalAmount)}</span>
              {order.status === 'COMPLETED'
                ? <Button variant="outline" className="h-11 gap-2" onClick={() => void showReceipt(order)}><Receipt size={16} /> Receipt</Button>
                : <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-semibold text-red-900 dark:bg-red-900/40 dark:text-red-200">Cancelled</span>}
            </li>)}
          </ul>}
      </TabsContent>
    </Tabs>

    {settling && <PaymentConfirmationModal order={settling} onClose={() => setSettling(null)} onSettled={payment => {
      setReceipt({ order: settling, payment });
      setSettling(null);
      toast.success('Payment saved');
      void load();
    }} />}
    {receipt && <ReceiptModal order={receipt.order} payment={receipt.payment} onClose={() => setReceipt(null)} />}
  </div>;
}
