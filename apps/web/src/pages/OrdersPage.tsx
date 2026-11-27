import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus, Minus, Trash2, Search, Send, Receipt,
  ShoppingCart, UtensilsCrossed, Package, Bike,
  ChevronDown, History, Loader2, CreditCard, X, Check,
  Clock, CheckCircle, AlertTriangle, Calendar,
  Scissors, Users, Armchair, Printer,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../lib/api';
import { useRestaurantSettings } from '../lib/settings';
import { sectionChargeTotal, type SectionCharge } from '../lib/sectionCharges';
import { fetchCategories, fetchMenuItems } from '../services/menu.service';
import { fetchTables } from '../services/table.service';
import {
  createOrder, fetchTodayOrders, fetchActiveOrders, updateOrderStatus, voidOrder,
} from '../services/order.service';
import { getPaymentByOrderId } from '../services/payment.service';
import { useAuthStore } from '../store/authStore';
import { useSocketEvent } from '../lib/socket';
import ReceiptModal from '../components/ReceiptModal';
import PaymentConfirmationModal from '../components/PaymentConfirmationModal';
import FoodLeftDialog from '../components/FoodLeftDialog';
import MenuImage from '../components/MenuImage';
import DailyPriceBoardModal from '../components/DailyPriceBoardModal';
import { printSeatBill } from '../lib/kitchenTicket';
import type { MenuCategory, MenuItem, Table, Order, OrderItem, Payment } from '../lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogDescription,
  DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { unitName } from '../lib/units';
import {
  Sheet, SheetContent, SheetDescription,
  SheetHeader, SheetTitle,
} from '@/components/ui/sheet';


type OrderType = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';

const ORDER_TYPE_CONFIG = {
  DINE_IN:  { label: 'Dine in',   icon: UtensilsCrossed },
  TAKEAWAY: { label: 'Parcel',  icon: Package },
  DELIVERY: { label: 'Delivery',  icon: Bike },
};

const STATUS_VARIANT: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; color?: string }> = {
  PENDING:   { label: 'Waiting',   variant: 'outline', color: '#f59e0b' },
  CONFIRMED: { label: 'Accepted', variant: 'secondary', color: '#6366f1' },
  PREPARING: { label: 'Cooking', variant: 'default', color: '#f97316' },
  READY:     { label: 'Ready to serve',     variant: 'default', color: '#22c55e' },
  SERVED:    { label: 'Served',    variant: 'secondary' },
  COMPLETED: { label: 'Paid', variant: 'secondary' },
  CANCELLED: { label: 'Cancelled', variant: 'destructive' },
  VOIDED:    { label: 'Cancelled', variant: 'destructive' },
};

interface CartItem {
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  note?: string;
  seatNumber?: number | null; // null = shared / unassigned
  isParcel?: boolean; // pack this line to take away
}

// ── Table Selector Dialog ────────────────────────────────────────────────────
function TableSelector({
  open,
  tables,
  orders,
  selected,
  onSelect,
  onClose,
}: {
  open: boolean;
  tables: Table[];
  orders: Order[];
  selected: string;
  onSelect: (t: Table) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'available' | 'occupied'>('available');
  const available = tables.filter(t => t.status === 'AVAILABLE');
  const occupied = tables.filter(t => t.status === 'OCCUPIED');
  const currentList = tab === 'available' ? available : occupied;
  const sections = [...new Set(currentList.map(t => t.floorSection ?? 'General'))];

  // Who is sitting at a busy table, and how many seats are still free.
  const tableInfo = (t: Table) => {
    const open = orders.filter(o => o.tableId === t.id && !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status));
    const taken = new Set(open.flatMap(o => o.seatNumbers?.length ? o.seatNumbers : Array.from({ length: t.capacity }, (_, i) => i + 1)));
    return { open, free: Math.max(0, t.capacity - taken.size), total: open.reduce((sum, o) => sum + o.totalAmount, 0) };
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="text-xl">Choose a table</DialogTitle>
          <DialogDescription className="text-base">
            Pick a free table for new guests, or a busy table to add to its bill.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Tables">
          {([['available', `Free tables (${available.length})`], ['occupied', `Busy tables (${occupied.length})`]] as const).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
              className={`h-11 rounded-lg text-base font-semibold transition-colors cursor-pointer ${tab === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-4 py-1 max-h-[60vh] overflow-y-auto pr-1">
          {currentList.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Armchair size={28} className="mx-auto mb-2 text-muted-foreground/60" />
              <p className="text-base">{tab === 'available' ? 'No free tables right now' : 'No busy tables'}</p>
            </div>
          ) : sections.map(section => (
            <div key={section} className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">{section}</p>
              <div className={`grid gap-2 ${tab === 'available' ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
                {currentList.filter(t => (t.floorSection ?? 'General') === section).map(t => {
                  const isSelected = selected === t.id;
                  if (t.status !== 'OCCUPIED') {
                    return <button key={t.id} type="button" onClick={() => { onSelect(t); onClose(); }}
                      className={`flex h-16 flex-col items-center justify-center rounded-xl border-2 p-2 transition-colors cursor-pointer ${isSelected ? 'border-primary bg-primary/10' : 'border-emerald-500/40 bg-card hover:bg-emerald-500/10'}`}>
                      <span className="text-base font-semibold leading-tight">{t.name}</span>
                      <span className="text-sm text-muted-foreground">{t.capacity} seats</span>
                    </button>;
                  }
                  const info = tableInfo(t);
                  return <button key={t.id} type="button" onClick={() => { onSelect(t); onClose(); }}
                    className={`rounded-xl border-2 bg-card p-3 text-left transition-colors cursor-pointer ${isSelected ? 'border-primary bg-primary/10' : 'border-amber-500/50 hover:bg-amber-500/10'}`}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-lg font-semibold">{t.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${info.free ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200' : 'bg-muted text-muted-foreground'}`}>
                        {info.free ? `${info.free} of ${t.capacity} seats free` : 'Full'}
                      </span>
                    </span>
                    {info.open.length ? info.open.slice(0, 2).map(o => (
                      <span key={o.id} className="mt-1 block truncate text-sm text-muted-foreground">
                        Bill #{o.orderNumber} · {o.customerName || 'Guest'} · ₹{o.totalAmount.toFixed(0)}
                      </span>
                    )) : <span className="mt-1 block text-sm text-muted-foreground">No open bill</span>}
                    {info.open.length > 2 && <span className="block text-sm text-muted-foreground">+{info.open.length - 2} more bills</span>}
                    <span className="mt-2 block text-sm font-medium text-primary">{info.free ? 'Add items or seat new guests' : 'Add items to a bill'}</span>
                  </button>;
                })}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Seat colors (shared by table-split section + cart badges) ───────────────
const MENU_SECTIONS = [
  { key: 'READY', title: (meal: string | null) => meal ? `Ready now for ${meal}` : 'Ready now', hint: 'cooked and waiting' },
  { key: 'MADE_TO_ORDER', title: () => 'Made when you order', hint: 'cooked fresh after the order' },
  { key: 'LEFTOVER', title: () => 'Left from earlier', hint: 'still fresh, sell these first' },
] as const;

/** At or below this many plates left, a dish is shown as running low. */
const LOW_PORTIONS = 5;

/** "at 3:30 pm (in 1 h 20 min)" for a start that is `minutes` from now. */
function startsAt(minutes: number) {
  const at = new Date(Date.now() + minutes * 60000).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const wait = minutes >= 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
  return `at ${at} (in ${wait})`;
}

const SEAT_COLORS = [
  '#6366f1','#f59e0b','#10b981','#ef4444','#3b82f6',
  '#a855f7','#ec4899','#14b8a6','#f97316',
];

// ── Main OrdersPage Component ───────────────────────────────────────────────
export default function OrdersPage() {
  const { taxRate, showPrepTime } = useRestaurantSettings();
  const { profile } = useAuthStore();
  const isWaiter = profile?.role === 'WAITER';
  const canSettle = ['ADMIN', 'MANAGER', 'CASHIER'].includes(profile?.role || '');
  const [settlementOrder, setSettlementOrder] = useState<Order | null>(null);
  const [mobilePanel, setMobilePanel] = useState<'menu' | 'cart'>('cart');
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [sectionCharges, setSectionCharges] = useState<SectionCharge[]>([]);
  const [todayOrders, setTodayOrders] = useState<Order[]>([]);
  const [activeSeatOrders, setActiveSeatOrders] = useState<Order[]>([]);
  const refreshSeats = () => { void fetchActiveOrders().then(setActiveSeatOrders); };
  useEffect(() => { refreshSeats(); }, []);
  useSocketEvent('order:new', refreshSeats);
  useSocketEvent('order:updated', refreshSeats);
  useSocketEvent('order:updated', () => { void fetchTodayOrders().then(setTodayOrders); });
  useSocketEvent('order:statusChanged', refreshSeats);
  useSocketEvent('payment:completed', refreshSeats);
  useSocketEvent('connect', refreshSeats);

  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const location = useLocation();
  const [orderType, setOrderType] = useState<OrderType>('DINE_IN');
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [existingBillId, setExistingBillId] = useState('');
  const existingBill = activeSeatOrders.find(o => o.id === existingBillId && o.tableId === selectedTable?.id);

  // Opened from Bills or Today's orders: preselect the table and bill so new dishes join it.
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [parcelMode, setParcelMode] = useState(false);
  useEffect(() => {
    const billId = params.get('bill');
    if (!billId || !tables.length || !activeSeatOrders.length) return;
    const bill = activeSeatOrders.find(o => o.id === billId);
    const table = bill && tables.find(t => t.id === bill.tableId);
    if (bill && table) {
      setOrderType('DINE_IN');
      setSelectedTable(table);
      setSelectedSeats(new Set());
      setExistingBillId(bill.id);
      setParcelMode(params.get('parcel') === '1');
      setMobilePanel('menu');
    } else if (bill) {
      toast.error('That bill has no table. Add dishes as a new parcel order.');
    }
    navigate('/orders', { replace: true });
  }, [params, tables, activeSeatOrders]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [foodLeftOpen, setFoodLeftOpen] = useState(false);
  const [mealNow, setMealNow] = useState<{ meal: string | null; nextMeal: string | null; minutesLeft: number | null }>();
  useEffect(() => {
    const load = () => api.get<{ meal: string | null; nextMeal: string | null; minutesLeft: number | null }>('/api/menu/meal-now').then(setMealNow).catch(() => undefined);
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, []);
  const [orderNote, setOrderNote] = useState('');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [placing, setPlacing] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [showTableSelector, setShowTableSelector] = useState(false);
  const [showDailyBoard, setShowDailyBoard] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  // selectedSeats: set of seat numbers claimed by THIS customer at this table.
  // Empty = full table (no split). Non-empty = only those seats belong to this order.
  const [selectedSeats, setSelectedSeats] = useState<Set<number>>(new Set());

  // Toggle a seat in/out of the customer's claimed seats
  const toggleSeat = (seat: number) => {
    setSelectedSeats(prev => {
      const next = new Set(prev);
      if (next.has(seat)) next.delete(seat); else next.add(seat);
      return next;
    });
  };

  // Track previous seat count to detect 1→multi transition
  const prevSeatsSizeRef = useRef(0);

  // Seat auto-assignment rules:
  //  • 0 seats selected  → clear all seat assignments (full-table mode)
  //  • Exactly 1 seat    → auto-assign every cart item to that seat
  //  • 1 → 2+ seats      → clear the stale single-seat auto-assignment so the
  //                        user deliberately assigns each item via per-item picker
  //  • Already multi     → don't touch existing manual assignments
  useEffect(() => {
    const prevSize = prevSeatsSizeRef.current;
    prevSeatsSizeRef.current = selectedSeats.size;

    if (selectedSeats.size === 0) {
      clearSeatAssignments();
    } else if (selectedSeats.size === 1) {
      const seat = [...selectedSeats][0];
      setCart(prev => prev.map(c => ({ ...c, seatNumber: seat })));
    } else if (prevSize === 1) {
      // Transitioning from single → multi: wipe the stale auto-assignment
      // so no item is misleadingly locked to the first-clicked seat.
      clearSeatAssignments();
    }
    // Already multi-seat and adding another seat: preserve existing manual assignments
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSeats]);

  // Seat assignment: update a cart item's seatNumber
  const assignSeat = (menuItemId: string, seat: number | null) => {
    setCart(prev => prev.map(c => c.menuItemId === menuItemId ? { ...c, seatNumber: seat } : c));
  };

  // Clear seat assignments when split is disabled or table changes
  const clearSeatAssignments = () => {
    setCart(prev => prev.map(c => ({ ...c, seatNumber: null })));
  };  // Track whether the table selector was opened mid-checkout so we can
  // auto-submit the order immediately after the user picks a table.
  const pendingSubmitRef = useRef<{ payImmediately: boolean } | null>(null);

  useEffect(() => {
    const targetTableId = (location.state as any)?.tableId;
    if (targetTableId && tables.length > 0) {
      const match = tables.find(t => t.id === targetTableId);
      if (match) {
        setSelectedTable(match);
        setOrderType('DINE_IN');
      }
    }
  }, [location.state, tables]);

  const loadData = useCallback(async () => {
    try {
      const [cats, menuItems, tbls, orders, charges] = await Promise.all([
        fetchCategories(),
        fetchMenuItems(true),
        fetchTables(),
        fetchTodayOrders(),
        api.get<SectionCharge[]>('/api/section-charges'),
      ]);
      setCategories(cats);
      setItems(menuItems);
      setTables(tbls);
      setTodayOrders(orders);
      setSectionCharges(charges);
    } catch {
      toast.error('Failed to load menu data');
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useSocketEvent('order:new', () => { fetchTodayOrders().then(setTodayOrders); fetchTables().then(setTables); });
  useSocketEvent('order:statusChanged', () => { fetchTodayOrders().then(setTodayOrders); });
  useSocketEvent('payment:completed', () => { fetchTodayOrders().then(setTodayOrders); fetchTables().then(setTables); });
  useSocketEvent('table:updated', () => { fetchTables().then(setTables); });
  useSocketEvent('menu:updated', () => { fetchMenuItems(true).then(setItems).catch(console.error); });
  useEffect(() => {
    const timer = setInterval(() => fetchMenuItems(true).then(setItems).catch(console.error), 15000);
    return () => clearInterval(timer);
  }, []);

  // Never let the bill hold more plates than the kitchen has ready.
  const portionsLeft = (menuItemId: string) => items.find(item => item.id === menuItemId)?.portions ?? null;
  const addToCart = (item: MenuItem) => {
    if (!item.isAvailable || item.portions === 0) { toast.error(`${item.name} is sold out`); return; }
    const inCart = cart.find(c => c.menuItemId === item.id)?.quantity ?? 0;
    if (item.portions != null && inCart >= item.portions) { toast.error(`Only ${item.portions} ${unitName(item.stockUnit)} of ${item.name} left`); return; }
    const unitPrice = item.effectivePrice ?? item.price;
    setCart(prev => {
      const idx = prev.findIndex(c => c.menuItemId === item.id);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { menuItemId: item.id, name: item.name, unitPrice, quantity: 1, isParcel: parcelMode && orderType === 'DINE_IN' }];
    });
  };

  const updateQty = (menuItemId: string, delta: number) => {
    const left = portionsLeft(menuItemId);
    const current = cart.find(c => c.menuItemId === menuItemId)?.quantity ?? 0;
    if (delta > 0 && left != null && current + delta > left) { toast.error(`Only ${left} ${unitName(items.find(item => item.id === menuItemId)?.stockUnit)} left`); return; }
    setCart(prev =>
      prev
        .map(c => c.menuItemId === menuItemId ? { ...c, quantity: c.quantity + delta } : c)
        .filter(c => c.quantity > 0)
    );
  };

  const removeFromCart = (menuItemId: string) => {
    setCart(prev => prev.filter(c => c.menuItemId !== menuItemId));
  };

  const clearCart = () => setCart([]);

  const subtotal = cart.reduce((acc, c) => acc + c.unitPrice * c.quantity, 0);
  const taxAmount = (subtotal * taxRate) / 100;
  const extraCharges = orderType === 'DINE_IN' && cart.length > 0 ? sectionChargeTotal(sectionCharges, subtotal, selectedTable?.floorSection) : 0;
  const total = Math.round((subtotal + taxAmount + extraCharges) * 100) / 100;
  const needsSeatSelection = orderType === 'DINE_IN' && selectedTable !== null && selectedSeats.size === 0 && activeSeatOrders.some(o => o.tableId === selectedTable.id && !['COMPLETED','CANCELLED','VOIDED'].includes(o.status));

  // ── Core order submission — accepts explicit table to avoid stale state ──
  // A dine-in bill where every dish is packed and no table is chosen is just a parcel order.
  const allParcel = cart.length > 0 && cart.every(c => c.isParcel);
  const parcelOnly = orderType === 'DINE_IN' && !selectedTable && !existingBillId && allParcel;
  const sendType: OrderType = parcelOnly ? 'TAKEAWAY' : orderType;

  const submitOrder = async (table: Table | null, payImmediately: boolean) => {
    setPlacing(true);
    try {
      if (existingBillId && orderType === 'DINE_IN') {
        if (!existingBill || orderType !== 'DINE_IN') throw new Error('This bill is no longer active. Select the customer again.');
        await api.post(`/api/orders/${existingBill.id}/items`, { items: cart.map(c => ({
          menuItemId: c.menuItemId, quantity: c.quantity, isParcel: !!c.isParcel, note: [c.note, orderNote].filter(Boolean).join(' · ') || undefined,
          seatNumber: existingBill.seatNumbers?.includes(c.seatNumber ?? -1) ? c.seatNumber : existingBill.seatNumbers?.length === 1 ? existingBill.seatNumbers[0] : null,
        })) });
        toast.success(`New items sent to kitchen on bill #${existingBill.orderNumber}`);
        clearCart(); setOrderNote(''); setExistingBillId(''); setSelectedTable(null); setSelectedSeats(new Set());
        void fetchTodayOrders().then(setTodayOrders); void fetchTables().then(setTables); refreshSeats();
        return;
      }
      const fullTable = !!table && selectedSeats.size === table.capacity;
      const seatList = fullTable ? [] : [...selectedSeats].sort((a, b) => a - b);

      // Build final items — if seats are selected but items have no seatNumber,
      // distribute them round-robin across the selected seats so the billing
      // badge reflects all claimed seats correctly.
      const finalItems = cart.map((c, idx) => {
        let seatNumber = fullTable ? null : c.seatNumber ?? null;
        if (seatNumber === null && seatList.length > 0) {
          seatNumber = seatList[idx % seatList.length];
        }
        return { menuItemId: c.menuItemId, quantity: c.quantity, note: c.note, seatNumber, isParcel: sendType === 'DINE_IN' ? !!c.isParcel : false };
      });

      const newOrder = await createOrder({
        type: sendType,
        seatNumbers: sendType === 'DINE_IN' ? seatList : [],
        tableId: sendType === 'DINE_IN' ? table?.id : undefined,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.replace(/[\s-]/g, '') || undefined,
        note: orderNote.trim() || undefined,
        items: finalItems,
      });

      const tableLabel = table ? `Table ${table.name}` : orderType.replace('_', ' ');
      if (sendType === 'DINE_IN') {
        toast.success(`Order #${newOrder.orderNumber} sent to the kitchen. ${tableLabel} is now busy`);
      } else {
        toast.success(`Order #${newOrder.orderNumber} sent to the kitchen`);
      }

      clearCart();
      setSelectedTable(null);
      setCustomerName('');
      setCustomerPhone('');
      setOrderNote('');
      setSelectedSeats(new Set());
      fetchTodayOrders().then(setTodayOrders);
      fetchTables().then(setTables);
      refreshSeats();

      if (payImmediately) {
        if (canSettle) setSettlementOrder(newOrder);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to place order');
      refreshSeats();
    } finally {
      setPlacing(false);
    }
  };

  const handlePlaceOrder = async (payImmediately = false) => {
    if (cart.length === 0) return;
    if (!existingBillId && needsSeatSelection) { toast.error('Select the available seats for this group before sending the order'); return; }
    if (orderType === 'DINE_IN' && !selectedTable && !parcelOnly) {
      // Remember intent — auto-submit once the user picks a table
      pendingSubmitRef.current = { payImmediately };
      setShowTableSelector(true);
      return;
    }
    await submitOrder(selectedTable, payImmediately);
  };

  // Called when user picks a table from the dialog
  const handleTableSelect = (table: Table) => {
    setExistingBillId('');
    setParcelMode(false);
    setSelectedTable(table);
    setSelectedSeats(new Set());
    clearSeatAssignments();

    const pending = pendingSubmitRef.current;
    if (pending !== null) {
      pendingSubmitRef.current = null;
      setMobilePanel('cart');
      toast('Choose the seats for this group, then send the order.');
    }
  };

  const handleVoid = async (order: Order) => {
    if (!confirm(`Are you sure you want to void order #${order.orderNumber}?`)) return;
    try {
      await voidOrder(order.id, 'Voided by staff');
      toast.success('Order voided');
      fetchTodayOrders().then(setTodayOrders);
      fetchTables().then(setTables);
    } catch {
      toast.error('Failed to void order');
    }
  };

  const handleViewReceipt = async (order: Order) => {
    try {
      const payment = await getPaymentByOrderId(order.id);
      setReceiptOrder(order);
      setReceiptPayment(payment);
    } catch {
      setReceiptOrder(order);
      setReceiptPayment(null);
    }
  };

  // Only groups with something to sell right now get a button.
  const sellableCategories = categories.filter(cat => items.some(item => item.categoryId === cat.id));
  const platesLeft = items.reduce((sum, item) => sum + (item.portions ?? 0), 0);
  const runningLow = items
    .filter(item => item.portions != null && item.portions <= LOW_PORTIONS && item.isAvailable !== false)
    .sort((a, b) => (a.portions ?? 0) - (b.portions ?? 0));
  const filteredItems = items.filter(i => {
    const matchesCat = activeCategory === 'all' || i.categoryId === activeCategory;
    const matchesSearch = i.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  });

  const activeOrdersCount = todayOrders.filter(o => !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status)).length;

  return (
    <div className="orders-layout flex flex-col lg:flex-row gap-3 sm:gap-4 h-full min-h-0 overflow-hidden">
      <div className="lg:hidden grid grid-cols-2 gap-2 shrink-0" aria-label="Order panels">
        <Button className="h-11 rounded-xl" variant={mobilePanel === 'cart' ? 'default' : 'outline'} aria-pressed={mobilePanel === 'cart'} onClick={() => setMobilePanel('cart')}>Table & order ({cart.reduce((sum, item) => sum + item.quantity, 0)})</Button>
        <Button className="h-11 rounded-xl" variant={mobilePanel === 'menu' ? 'default' : 'outline'} aria-pressed={mobilePanel === 'menu'} onClick={() => setMobilePanel('menu')}>Add items</Button>
      </div>
      {/* Left Menu / Food Catalog Panel */}
      <div className={`${mobilePanel === 'menu' ? 'flex' : 'hidden'} lg:flex flex-1 flex-col gap-3 min-w-0 min-h-0 overflow-hidden`}>
        {/* Top bar: Category tabs & History toggle */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 flex-shrink-0 min-w-0">
          <select aria-label="Menu category" value={activeCategory} onChange={e => setActiveCategory(e.target.value)} className="lg:hidden h-11 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-sm">
            <option value="all">All menu categories</option>
            {sellableCategories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
          </select>
          <div className="hidden lg:flex gap-2 overflow-x-auto flex-1 no-scrollbar py-1">
            <Button
              variant={activeCategory === 'all' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setActiveCategory('all')}
              className={`rounded-xl h-11 text-sm font-semibold px-4 shrink-0 transition-colors ${
                activeCategory === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card/80 border-border/80 hover:bg-muted/60'
              }`}
            >
              All dishes
            </Button>
            {sellableCategories.map(cat => (
              <Button
                key={cat.id}
                variant={activeCategory === cat.id ? 'default' : 'outline'}
                size="sm"
                onClick={() => setActiveCategory(cat.id)}
                className={`rounded-xl h-11 text-sm font-semibold px-4 shrink-0 gap-2 transition-colors ${
                  activeCategory === cat.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-card/80 border-border/80 hover:bg-muted/60'
                }`}
              >
                <span>{cat.name}</span>
              </Button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowDailyBoard(true)}
            className="h-11 shrink-0 text-xs sm:text-sm gap-2 font-bold px-3 rounded-xl border-border/80 bg-card/80 text-muted-foreground hover:text-foreground cursor-pointer"
            title="See or change today's prices"
          >
            <Calendar size={16} className="text-primary" />
            <span className="hidden md:inline">Today's prices</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/bills')}
            className="h-11 shrink-0 gap-2 px-4 rounded-xl border-2 border-primary text-primary bg-primary/5 hover:bg-primary/10 text-sm font-semibold cursor-pointer"
          >
            <History size={18} />
            <span>Bills</span>
            {activeOrdersCount > 0 && (
              <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums" aria-label={`${activeOrdersCount} open`}>
                {activeOrdersCount}
              </span>
            )}
          </Button>
        </div>

        {/* Search filter input */}
        <div className="relative flex-shrink-0">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            placeholder="Search dishes"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="pl-10 h-11 bg-card/80 text-sm rounded-xl border-border/80"
          />
        </div>

        <div role="status" aria-label="Meal now" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border/80 bg-card px-4 py-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <UtensilsCrossed size={18} className="text-primary" />
            <span className="text-base">{mealNow?.meal ? <>Now serving <strong className="font-semibold">{mealNow.meal}</strong></> : 'Serving all day'}</span>
          </div>
          {mealNow?.nextMeal && mealNow.minutesLeft != null && (
            <span className={`text-sm ${mealNow.minutesLeft <= 60 ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>
              {mealNow.nextMeal} starts {startsAt(mealNow.minutesLeft)}
            </span>
          )}
          {items.some(item => item.portions != null) && <span className="text-sm text-muted-foreground">
            {platesLeft} cooked items left{runningLow.length > 0 && <span className="font-medium text-amber-700 dark:text-amber-400"> · {runningLow.length} running low</span>}
          </span>}
          <Button variant="outline" className="h-10 px-4 sm:ml-auto" onClick={() => setFoodLeftOpen(true)}>See food left</Button>
          <FoodLeftDialog open={foodLeftOpen} onOpenChange={setFoodLeftOpen} dishes={items} lowAt={LOW_PORTIONS} />
        </div>

        {items.length === 0 && (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-8 text-center">
            <p className="text-lg font-semibold">No food is ready yet</p>
            <p className="max-w-sm text-base text-muted-foreground">Dishes show here after the kitchen records cooking in Stock → Food cooked. Dishes made fresh for each order show all the time.</p>
          </div>
        )}

        {/* Dishes grouped by how they can be served right now */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 pb-8 space-y-6">
          {filteredItems.length === 0 && items.length > 0 && <p className="rounded-xl border border-dashed p-8 text-center text-base text-muted-foreground">No dish matches. Try another search or group.</p>}
          {MENU_SECTIONS.map(section => {
            const sectionItems = filteredItems.filter(item => (item.section ?? 'READY') === section.key);
            if (!sectionItems.length) return null;
            return <section key={section.key} aria-label={section.title(mealNow?.meal ?? null)} className="space-y-3">
              <div className="flex items-baseline gap-2">
                <h3 className="text-lg font-semibold">{section.title(mealNow?.meal ?? null)}</h3>
                <span className="text-sm text-muted-foreground">{sectionItems.length} · {section.hint}</span>
              </div>
              <div className="grid gap-3.5 auto-rows-max" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 210px), 1fr))' }}>
          {sectionItems.map((item) => {
            const inCartItem = cart.find(c => c.menuItemId === item.id);
            const cartQty = inCartItem?.quantity ?? 0;
            const prepTime = item.preparationTime || 10;
            const isAvailable = item.isAvailable !== false && item.portions !== 0;

            return (
              <Card
                key={item.id}
                onClick={() => {
                  if (isAvailable) addToCart(item);
                  else toast.error(`${item.name} is sold out`);
                }}
                className={`min-w-0 cursor-pointer overflow-hidden rounded-2xl border-2 transition-colors duration-200 select-none group flex flex-col justify-between min-h-[260px] ${
                  !isAvailable
                    ? 'opacity-60 bg-muted/40 border-border cursor-not-allowed'
                    : cartQty > 0
                      ? 'border-primary bg-card shadow-lg shadow-primary/10 ring-2 ring-primary/30'
                      : 'border-border/80 bg-card hover:border-primary/50'
                }`}
              >
                {/* Top: Food Image & Waiter Badges */}
                <div className="relative h-32 sm:h-36 w-full overflow-hidden bg-muted shrink-0">
                  {item.imageUrl ? (
                    <>
                      <MenuImage
                        src={item.imageUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                        fallback={<div className="h-full w-full flex items-center justify-center bg-muted text-4xl font-semibold text-muted-foreground/60">{item.name.trim().charAt(0).toUpperCase()}</div>}
                      />
                    </>
                  ) : (
                    <div className="h-full w-full flex items-center justify-center bg-muted text-4xl font-semibold text-muted-foreground/60">{item.name.trim().charAt(0).toUpperCase()}</div>
                  )}

                  {item.imageUrl && <div className="absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/40 to-transparent pointer-events-none" />}

                  {/* Top Left: Dietary Dot (Veg / Non-Veg) & Prep Time */}
                  <div className="absolute top-2.5 inset-x-2.5 flex flex-wrap items-start justify-between gap-1.5 z-10">
                  <div className="flex items-center gap-1.5">
                    {item.isVeg ? (
                      <div className="h-4.5 w-4.5 rounded-sm border-2 border-emerald-500 flex items-center justify-center p-0.5 bg-black/80 shadow-xs" title="Vegetarian">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      </div>
                    ) : (
                      <div className="h-4.5 w-4.5 rounded-sm border-2 border-red-500 flex items-center justify-center p-0.5 bg-black/80 shadow-xs" title="Non-Vegetarian">
                        <span className="h-2 w-2 rounded-full bg-red-500" />
                      </div>
                    )}

                    {/* Waiter Preparation Time Badge */}
                    {showPrepTime && <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md bg-black/75 text-zinc-200 border border-white/20 backdrop-blur-xs">
                      <Clock size={11} className="text-amber-400" /> ~{prepTime}m
                    </span>}
                  </div>

                  {/* Top Right: Real-time Kitchen Availability Badge */}
                  <div className="shrink-0">
                    {!isAvailable ? (
                      <span className="inline-flex items-center gap-1 text-sm font-semibold px-2.5 py-1 rounded-full bg-red-600 text-white">Sold out</span>
                    ) : item.portions != null ? (
                      <span className={`inline-flex items-center text-sm font-semibold px-2.5 py-1 rounded-full ${item.portions <= LOW_PORTIONS ? 'bg-amber-400 text-amber-950' : 'bg-black/70 text-white'}`}>
                        {item.portions <= LOW_PORTIONS ? `Only ${item.portions} ${unitName(item.stockUnit)} left` : `${item.portions} ${unitName(item.stockUnit)} left`}
                      </span>
                    ) : null}
                  </div>
                  </div>
                </div>

                {/* Card Content & Details for Waiters */}
                <div className="min-w-0 p-3.5 flex flex-col justify-between flex-1 gap-2">
                  <div className="space-y-1">
                    <h4 className="font-semibold text-base text-foreground line-clamp-2 leading-snug">
                      {item.name}
                    </h4>
                    {item.description ? (
                      <p className="text-[13px] text-muted-foreground line-clamp-1">
                        {item.description}
                      </p>
                    ) : (
                      <p className="text-[13px] text-muted-foreground/70">
                        {item.isVeg ? 'Vegetarian dish' : 'Non-vegetarian dish'}
                      </p>
                    )}
                    {item.section === 'LEFTOVER' && item.cookedAt && <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Cooked at {new Date(item.cookedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</p>}
                    {item.section === 'MADE_TO_ORDER' && <p className="text-sm text-muted-foreground">Made fresh · about {prepTime} min</p>}
                    {showPrepTime && <div className="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground pt-0.5">
                      <Clock size={12} className="text-primary/70 shrink-0" />
                      <span>Wait time: ~{prepTime} mins</span>
                    </div>}
                  </div>

                  {/* Bottom: Exact Price & Fast Waiter Add Action */}
                  <div className="flex flex-col items-stretch gap-2 pt-2 border-t border-border/60 mt-auto" onClick={e => e.stopPropagation()}>
                    <div className="min-w-0 flex flex-col">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="whitespace-nowrap text-base sm:text-lg font-semibold text-foreground tabular-nums leading-none">
                          ₹{(item.effectivePrice ?? item.price).toFixed(2)}
                        </span>
                        {item.isVariablePrice && (
                          <Badge variant="outline" className="whitespace-nowrap shrink-0 text-xs px-2 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 font-medium">
                            Today's price
                          </Badge>
                        )}
                      </div>
                      {item.isVariablePrice && (item.effectivePrice ?? item.price) !== item.price && (
                        <span className="text-xs text-muted-foreground line-through tabular-nums mt-0.5">
                          Usually ₹{item.price.toFixed(2)}
                        </span>
                      )}
                    </div>

                    {!isAvailable ? (
                      <Badge variant="outline" className="text-xs font-bold text-muted-foreground border-border bg-muted/50 px-2 py-1">
                        Sold Out
                      </Badge>
                    ) : cartQty > 0 ? (
                      <div className="w-full flex items-center justify-between gap-1.5 bg-primary text-primary-foreground rounded-xl p-1 shadow-xs">
                        <button
                          type="button"
                          onClick={() => updateQty(item.id, -1)}
                          className="h-10 w-10 rounded-lg bg-black/20 hover:bg-black/35 flex items-center justify-center transition-colors cursor-pointer"
                          title="Decrease quantity"
                        >
                          <Minus size={18} />
                        </button>
                        <span className="tabular-nums font-semibold text-lg px-1 min-w-6 text-center">
                          {cartQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item.id, 1)}
                          className="h-10 w-10 rounded-lg bg-black/20 hover:bg-black/35 flex items-center justify-center transition-colors cursor-pointer"
                          title="Increase quantity"
                        >
                          <Plus size={18} />
                        </button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => addToCart(item)}
                        className="w-full h-11 px-3 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-semibold text-base gap-1.5 cursor-pointer transition-colors"
                      >
                        <Plus size={18} /> Add
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
              </div>
            </section>;
          })}
        </div>
      </div>

      {mobilePanel === 'menu' && <Button className="lg:hidden shrink-0 h-12 rounded-xl w-full" onClick={() => setMobilePanel('cart')}>Review order · {cart.reduce((sum, item) => sum + item.quantity, 0)} items · ₹{total.toFixed(2)}</Button>}
      <Card className={`${mobilePanel === 'cart' ? 'flex' : 'hidden'} lg:flex w-full lg:w-[380px] xl:w-[420px] flex-1 lg:flex-none flex-col min-h-0 lg:h-full border-border/80 bg-card overflow-hidden shadow-sm rounded-2xl`}>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        {/* Billing Session Header */}
        <div className="p-4 border-b border-border/80 flex flex-col gap-3 bg-muted/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt size={18} className="text-primary" />
              <h3 className="font-semibold text-base text-foreground">{isWaiter ? 'This order' : 'Bill'}</h3>
            </div>
            <div className="flex items-center gap-2">
              {cart.length > 0 && (
                <Badge variant="secondary" className="text-xs font-bold px-2 py-0.5">
                  {cart.reduce((s, c) => s + c.quantity, 0)} items
                </Badge>
              )}
            </div>
          </div>

          {/* Order Type Selector */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-muted/40 rounded-xl border border-border/60">
            {(['DINE_IN', 'TAKEAWAY', 'DELIVERY'] as OrderType[]).map(type => {
              const cfg = ORDER_TYPE_CONFIG[type];
              const Icon = cfg.icon;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    setOrderType(type);
                    // Keep the chosen table and bill so switching back to Dine in restores them.
                  }}
                  className={`flex items-center justify-center gap-1.5 h-11 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                    orderType === type
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
                  }`}
                >
                  <Icon size={16} />
                  {cfg.label}
                </button>
              );
            })}
          </div>

          {/* Table Selector — only for Dine-In */}
          {orderType === 'DINE_IN' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                <span>Table</span>
                {selectedTable && (
                  <span className="text-muted-foreground font-medium">{selectedTable.capacity} seats</span>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowTableSelector(true)}
                className={`w-full justify-between h-11 text-sm font-semibold border-2 rounded-xl transition-colors cursor-pointer ${
                  selectedTable
                    ? 'border-primary/60 bg-primary/10 text-foreground hover:bg-primary/20'
                    : 'border-border bg-background text-foreground hover:bg-muted/60'
                }`}
              >
                <span className="flex items-center gap-2">
                  {selectedTable ? <Armchair size={18} className="text-primary" /> : <Plus size={18} className="text-primary" />}
                  <span>{selectedTable ? `Table ${selectedTable.name}` : 'Choose a table'}</span>
                </span>
                <ChevronDown size={14} className="opacity-60" />
              </Button>

              {selectedTable && <label className="block space-y-2 pt-2"><span className="text-xs font-bold">Who is ordering?</span>
                <select aria-label="Customer bill" value={existingBillId} onChange={e => { setExistingBillId(e.target.value); setSelectedSeats(new Set()); clearSeatAssignments(); }} className="w-full h-11 rounded-xl border bg-background px-3 text-sm">
                  <option value="">New customer / new bill</option>
                  {activeSeatOrders.filter(o => o.tableId === selectedTable.id && !['COMPLETED','CANCELLED','VOIDED'].includes(o.status)).map(o => <option key={o.id} value={o.id}>Add to #{o.orderNumber} · {o.customerName || 'Guest'} · {o.seatNumbers?.length && o.seatNumbers.length < selectedTable.capacity ? `Seats ${o.seatNumbers.join(', ')}` : 'Whole table'}</option>)}
                </select>
                {existingBill && <p className="text-sm text-primary">New items will join bill #{existingBill.orderNumber}. Existing items and reserved seats stay on the same bill.</p>}
                {existingBill && <label className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
                  <input type="checkbox" className="h-5 w-5" checked={parcelMode} onChange={e => {
                    const on = e.target.checked;
                    setParcelMode(on);
                    setCart(prev => prev.map(c => ({ ...c, isParcel: on })));
                  }} />
                  Pack the new dishes as parcel
                </label>}
              </label>}
              {/* Seat selection only applies when creating a new customer group. */}
              {selectedTable && !existingBillId && (() => {
                const cap = selectedTable.capacity;
                // Find which seats are already occupied by OTHER active orders on this table
                const activeTableOrders = activeSeatOrders.filter(o => o.tableId === selectedTable.id && !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status));
                const occupiedByOthers = new Set<number>(
                  activeTableOrders.flatMap(o => [...(o.seatNumbers ?? []), ...(o.items ?? []).filter(i => !i.isPaid && i.status !== 'CANCELLED').map(i => i.seatNumber).filter((s): s is number => s != null)])
                );
                const allSeats = Array.from({ length: cap }, (_, i) => i + 1);
                const freeSeats = allSeats.filter(s => !occupiedByOthers.has(s));
                const hasOccupied = occupiedByOthers.size > 0;
                const isSplitMode = selectedSeats.size > 0;

                return (
                  <div className="space-y-2 px-1 pt-0.5">
                    {/* Label row */}
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-bold text-muted-foreground flex items-center gap-1.5">
                        <Users size={14} /> Seats
                      </span>
                      {isSplitMode && (
                        <button
                          type="button"
                          onClick={() => { setSelectedSeats(new Set()); clearSeatAssignments(); }}
                          className="text-xs font-bold text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded border border-border/60 hover:bg-muted cursor-pointer transition-colors"
                        >Clear seats</button>
                      )}
                    </div>

                    {/* Occupied seats notice */}
                    {hasOccupied && (
                      <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-orange-500/10 border border-orange-500/25">
                        <span className="text-xs font-bold text-orange-400">
                          Seats {[...occupiedByOthers].sort((a,b)=>a-b).join(', ')} are taken by another group
                        </span>
                      </div>
                    )}

                    {/* Only FREE seat pills */}
                    {freeSeats.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {freeSeats.map(seat => {
                          const isSelected = selectedSeats.has(seat);
                          const color = SEAT_COLORS[(seat - 1) % SEAT_COLORS.length];
                          return (
                            <button
                              key={seat}
                              type="button"
                              onClick={() => toggleSeat(seat)}
                              title={isSelected ? `Seat ${seat} — click to deselect` : `Seat ${seat} — click to assign to this customer`}
                              className={`h-11 w-11 rounded-xl text-base font-semibold border-2 transition-colors cursor-pointer select-none flex flex-col items-center justify-center gap-0 ${
                                isSelected
                                  ? 'text-white border-transparent'
                                  : 'border-border/50 text-muted-foreground hover:border-primary/60 hover:text-foreground hover:bg-muted/60'
                              }`}
                              style={isSelected ? { backgroundColor: color, borderColor: color } : {}}
                            >
                              {seat}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs font-bold text-red-400 px-1">
                        All seats on this table are taken
                      </div>
                    )}

                    {/* Status line */}
                    <div className="text-xs text-muted-foreground">
                      {isSplitMode ? (
                        <span>
                          <span className="text-primary font-bold">{selectedSeats.size} seat{selectedSeats.size > 1 ? 's' : ''}</span>
                          {' '}assigned to this customer
                        </span>
                      ) : (
                        <span>
                          {hasOccupied
                            ? 'Tap the free seats for this new customer'
                            : 'Tap seats to give each person their own bill, or skip for one bill for the whole table'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Customer / Party name */}
          <Input
            placeholder={orderType === 'DELIVERY' ? 'Customer name and address' : 'Customer name (optional)'}
            value={customerName}
            onChange={e => setCustomerName(e.target.value)}
            className="h-11 text-sm bg-background rounded-xl border-border/80"
          />
          <Input
            type="tel"
            inputMode="tel"
            aria-label="Customer phone"
            placeholder="Customer phone (optional, for offers)"
            value={customerPhone}
            onChange={e => setCustomerPhone(e.target.value)}
            className="h-11 text-sm bg-background rounded-xl border-border/80"
          />
        </div>

        {/* Cart Item List */}
        <div className="cart-items p-3.5 space-y-2.5">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground py-16">
              <div className="h-16 w-16 rounded-2xl bg-muted/40 flex items-center justify-center mb-3 text-muted-foreground/40">
                <ShoppingCart size={32} />
              </div>
              <p className="text-base font-semibold text-foreground">No dishes added yet</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-[240px]">
                Tap a dish on the left to add it
              </p>
            </div>
          ) : (
            cart.map(item => (
              <div
                key={item.menuItemId}
                className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl border border-border/70 bg-background/60 hover:bg-background/90 transition-colors shadow-2xs"
              >
                <div className="min-w-0 flex-1 sm:pr-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-base font-semibold text-foreground break-words whitespace-normal">{item.name}</p>
                    {item.seatNumber != null && (
                      <span
                        className="text-xs font-semibold px-1.5 py-0.5 rounded-md text-white shrink-0"
                        style={{ backgroundColor: SEAT_COLORS[(item.seatNumber - 1) % SEAT_COLORS.length] }}
                      >S{item.seatNumber}</span>
                    )}
                  </div>
                  <p className="text-base font-semibold text-foreground mt-0.5 tabular-nums">
                    ₹{(item.unitPrice * item.quantity).toFixed(2)}
                  </p>
                  {orderType === 'DINE_IN' && (
                    <button type="button" aria-pressed={!!item.isParcel} aria-label={`Pack ${item.name} as parcel`}
                      onClick={() => setCart(prev => prev.map(c => c.menuItemId === item.menuItemId ? { ...c, isParcel: !c.isParcel } : c))}
                      className={`mt-1.5 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors ${item.isParcel ? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200' : 'border-border text-muted-foreground hover:bg-muted'}`}>
                      <Package size={14} /> {item.isParcel ? 'Parcel' : 'Eat here'}
                    </button>
                  )}
                </div>

                <div className="flex self-end sm:self-auto items-center gap-1.5 shrink-0">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 rounded-lg bg-card border-border/80 hover:bg-muted cursor-pointer"
                    onClick={() => updateQty(item.menuItemId, -1)}
                  >
                    <Minus size={18} />
                  </Button>
                  <span className="w-8 text-center text-lg font-semibold text-foreground tabular-nums">
                    {item.quantity}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 rounded-lg bg-card border-border/80 hover:bg-muted cursor-pointer"
                    onClick={() => updateQty(item.menuItemId, 1)}
                  >
                    <Plus size={18} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 ml-1 cursor-pointer"
                    onClick={() => removeFromCart(item.menuItemId)}
                    title="Remove item"
                  >
                    <Trash2 size={18} />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Per-seat summary strip — shown when seats are assigned */}
        {selectedSeats.size > 0 && cart.some(c => c.seatNumber != null) && (() => {
          const TAX = taxRate / 100;
          const assignedSeats = [...new Set(cart.map(c => c.seatNumber).filter((s): s is number => s != null))].sort((a,b) => a - b);
          const restName = (() => { try { return (JSON.parse(localStorage.getItem('pos_settings') ?? '{}') as any).restaurantName ?? 'Restaurant'; } catch { return 'Restaurant'; } })();
          return (
            <div className="px-3.5 pb-2 pt-2 border-t border-border/60 space-y-1.5">
              <p className="text-sm font-semibold text-muted-foreground">Bill for each seat</p>
              <div className="flex flex-col gap-1">
                {assignedSeats.map(seat => {
                  const seatItems = cart.filter(c => c.seatNumber === seat);
                  const sub = seatItems.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
                  const seatCharges = subtotal > 0 ? extraCharges * sub / subtotal : 0;
                  const total = Math.round((sub * (1 + TAX) + seatCharges) * 100) / 100;
                  const color = SEAT_COLORS[(seat - 1) % SEAT_COLORS.length];
                  return (
                    <div key={seat} className="flex items-center justify-between rounded-lg px-2.5 py-1.5 border" style={{ borderColor: color + '44', backgroundColor: color + '0d' }}>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13px] font-semibold shrink-0" style={{ color }}>Seat {seat}</span>
                        <span className="text-xs text-muted-foreground truncate">{seatItems.map(i => `${i.name}×${i.quantity}`).join(', ')}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[13px] font-semibold tabular-nums" style={{ color }}>₹{total.toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => printSeatBill({ items: seatItems, seatNumber: seat, tableName: selectedTable?.name, restName, sub, tax: sub * TAX, extraCharges: seatCharges, total })}
                          className="h-8 px-2 inline-flex items-center gap-1 rounded-lg text-sm border border-border/60 text-muted-foreground hover:bg-muted cursor-pointer"
                          title={`Print seat ${seat} bill`}
                        ><Printer size={14} /> Print</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        </div>
        {/* Actions remain outside the scrolling table, seats and item list. */}
        <div className="shrink-0 p-3 sm:p-4 border-t border-border/80 bg-card space-y-2">
          <Button variant="outline" className="lg:hidden w-full h-11" onClick={() => setMobilePanel('menu')}>Add more items</Button>
          {cart.length > 0 && (
            <Input
              placeholder="Note for the kitchen (optional)"
              value={orderNote}
              onChange={e => setOrderNote(e.target.value)}
              className="h-11 text-sm bg-background rounded-xl border-border/80"
            />
          )}

          {extraCharges > 0 && <div className="flex justify-between text-xs text-muted-foreground">
            <span>Area charge included</span><span>₹{extraCharges.toFixed(2)}</span>
          </div>}
          <div className="flex items-center justify-between py-1">
            <span className="text-base text-muted-foreground">
              Total · {cart.reduce((s, c) => s + c.quantity, 0)} items
            </span>
            <span className="text-2xl sm:text-3xl font-semibold text-foreground tabular-nums">
              ₹{total.toFixed(2)}
            </span>
          </div>

          <div className="flex gap-2">
            {cart.length > 0 && (
              <Button
                variant="outline"
                size="icon"
                onClick={clearCart}
                className="h-12 w-12 shrink-0 rounded-xl border-border/80 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                title="Remove all dishes"
              >
                <Trash2 size={18} />
              </Button>
            )}

            <Button
              className="flex-1 h-14 font-semibold gap-2 text-base rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground cursor-pointer min-w-0"
              onClick={() => handlePlaceOrder(false)}
              disabled={cart.length === 0 || placing || (orderType === 'DINE_IN' && !existingBillId && needsSeatSelection)}
            >
              {placing ? (
                <><Loader2 size={16} className="animate-spin shrink-0" /><span className="truncate">Sending</span></>
              ) : (
                <><Send size={18} /><span>Send to kitchen</span></>
              )}
            </Button>
            {orderType === 'DINE_IN' && !isWaiter && <Button
              variant="outline"
              title="Make the bill now without sending to the kitchen"
              className="h-14 px-4 gap-2 shrink-0 rounded-xl text-base font-semibold border-border hover:bg-muted cursor-pointer"
              onClick={() => handlePlaceOrder(true)}
              disabled={cart.length === 0 || placing}
            >
              <CreditCard size={18} /><span>Bill now</span>
            </Button>}
          </div>

          {/* Contextual help text */}
          <p className="text-sm text-center">
            {parcelOnly && <span className="text-muted-foreground">All dishes are parcel, so no table is needed</span>}
            {orderType === 'DINE_IN' && !selectedTable && !parcelOnly && (
              <span className="text-amber-700 dark:text-amber-400 font-medium">Choose a table first</span>
            )}
            {orderType === 'DINE_IN' && selectedTable && (
              <span className="text-muted-foreground">Food will be made for <strong>Table {selectedTable.name}</strong>. {isWaiter ? 'The cashier takes payment.' : 'Take payment when the customer leaves.'}</span>
            )}
            {orderType === 'TAKEAWAY' && (
              <span className="text-muted-foreground">Parcel goes to the kitchen first. Take payment from Bills when it is packed.</span>
            )}
            {orderType === 'DELIVERY' && (
              <span className="text-muted-foreground">Delivery goes to the kitchen first. Settle it from Bills when the money comes in.</span>
            )}
          </p>
        </div>
      </Card>

      {/* Split Bill Dialog */}
      {/* (replaced by inline split in table section) */}

      {/* Table Selector Dialog */}
      <TableSelector
        open={showTableSelector}
        tables={tables}
        orders={activeSeatOrders}
        selected={selectedTable?.id ?? ''}
        onSelect={handleTableSelect}
        onClose={() => setShowTableSelector(false)}
      />

      {/* Receipt Modal */}
      {settlementOrder && canSettle && <PaymentConfirmationModal order={settlementOrder} onClose={() => setSettlementOrder(null)} onSettled={(payment) => { setReceiptOrder(settlementOrder); setReceiptPayment(payment); setSettlementOrder(null); toast.success('Payment recorded'); void loadData(); refreshSeats(); }} />}
      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          payment={receiptPayment}
          onClose={() => { setReceiptOrder(null); setReceiptPayment(null); }}
        />
      )}

      {/* Daily Price Board Modal */}
      <DailyPriceBoardModal
        open={showDailyBoard}
        onClose={() => setShowDailyBoard(false)}
        onPricesUpdated={() => fetchMenuItems(true).then(setItems).catch(console.error)}
      />
    </div>
  );
}
