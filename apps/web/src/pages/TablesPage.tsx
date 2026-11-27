import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, Pencil, Trash2, LayoutGrid, Map,
  Users, Database, CheckCircle, Clock, Sparkles, MoreHorizontal,
  Layers, Wand2, Receipt, ArrowRight, UtensilsCrossed, Calendar,
  ShoppingBag, Check, CreditCard, PlusCircle, Armchair,
} from 'lucide-react';

import toast from 'react-hot-toast';
import {
  subscribeToTables, fetchTables, createTable, updateTable,
  updateTableStatus, deleteTable, seedTables,
} from '../services/table.service';
import {
  fetchOrdersByTable, fetchActiveOrders, subscribeToActiveOrders,
} from '../services/order.service';
import { updateExtraCharges } from '../services/order.service';

import { getPaymentByOrderId } from '../services/payment.service';
import { useSocketEvent } from '../lib/socket';
import { printSeatBill } from '../lib/kitchenTicket';
import ReceiptModal from '../components/ReceiptModal';
import PaymentConfirmationModal from '../components/PaymentConfirmationModal';
import { seatBalance } from '../lib/billBalances';
import SeatReservationModal from '../components/SeatReservationModal';
import { useAuthStore } from '../store/authStore';
import type { Table, Order, Payment } from '../lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet, SheetContent, SheetDescription,
  SheetHeader, SheetTitle, SheetFooter,
} from '@/components/ui/sheet';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// ── Status config ───────────────────────────────────────────────────────────
const STATUS_CONFIG = {
  AVAILABLE: { label: 'Free', color: '#22c55e', icon: CheckCircle, bg: 'rgba(34,197,94,0.14)', variant: 'default' as const },
  OCCUPIED:  { label: 'Busy',      color: '#f97316', icon: Clock,        bg: 'rgba(249,115,22,0.14)', variant: 'secondary' as const },
  RESERVED:  { label: 'Booked',    color: '#6366f1', icon: Clock,        bg: 'rgba(99,102,241,0.14)', variant: 'secondary' as const },
  CLEANING:  { label: 'Cleaning',  color: '#f59e0b', icon: Sparkles,     bg: 'rgba(245,158,11,0.14)', variant: 'outline' as const },
} as const;

type TableStatus = keyof typeof STATUS_CONFIG;

const ORDER_STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  PENDING:   { label: 'Waiting',   color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' },
  CONFIRMED: { label: 'Accepted', color: '#6366f1', bg: 'rgba(99,102,241,0.15)' },
  PREPARING: { label: 'Cooking', color: '#f97316', bg: 'rgba(249,115,22,0.15)' },
  READY:     { label: 'Ready to serve',     color: '#22c55e', bg: 'rgba(34,197,94,0.15)' },
  SERVED:    { label: 'Served',    color: '#06b6d4', bg: 'rgba(6,182,212,0.15)' },
  COMPLETED: { label: 'Paid', color: '#10b981', bg: 'rgba(16,185,129,0.15)' },
  CANCELLED: { label: 'Cancelled', color: '#ef4444', bg: 'rgba(239,68,68,0.15)' },
  VOIDED:    { label: 'Cancelled',    color: '#ef4444', bg: 'rgba(239,68,68,0.15)' },
};

// Constants for floor plan sizing
const TABLE_WIDTH = 156;
const TABLE_HEIGHT = 104;
const GRID_STEP = 24;

/** Calculate clean non-overlapping grid layout for tables in a section */
function calculateAutoLayout(tables: Table[], canvasWidth = 900) {
  const pos: Record<string, { x: number; y: number }> = {};
  const paddingX = 32;
  const paddingY = 24;
  const colStride = 176; // 148px width + 28px gap
  const rowStride = 124; // 96px height + 28px gap
  const cols = Math.max(1, Math.floor((canvasWidth - paddingX * 2) / colStride));

  tables.forEach((t, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    pos[t.id] = {
      x: paddingX + col * colStride,
      y: paddingY + row * rowStride,
    };
  });
  return pos;
}

// ── Seat colors for visual badges ───────────────────────────────────────────
const SEAT_COLORS = [
  '#6366f1','#f59e0b','#10b981','#ef4444','#3b82f6',
  '#a855f7','#ec4899','#14b8a6','#f97316',
];

// ── Table Orders Viewer Drawer (Sheet) ──────────────────────────────────────
function TableOrdersSheet({
  open,
  table,
  onClose,
  onStatusChange,
  onPayOrder,
  onViewReceipt,
}: {
  open: boolean;
  table: Table | null;
  onClose: () => void;
  onStatusChange: (table: Table, status: TableStatus) => void;
  onPayOrder: (order: Order, seatInfo?: { seatNumbers: number[]; label: string; amount: number }) => void;
  onViewReceipt: (order: Order) => void;
}) {
  const navigate = useNavigate();
  const canSettle = useAuthStore(s => ['ADMIN', 'MANAGER', 'CASHIER'].includes(s.profile?.role || ''));
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'active' | 'completed' | 'all'>('active');
  const [editingExtra, setEditingExtra] = useState(false);
  const [extraInput, setExtraInput] = useState('');
  const [savingExtra, setSavingExtra] = useState(false);
  const [selectedSeatsToPay, setSelectedSeatsToPay] = useState<number[]>([]);
  const [selectedSeatOrderId, setSelectedSeatOrderId] = useState('');
  const [seatEditor, setSeatEditor] = useState<Order | null>(null);

  useEffect(() => {
    setSelectedSeatsToPay([]);
    setSelectedSeatOrderId('');
  }, [open, table?.id]);


  useEffect(() => {
    if (open && table) {
      setLoading(true);
      fetchOrdersByTable(table.id)
        .then(data => {
          setOrders(data);
          const active = data.filter(o => !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status));
          if (active.length === 0 && data.length > 0) {
            setFilter('all');
          } else {
            setFilter('active');
          }
        })
        .catch(() => toast.error('Failed to load table orders'))
        .finally(() => setLoading(false));
    } else {
      setOrders([]);
    }
  }, [open, table]);

  // Re-fetch orders when real-time events arrive while the sheet is open
  const refreshOrders = useCallback(() => {
    if (open && table) {
      fetchOrdersByTable(table.id)
        .then(setOrders)
        .catch(console.error);
    }
  }, [open, table]);

  useSocketEvent('order:new', refreshOrders);
  useSocketEvent('order:updated', refreshOrders);
  useSocketEvent('connect', refreshOrders);
  useSocketEvent('order:statusChanged', refreshOrders);
  useSocketEvent('payment:completed', refreshOrders);

  if (!table) return null;

  const cfg = STATUS_CONFIG[table.status as TableStatus] ?? STATUS_CONFIG.AVAILABLE;

  const activeOrders = orders.filter(o => !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status));
  const completedOrders = orders.filter(o => ['COMPLETED'].includes(o.status));

  const filteredOrders = filter === 'active'
    ? activeOrders
    : filter === 'completed'
    ? completedOrders
    : orders;

  const totalActiveBill = activeOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const primaryActiveOrder = activeOrders[0] ?? null;
  const allActiveItems = activeOrders.flatMap(o => o.items ?? []);
  const activeSubtotal = activeOrders.reduce((sum, o) => sum + (o.subtotal || o.totalAmount), 0);
  const activeTax = activeOrders.reduce((sum, o) => sum + (o.taxAmount || 0), 0);
  const activeExtraCharges = activeOrders.reduce((sum, o) => sum + (o.extraCharges || 0), 0);
  const grandTotal = activeSubtotal + activeTax + activeExtraCharges;

  const unifiedActiveOrder: Order | null = primaryActiveOrder ? {
    ...primaryActiveOrder,
    items: allActiveItems,
    subtotal: activeSubtotal,
    taxAmount: activeTax,
    totalAmount: totalActiveBill,
  } : null;

  const handleNewOrder = () => {
    onClose();
    navigate('/orders', { state: { tableId: table.id } });
  };

  const handleSaveExtraCharges = async () => {
    if (!primaryActiveOrder) return;
    const val = parseFloat(extraInput);
    if (isNaN(val) || val < 0) { toast.error('Enter a valid amount'); return; }
    setSavingExtra(true);
    try {
      const updated = await updateExtraCharges(primaryActiveOrder.id, val);
      // Refresh orders to reflect the new total
      const refreshed = await import('../services/order.service').then(m => m.fetchOrdersByTable(table!.id));
      setOrders(refreshed);
      setEditingExtra(false);
      toast.success(`Extra charges updated to ₹${val.toFixed(2)}`);
    } catch {
      toast.error('Failed to update extra charges');
    } finally {
      setSavingExtra(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-lg p-0 flex flex-col bg-card border-l border-border text-foreground">
        {/* Drawer Header */}
        <SheetHeader className="p-6 border-b border-border bg-muted/30">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-10">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 text-white shadow-lg shrink-0"
                style={{ borderColor: cfg.color, backgroundColor: `${cfg.color}20` }}
              >
                <UtensilsCrossed className="h-6 w-6" style={{ color: cfg.color }} />
              </div>
              <div className="min-w-0">
                <SheetTitle className="text-xl font-semibold text-foreground flex items-center gap-2 break-all">
                  Table {table.name}
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
                  <span>{table.floorSection ?? 'General Section'}</span>
                  <span>•</span>
                  <span>{table.capacity} seats</span>
                </SheetDescription>
              </div>
            </div>

            {/* Quick Status Dropdown Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition-colors hover:scale-105 cursor-pointer shadow-xs"
                  style={{ backgroundColor: cfg.bg, color: cfg.color, borderColor: `${cfg.color}40` }}
                >
                  <span className="h-2 w-2 rounded-full " style={{ backgroundColor: cfg.color }} />
                  {cfg.label}
                  <MoreHorizontal className="h-3.5 w-3.5 ml-0.5 opacity-70" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 p-1.5 bg-popover border-border">
                <DropdownMenuLabel className="text-xs font-bold px-2 py-1 text-foreground">Set Table Status</DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-border" />
                {(Object.keys(STATUS_CONFIG) as TableStatus[]).map(s => {
                  const scfg = STATUS_CONFIG[s];
                  const SIcon = scfg.icon;
                  return (
                    <DropdownMenuItem
                      key={s}
                      onClick={() => onStatusChange(table, s)}
                      className="text-xs font-semibold cursor-pointer gap-2 py-1.5 px-2 rounded-md hover:bg-muted"
                    >
                      <SIcon size={13} style={{ color: scfg.color }} />
                      <span>{scfg.label}</span>
                      {table.status === s && <span className="ml-auto text-xs font-bold text-primary">✓</span>}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Active Bill Summary Banner */}
          {activeOrders.length > 0 && (
            <div className="mt-4 p-3 rounded-xl bg-orange-500/10 border border-orange-500/25 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-orange-400" />
                <span className="font-bold text-orange-300">
                  {activeOrders.length} Active {activeOrders.length === 1 ? 'Order' : 'Orders'}
                </span>
              </div>
              <div className="tabular-nums font-semibold text-sm text-orange-400">
                Total: ₹{totalActiveBill.toFixed(2)}
              </div>
            </div>
          )}

          {/* Filter Pills */}
          <div className="flex items-center gap-2 mt-4 pt-1">
            <button
              type="button"
              onClick={() => setFilter('active')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                filter === 'active'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              Active / Served ({activeOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('completed')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                filter === 'completed'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              Past ({completedOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                filter === 'all'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              All ({orders.length})
            </button>
          </div>
        </SheetHeader>

        {/* Drawer Body — Orders List */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-zinc-400">
              <span className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <span className="text-xs font-medium">Fetching orders for {table.name}...</span>
            </div>
          ) : filter === 'active' ? (
            /* ── Per-Order Bill Cards — each customer group is a separate card ── */
            activeOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground gap-3 border border-dashed border-border rounded-2xl p-8">
                <div className="h-14 w-14 rounded-2xl bg-muted flex items-center justify-center text-2xl">
                  <UtensilsCrossed size={32} className="text-muted-foreground/60" />
                </div>
                <div>
                  <p className="font-bold text-sm text-foreground">No Active Orders Found</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                    Table {table.name} currently has no active bill or served items.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={handleNewOrder}
                  className="mt-2 font-bold text-xs bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5 rounded-xl cursor-pointer"
                >
                  <Plus size={14} /> Create Order for Table {table.name}
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {activeOrders.map((order, orderIdx) => {
                  const orderItems = order.items ?? [];
                  const orderSub = order.subtotal || order.totalAmount;
                  const orderTax = order.taxAmount || 0;
                  const orderExtra = order.extraCharges || 0;
                  const orderTotal = order.totalAmount || 0;
                  // Effective tax rate from stored amounts (fallback 5%)
                  const taxRate = orderSub > 0 ? orderTax / orderSub : 0.05;
                  const assignedSeats = [...new Set([...(order.seatNumbers ?? []), ...orderItems.map(i => i.seatNumber).filter((s): s is number => s != null)])].sort((a, b) => a - b);
                  const seatNumbers = assignedSeats.length === table.capacity ? [] : assignedSeats;
                  const unpaidItems = orderItems.filter(i => !i.isPaid);
                  const unpaidSub = unpaidItems.reduce((s, i) => s + (i.totalPrice ?? i.unitPrice * i.quantity), 0);
                  const unpaidTotal = Math.max(0, orderTotal - Number(order.payment?.amount ?? 0) + Number(order.payment?.tip ?? 0));
                  const allPaid = orderItems.length > 0 && unpaidItems.length === 0;

                  return (
                    <Card key={order.id} className={`border-2 ${orderIdx === 0 ? 'border-emerald-500/40' : 'border-indigo-500/30'} bg-card shadow-xl rounded-2xl overflow-hidden`}>
                      {/* Order Header */}
                      <div className={`flex items-center justify-between p-4 border-b border-border ${orderIdx === 0 ? 'bg-emerald-500/5' : 'bg-indigo-500/5'}`}>
                        <div className="flex items-center gap-2.5">
                          <div className={`flex h-9 w-9 items-center justify-center rounded-xl tabular-nums font-semibold text-xs border ${orderIdx === 0 ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30'}`}>
                            #{order.orderNumber}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-sm text-foreground">
                                {order.customerName ? `${order.customerName}` : `Customer ${orderIdx + 1}`}
                              </span>
                              <Badge className={`text-xs font-semibold uppercase ${orderIdx === 0 ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30'}`}>
                                {seatNumbers.length > 0 ? `Seats ${seatNumbers.join(', ')}` : 'Whole table'}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground mt-0.5">
                              <Clock className="h-3 w-3" />
                              <span>{new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-xs text-muted-foreground block font-bold">Due</span>
                          <span className={`tabular-nums font-semibold text-base leading-tight ${orderIdx === 0 ? 'text-emerald-400' : 'text-indigo-400'}`}>
                            ₹{allPaid ? '0.00' : unpaidTotal.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Order Items */}
                      <div className="px-4 pt-3"><Button size="sm" variant="outline" onClick={() => setSeatEditor(order)}>Edit group seats</Button></div>
                      {seatEditor?.id === order.id && <SeatReservationModal order={seatEditor} table={table} onClose={() => setSeatEditor(null)} onSaved={() => { setSeatEditor(null); refreshOrders(); }} />}
                      <div className="p-4 space-y-3">
                        <p className="text-[13px] font-semibold text-muted-foreground flex items-center justify-between border-b border-border pb-2">
                          <span>Items</span>
                          <span>{orderItems.length} items</span>
                        </p>

                        <div className="space-y-2.5 divide-y divide-border max-h-[240px] overflow-y-auto pr-1">
                          {orderItems.map((item, idx) => (
                            <div key={item.id || idx} className="pt-2.5 first:pt-0 flex items-center justify-between text-xs">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-muted text-xs font-semibold text-primary shrink-0">
                                  {item.quantity}×
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-foreground truncate block text-sm">
                                      {item.menuItemName}
                                    </span>
                                    {item.seatNumber != null && (
                                      <span
                                        className="text-xs font-semibold px-1.5 py-0.5 rounded text-white shrink-0"
                                        style={{ backgroundColor: SEAT_COLORS[(item.seatNumber - 1) % SEAT_COLORS.length] }}
                                      >
                                        S{item.seatNumber}
                                      </span>
                                    )}
                                    {item.isPaid && (
                                      <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                        ✓ PAID
                                      </span>
                                    )}
                                  </div>
                                  {item.note && (
                                    <span className="text-xs text-amber-400 block truncate">
                                      Note: {item.note}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-muted text-muted-foreground border border-border">
                                  {item.status}
                                </span>
                                <span className="tabular-nums font-semibold text-foreground text-sm">
                                  ₹{(item.totalPrice ?? item.unitPrice * item.quantity).toFixed(2)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Order Totals */}
                        <div className="pt-3 border-t border-border space-y-1.5 text-xs">
                          <div className="flex justify-between text-muted-foreground">
                            <span>Subtotal</span>
                            <span className="tabular-nums text-foreground">₹{orderSub.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between text-muted-foreground">
                            <span>GST ({orderSub > 0 ? Number((orderTax / orderSub * 100).toFixed(2)) : 0}%)</span>
                            <span className="tabular-nums text-foreground">₹{orderTax.toFixed(2)}</span>
                          </div>
                          {orderExtra > 0 && (
                            <div className="flex justify-between text-muted-foreground">
                              <span>Extra Charges</span>
                              <span className="tabular-nums text-amber-400 font-bold">₹{orderExtra.toFixed(2)}</span>
                            </div>
                          )}
                          <div className="flex justify-between font-semibold text-foreground text-sm pt-2 border-t border-border">
                            <span>Total</span>
                            <span className="tabular-nums text-emerald-400">₹{orderTotal.toFixed(2)}</span>
                          </div>
                        </div>

                        {/* Split Bill by Seat within this order */}
                        {seatNumbers.length > 0 && (() => {
                          return (
                            <div className="pt-3 border-t border-border space-y-2">
                              <span className="text-[13px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                <Armchair size={14} /> {canSettle ? 'Split bill by seat' : 'Seats in this group'}
                              </span>
                              <div className="space-y-1.5">
                                {seatNumbers.map(seat => {
                                  const seatItems = orderItems.filter(i => i.seatNumber === seat);
                                  const seatUnpaidItems = seatItems.filter(i => !i.isPaid);
                                  const seatSub = seatItems.reduce((s, i) => s + (i.totalPrice ?? i.unitPrice * i.quantity), 0);
                                  const seatUnpaidSub = seatUnpaidItems.reduce((s, i) => s + (i.totalPrice ?? i.unitPrice * i.quantity), 0);
                                  const seatTotal = seatBalance(order, [seat], true);
                                  const seatUnpaidTotal = seatBalance(order, [seat]);
                                  const isSeatPaid = seatItems.length > 0 && seatUnpaidItems.length === 0;
                                  const color = SEAT_COLORS[(seat - 1) % SEAT_COLORS.length];
                                  const isSelected = selectedSeatOrderId === order.id && selectedSeatsToPay.includes(seat);

                                  return (
                                    <div
                                      key={seat}
                                      className={`flex items-center justify-between p-2.5 rounded-xl border transition-colors ${
                                        isSeatPaid
                                          ? 'bg-emerald-500/5 border-emerald-500/20 opacity-80'
                                          : isSelected
                                          ? 'bg-primary/10 border-primary/50 ring-1 ring-primary/40'
                                          : 'bg-muted/20 border-border/60 hover:bg-muted/40'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        {canSettle && !isSeatPaid && seatUnpaidItems.length > 0 && (
                                          <input
                                            type="checkbox"
                                            aria-label={`Select seat ${seat} for payment`}
                                            checked={isSelected}
                                            onChange={(e) => {
                                              const previous = selectedSeatOrderId === order.id ? selectedSeatsToPay : [];
                                              setSelectedSeatOrderId(order.id);
                                              if (e.target.checked) {
                                                setSelectedSeatsToPay([...previous, seat]);
                                              } else {
                                                setSelectedSeatsToPay(previous.filter(s => s !== seat));
                                              }
                                            }}
                                            className="rounded border-border text-primary cursor-pointer h-4 w-4"
                                          />
                                        )}
                                        <div>
                                          <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-semibold" style={{ color }}>Seat {seat}</span>
                                            {isSeatPaid ? (
                                              <span className="text-xs font-bold px-1.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">✓ PAID</span>
                                            ) : (
                                              <span className="text-xs text-muted-foreground">{seatItems.length} item{seatItems.length > 1 ? 's' : ''}</span>
                                            )}
                                          </div>
                                          <div className="text-xs text-muted-foreground truncate max-w-[170px]">
                                            {seatItems.map(i => `${i.menuItemName}×${i.quantity}`).join(', ')}
                                          </div>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="tabular-nums font-semibold text-xs mr-1" style={{ color: isSeatPaid ? '#10b981' : undefined }}>
                                          ₹{isSeatPaid ? seatTotal.toFixed(2) : seatUnpaidTotal.toFixed(2)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const restName = (() => { try { return (JSON.parse(localStorage.getItem('pos_settings') ?? '{}') as any).restaurantName ?? 'Restaurant'; } catch { return 'Restaurant'; } })();
                                            printSeatBill({
                                              items: seatItems.map(i => ({ menuItemId: i.menuItemId, name: i.menuItemName, unitPrice: i.unitPrice, quantity: i.quantity })),
                                              seatNumber: seat,
                                              tableName: table.name,
                                              restName,
                                              sub: seatSub,
                                              tax: orderSub > 0 ? seatSub * orderTax / orderSub : 0,
                                              extraCharges: orderSub > 0 ? Math.max(0, seatTotal - seatSub - seatSub * orderTax / orderSub) : 0,
                                              total: seatTotal,
                                            });
                                          }}
                                          className="h-6 px-2 rounded-lg text-xs font-bold border border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-1"
                                          style={{ display: canSettle ? undefined : 'none' }}
                                        >
                                          <Receipt size={14} />
                                        </button>
                                        {canSettle && !isSeatPaid && seatUnpaidItems.length > 0 && (
                                          <Button
                                            size="sm"
                                            onClick={() => {
                                              onClose();
                                              onPayOrder(order, {
                                                seatNumbers: [seat],
                                                label: `Seat ${seat}`,
                                                amount: seatUnpaidTotal,
                                              });
                                            }}
                                            className="h-9 px-3 gap-1.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg cursor-pointer"
                                          >
                                            <CreditCard size={14} /> Settle
                                          </Button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Settle selected seats */}
                              {canSettle && selectedSeatOrderId === order.id && selectedSeatsToPay.length > 0 && (() => {
                                const selItems = orderItems.filter(i => selectedSeatsToPay.includes(i.seatNumber!) && !i.isPaid);
                                const selSub = selItems.reduce((s, i) => s + (i.totalPrice ?? i.unitPrice * i.quantity), 0);
                                const selTotal = seatBalance(order, selectedSeatsToPay);
                                return (
                                  <Button
                                    size="sm"
                                    onClick={() => {
                                      onClose();
                                      onPayOrder(order, {
                                        seatNumbers: selectedSeatsToPay,
                                        label: `Seats ${selectedSeatsToPay.join(', ')}`,
                                        amount: selTotal,
                                      });
                                    }}
                                    className="w-full h-9 font-semibold text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl shadow-md cursor-pointer flex items-center justify-center gap-2 transition-colors animate-in zoom-in-95"
                                  >
                                    <CreditCard size={16} /> Take payment for seats {selectedSeatsToPay.join(', ')} · ₹{selTotal.toFixed(2)}
                                  </Button>
                                );
                              })()}
                            </div>
                          );
                        })()}

                        {/* Settle this order */}
                        {allPaid ? (
                          <div className="p-3 mt-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold text-center flex items-center justify-center gap-2">
                            <Check size={16} /> Fully Settled
                          </div>
                        ) : (
                          <Button
                            size="lg"
                            onClick={() => { if (canSettle) { onClose(); onPayOrder(order); } }}
                            style={{ display: canSettle ? undefined : 'none' }}
                            className="w-full mt-3 font-semibold text-sm bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white gap-2 rounded-2xl shadow-lg cursor-pointer h-12 active:scale-98 transition-colors"
                          >
                            <CreditCard size={16} /> Settle {order.customerName || `Order #${order.orderNumber}`} — ₹{unpaidTotal.toFixed(2)}
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )
          ) : filteredOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground gap-3 border border-dashed border-border rounded-2xl p-8">
              <div className="h-14 w-14 rounded-2xl bg-muted flex items-center justify-center text-2xl">
                <Receipt size={32} className="text-muted-foreground/60" />
              </div>
              <div>
                <p className="font-bold text-sm text-foreground">No Past Orders Found</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                  No past completed order history for Table {table.name}.
                </p>
              </div>
            </div>
          ) : (
            /* ── Past Completed Orders List ── */
            filteredOrders.map(order => {
              const statusCfg = ORDER_STATUS_CONFIG[order.status] ?? ORDER_STATUS_CONFIG.PENDING;
              const formattedTime = new Date(order.createdAt).toLocaleTimeString([], {
                hour: '2-digit', minute: '2-digit',
              });

              return (
                <Card
                  key={order.id}
                  className="border border-border bg-card shadow-sm rounded-2xl overflow-hidden hover:border-border/80 transition-colors"
                >
                  <div className="flex items-center justify-between p-4 border-b border-border bg-muted/30">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15 text-primary tabular-nums font-semibold text-xs">
                        #{order.orderNumber}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-foreground">Order #{order.orderNumber}</span>
                          <span className="text-xs text-muted-foreground font-semibold">
                            {order.type.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground mt-0.5">
                          <Clock className="h-3 w-3" />
                          <span>{formattedTime}</span>
                        </div>
                      </div>
                    </div>

                    <Badge
                      variant="outline"
                      className="text-xs font-bold px-2.5 py-0.5 rounded-full border shadow-2xs"
                      style={{ backgroundColor: statusCfg.bg, color: statusCfg.color, borderColor: `${statusCfg.color}40` }}
                    >
                      {statusCfg.label}
                    </Badge>
                  </div>

                  <div className="p-4 space-y-2.5">
                    <div className="space-y-1.5 divide-y divide-border">
                      {(order.items ?? []).map((item, idx) => (
                        <div key={item.id || idx} className="pt-1.5 first:pt-0 flex items-center justify-between text-xs">
                          <span className="text-foreground">{item.quantity}× {item.menuItemName}</span>
                          <span className="tabular-nums text-muted-foreground">₹{(item.totalPrice ?? item.unitPrice * item.quantity).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-border flex justify-between font-semibold text-foreground text-xs">
                      <span>Total Settled</span>
                      <span className="tabular-nums text-primary">₹{order.totalAmount.toFixed(2)}</span>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { onClose(); onViewReceipt(order); }}
                      className="w-full mt-2 font-bold text-xs gap-1.5 rounded-xl hover:bg-muted cursor-pointer h-8"
                    >
                      <Receipt size={13} /> View Receipt
                    </Button>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        {/* Drawer Footer Actions */}
        <SheetFooter className="p-4 border-t border-border bg-muted/30 flex items-center justify-between gap-3">
          <Button
            variant="outline"
            onClick={onClose}
            className="flex-1 rounded-xl text-xs font-bold border-border hover:bg-muted cursor-pointer"
          >
            Close
          </Button>
          <Button
            onClick={handleNewOrder}
            className="flex-1 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer"
          >
            <Plus size={14} /> Add Items
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// ── Table Form Dialog ────────────────────────────────────────────────────────
function TableDialog({
  open,
  table,
  sections,
  allTables,
  onClose,
  onSuccess,
}: {
  open: boolean;
  table: Table | null;
  sections: string[];
  allTables: Table[];
  onClose: () => void;
  onSuccess?: () => Promise<void> | void;
}) {
  const [form, setForm] = useState({
    name: '',
    capacity: '4',
    floorSection: 'Ground Floor',
    newSection: '',
  });
  const [addingSection, setAddingSection] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({
        name: table?.name ?? '',
        capacity: table?.capacity?.toString() ?? '4',
        floorSection: table?.floorSection ?? sections[0] ?? 'Ground Floor',
        newSection: '',
      });
      setAddingSection(false);
    }
  }, [open, table, sections]);

  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Please enter a table name');
      return;
    }
    const cap = parseInt(form.capacity);
    if (isNaN(cap) || cap < 1) {
      toast.error('Please enter a valid seat capacity');
      return;
    }
    setLoading(true);
    const section = addingSection && form.newSection.trim()
      ? form.newSection.trim() : form.floorSection;
    try {
      if (table) {
        await updateTable(table.id, {
          name: form.name.trim(),
          capacity: cap,
          floorSection: section,
        } as Partial<Table>);
        toast.success('Table updated');
      } else {
        const sectionTables = allTables.filter(t => (t.floorSection ?? 'Ground Floor') === section);
        const col = sectionTables.length % 4;
        const row = Math.floor(sectionTables.length / 4);
        await createTable({
          name: form.name.trim(),
          capacity: cap,
          floorSection: section,
          posX: 40 + col * 184,
          posY: 40 + row * 132,
        });
        toast.success('Table created');
      }
      await onSuccess?.();
      onClose();
    } catch (err: unknown) {
      const msg = (err as any)?.response?.data?.message
        || (err as any)?.data?.message
        || (err instanceof Error ? err.message : 'Failed to save table');
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{table ? 'Edit table' : 'New table'}</DialogTitle>
          <DialogDescription>
            Configure table name, seat capacity, and floor location.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Table Name *</label>
              <Input
                value={form.name}
                onChange={e => set('name', e.target.value)}
                placeholder="e.g. T-1, Bar-2"
                required
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Capacity (seats) *</label>
              <Input
                type="number"
                min="1"
                max="30"
                value={form.capacity}
                onChange={e => set('capacity', e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Floor Section</label>
            {!addingSection ? (
              <div className="flex gap-2">
                <select
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={form.floorSection}
                  onChange={e => set('floorSection', e.target.value)}
                >
                  {sections.map(s => <option key={s} value={s}>{s}</option>)}
                  <option value="Ground Floor">Ground Floor</option>
                  <option value="First Floor">First Floor</option>
                  <option value="Rooftop">Rooftop</option>
                  <option value="Outdoor Terrace">Outdoor Terrace</option>
                  <option value="Bar">Bar</option>
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAddingSection(true)}
                  className="shrink-0 h-10"
                >
                  + New
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Input
                  value={form.newSection}
                  onChange={e => set('newSection', e.target.value)}
                  placeholder="Section name (e.g. VIP Lounge)"
                  autoFocus
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setAddingSection(false)}
                  className="shrink-0 h-10"
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Saving' : 'Save table'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Floor Section Canvas ────────────────────────────────────────────────────
function SectionCanvas({
  section,
  tables,
  activeOrders,
  onTableClick,
  onStatusChange,
  onEditClick,
  onDelete,
}: {
  section: string;
  tables: Table[];
  activeOrders: Order[];
  onTableClick: (t: Table) => void;
  onStatusChange: (t: Table, s: TableStatus) => void;
  onEditClick: (t: Table) => void;
  onDelete?: (t: Table) => void;
}) {
  const [dragging, setDragging] = useState<{ id: string; startX: number; startY: number; offsetX: number; offsetY: number } | null>(null);
  const canManage = useAuthStore(s => ['ADMIN', 'MANAGER'].includes(s.profile?.role || ''));
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragMovedRef = useRef(false);

  // Sync and detect overlaps automatically on table data update
  useEffect(() => {
    const pos: Record<string, { x: number; y: number }> = {};
    let needsAutoPosition = false;

    tables.forEach(t => {
      const rawX = t.posX ?? 40;
      const rawY = t.posY ?? 40;
      pos[t.id] = { x: Math.max(24, rawX), y: Math.max(24, rawY) };
    });

    // Check if any tables overlap in bounding box
    const ids = tables.map(t => t.id);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const p1 = pos[ids[i]];
        const p2 = pos[ids[j]];
        if (p1 && p2 && Math.abs(p1.x - p2.x) < TABLE_WIDTH && Math.abs(p1.y - p2.y) < TABLE_HEIGHT) {
          needsAutoPosition = true;
          break;
        }
      }
      if (needsAutoPosition) break;
    }

    if (needsAutoPosition) {
      const autoPos = calculateAutoLayout(tables, canvasRef.current?.clientWidth || 900);
      setPositions(autoPos);
      tables.forEach(t => {
        const p = autoPos[t.id];
        if (p && (p.x !== t.posX || p.y !== t.posY)) {
          updateTable(t.id, { posX: p.x, posY: p.y } as Partial<Table>).catch(() => {});
        }
      });
    } else {
      setPositions(pos);
    }
  }, [tables]);

  const handleMouseDown = (e: React.MouseEvent, id: string) => {
    // If clicked on an interactive button or menu, skip drag tracking
    if ((e.target as HTMLElement).closest('button, [role="menuitem"], a, select, input')) {
      return;
    }
    e.preventDefault();
    if (!canvasRef.current) return;
    dragMovedRef.current = false;
    const rect = canvasRef.current.getBoundingClientRect();
    const cur = positions[id] ?? { x: 40, y: 40 };
    setDragging({
      id,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left - cur.x,
      offsetY: e.clientY - rect.top - cur.y,
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging || !canvasRef.current) return;
    if (Math.abs(e.clientX - dragging.startX) > 4 || Math.abs(e.clientY - dragging.startY) > 4) {
      dragMovedRef.current = true;
    }

    const rect = canvasRef.current.getBoundingClientRect();
    const rawX = e.clientX - rect.left - dragging.offsetX;
    const rawY = e.clientY - rect.top - dragging.offsetY;

    // Snap to 24px grid dots
    const snappedX = Math.round(rawX / GRID_STEP) * GRID_STEP;
    const snappedY = Math.round(rawY / GRID_STEP) * GRID_STEP;

    const x = Math.max(24, Math.min(snappedX, rect.width - TABLE_WIDTH - 24));
    const y = Math.max(24, Math.min(snappedY, canvasHeight - TABLE_HEIGHT - 24));
    setPositions(p => ({ ...p, [dragging.id]: { x, y } }));
  };

  const handleMouseUp = async (table: Table) => {
    if (dragging) {
      if (!dragMovedRef.current) {
        // Simple click without drag movement — open table order viewer
        onTableClick(table);
      } else {
        // Drag action completed — persist position to backend
        const pos = positions[dragging.id];
        if (pos) {
          await updateTable(dragging.id, { posX: pos.x, posY: pos.y } as Partial<Table>);
        }
      }
      setDragging(null);
    }
  };

  const handleAutoArrange = async () => {
    const width = canvasRef.current?.clientWidth || 900;
    const autoPos = calculateAutoLayout(tables, width);
    setPositions(autoPos);
    toast.success(`Arranged ${section} tables in grid`);
    for (const t of tables) {
      const p = autoPos[t.id];
      if (p) {
        await updateTable(t.id, { posX: p.x, posY: p.y } as Partial<Table>);
      }
    }
  };

  // Fit canvas tightly to content - dynamically scales with table count and positions
  const maxTableY = tables.length === 0 ? 0 : Math.max(
    ...tables.map(t => (positions[t.id]?.y ?? t.posY ?? 24) + TABLE_HEIGHT + 24)
  );
  const rowStride = 124;
  const colStride = 176;
  const canvasWidthEst = 900;
  const cols = Math.max(1, Math.floor((canvasWidthEst - 64) / colStride));
  const rows = Math.ceil(tables.length / cols);
  const naturalHeight = rows * rowStride + 40;
  const canvasHeight = Math.max(130, Math.max(maxTableY, naturalHeight));

  const availableCount = tables.filter(t => t.status === 'AVAILABLE').length;
  const occupiedCount = tables.filter(t => t.status === 'OCCUPIED').length;

  return (
    <Card className="overflow-hidden border-border/80 bg-card/80 shadow-md rounded-2xl">
      {/* Section Canvas Header Bar */}
      <div className="flex flex-wrap items-center justify-between px-5 py-3.5 border-b border-border/60 bg-muted/40 gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/20 text-primary border border-primary/30">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-foreground">{section}</span>
              <Badge variant="outline" className="text-xs font-bold px-2 py-0 border-border/70">
                {tables.length} {tables.length === 1 ? 'table' : 'tables'}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Quick Stats Pill */}
          <div className="hidden sm:flex items-center gap-2.5 text-xs font-semibold text-muted-foreground bg-background/50 px-3 py-1.5 rounded-xl border border-border/60">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {availableCount} free
            </span>
            <span className="text-border">|</span>
            <span className="flex items-center gap-1.5 text-orange-400">
              <span className="h-2 w-2 rounded-full bg-orange-400" />
              {occupiedCount} busy
            </span>
          </div>

          {/* Auto Arrange Button */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAutoArrange}
            className="h-8 gap-1.5 text-xs font-bold rounded-xl border-border/80 hover:bg-muted/80 shadow-2xs cursor-pointer"
            title="Auto align tables into a non-overlapping grid"
          >
            <Wand2 className="h-4 w-4 text-primary" /> Tidy up
          </Button>
        </div>
      </div>

      {/* Interactive Dot Grid Canvas */}
      <div
        ref={canvasRef}
        className="relative w-full overflow-hidden select-none transition-colors duration-200"
        style={{
          minHeight: `${canvasHeight}px`,
          backgroundColor: 'var(--canvas-bg, hsl(var(--muted)/0.3))',
          backgroundImage: 'radial-gradient(circle, var(--canvas-dot, hsl(var(--foreground)/0.08)) 1.2px, transparent 1.2px)',
          backgroundSize: '24px 24px',
        }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setDragging(null)}
      >
        {tables.map(table => {
          const pos = positions[table.id] ?? { x: table.posX ?? 40, y: table.posY ?? 40 };
          const cfg = STATUS_CONFIG[table.status as TableStatus] ?? STATUS_CONFIG.AVAILABLE;
          const isCurrentDragging = dragging?.id === table.id;

          // Check if table has active order
          const activeOrder = activeOrders.find(o => o.tableId === table.id);

          // Number of chair notches based on table capacity
          const seatCount = table.capacity || 4;
          const topBottomSeats = Math.min(Math.max(1, Math.floor(seatCount / 2)), 3);

          return (
            <div
              key={table.id}
              className={`absolute w-[156px] h-[104px] rounded-2xl px-2.5 py-2 flex flex-col justify-between transition-colors select-none border-2 cursor-pointer ${
                isCurrentDragging
                  ? 'shadow-lg ring-2 ring-primary z-40 cursor-grabbing'
                  : 'shadow-sm hover:ring-2 hover:ring-primary/40 z-10 group'
              }`}
              style={{
                left: pos.x,
                top: pos.y,
                borderColor: cfg.color,
                backgroundColor: `${cfg.color}15`,
              }}
              onMouseDown={e => handleMouseDown(e, table.id)}
              onMouseUp={() => handleMouseUp(table)}
              title={`Click to view served orders for ${table.name}`}
            >
              {/* Architectural Seat Indicator Notches on top and bottom */}
              <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 flex gap-1.5 pointer-events-none">
                {Array.from({ length: topBottomSeats }).map((_, i) => (
                  <span
                    key={`top-${i}`}
                    className="w-4 h-1 rounded-full shadow-2xs"
                    style={{ backgroundColor: `${cfg.color}70` }}
                  />
                ))}
              </div>
              <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 flex gap-1.5 pointer-events-none">
                {Array.from({ length: topBottomSeats }).map((_, i) => (
                  <span
                    key={`bot-${i}`}
                    className="w-4 h-1 rounded-full shadow-2xs"
                    style={{ backgroundColor: `${cfg.color}70` }}
                  />
                ))}
              </div>

              {/* Table Name & Status Pill */}
              <div className="flex items-center justify-between gap-1 pointer-events-none">
                <span className="min-w-0 font-semibold text-base leading-tight text-foreground truncate">
                  {table.name}
                </span>
                <span
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold px-1.5 py-0.5 rounded-full border"
                  style={{ backgroundColor: cfg.bg, color: cfg.color, borderColor: `${cfg.color}40` }}
                >
                  <span className="h-1.5 w-1.5 rounded-full " style={{ backgroundColor: cfg.color }} />
                  {cfg.label}
                </span>
              </div>

              {/* Table Capacity & Active Order Status */}
              <div className="flex items-center justify-between text-[13px] font-medium pointer-events-none">
                {activeOrder ? (
                  <span className="flex items-center gap-1 text-foreground font-medium text-sm truncate">
                    <ShoppingBag size={14} />
                    <span>Bill #{activeOrder.orderNumber} · ₹{activeOrder.totalAmount.toFixed(0)}</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-muted-foreground font-semibold">
                    <Users size={14} className="text-muted-foreground/80" />
                    <span>{table.capacity} seats</span>
                  </span>
                )}
              </div>

              {/* Bottom Quick Action Bar */}
              <div className="flex items-center justify-between pt-1 border-t border-border/40" onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
                {/* Orders click indicator */}
                <button
                  type="button"
                  onClick={() => onTableClick(table)}
                  className="h-8 whitespace-nowrap text-sm font-semibold text-primary flex items-center gap-1 px-2 rounded-lg hover:bg-primary/10 transition-colors cursor-pointer"
                  title="Open bill"
                >
                  <Receipt size={14} /> Open bill
                </button>

                <div className="flex items-center gap-0.5">
                  {/* Status Dropdown Menu */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-lg hover:bg-muted/80 text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Change status"
                      >
                        <MoreHorizontal size={16} />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40 p-1.5 z-50">
                      <DropdownMenuLabel className="text-sm font-semibold px-2 py-1">Mark table as</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {(Object.keys(STATUS_CONFIG) as TableStatus[]).map(s => {
                        const scfg = STATUS_CONFIG[s];
                        const SIcon = scfg.icon;
                        return (
                          <DropdownMenuItem
                            key={s}
                            onClick={() => onStatusChange(table, s)}
                            className="text-base cursor-pointer gap-2.5 py-2.5 px-2.5 rounded-md"
                          >
                            <SIcon size={13} style={{ color: scfg.color }} />
                            <span>{scfg.label}</span>
                            {table.status === s && <Check size={16} className="ml-auto text-primary" />}
                          </DropdownMenuItem>
                        );
                      })}
                      {canManage && <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => onEditClick(table)} className="text-base cursor-pointer gap-2.5 py-2.5 px-2.5 rounded-md" title="Edit table">
                          <Pencil size={16} /> Edit table
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onDelete?.(table)} className="text-base cursor-pointer gap-2.5 py-2.5 px-2.5 rounded-md text-destructive focus:text-destructive" title="Delete table">
                          <Trash2 size={16} /> Delete table
                        </DropdownMenuItem>
                      </>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ── Floor Plan View ─────────────────────────────────────────────────────────
function FloorPlanView({
  tables,
  sections,
  activeOrders,
  onTableClick,
  onStatusChange,
  onEditClick,
  onDelete,
}: {
  tables: Table[];
  sections: string[];
  activeOrders: Order[];
  onTableClick: (t: Table) => void;
  onStatusChange: (t: Table, s: TableStatus) => void;
  onEditClick: (t: Table) => void;
  onDelete?: (t: Table) => void;
}) {
  const [activeSection, setActiveSection] = useState<string>('ALL');

  const visibleSections = activeSection === 'ALL'
    ? sections
    : sections.filter(s => s === activeSection);

  return (
    <div className="space-y-5">
      {/* Floor Section Filter Tabs */}
      {sections.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 p-1.5 bg-card/60 border border-border/70 rounded-2xl">
          <Button
            variant={activeSection === 'ALL' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveSection('ALL')}
            className={`rounded-xl text-sm font-semibold h-11 px-4 gap-2 transition-colors cursor-pointer ${
              activeSection === 'ALL' ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Layers size={16} /> All areas ({tables.length})
          </Button>
          {sections.map(sec => {
            const count = tables.filter(t => (t.floorSection ?? 'General') === sec).length;
            const isSelected = activeSection === sec;
            return (
              <Button
                key={sec}
                variant={isSelected ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setActiveSection(sec)}
                className={`rounded-xl text-sm font-semibold h-11 px-4 gap-2 transition-colors cursor-pointer ${
                  isSelected ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {sec} ({count})
              </Button>
            );
          })}
        </div>
      )}

      {/* Canvases per section */}
      <div className="space-y-6">
        {visibleSections.map(section => (
          <SectionCanvas
            key={section}
            section={section}
            tables={tables.filter(t => (t.floorSection ?? 'General') === section)}
            activeOrders={activeOrders}
            onTableClick={onTableClick}
            onStatusChange={onStatusChange}
            onEditClick={onEditClick}
            onDelete={onDelete}
          />
        ))}
      </div>
    </div>
  );
}

// ── List View (Grid View) ───────────────────────────────────────────────────
function ListView({
  tables,
  activeOrders,
  onTableClick,
  onStatusChange,
  onEditClick,
  onDelete,
}: {
  tables: Table[];
  activeOrders: Order[];
  onTableClick: (t: Table) => void;
  onStatusChange: (t: Table, s: TableStatus) => void;
  onEditClick: (t: Table) => void;
  onDelete: (t: Table) => void;
}) {
  const canManage = useAuthStore(s => ['ADMIN', 'MANAGER'].includes(s.profile?.role || ''));
  const sections = [...new Set(tables.map(t => t.floorSection ?? 'General'))];

  return (
    <div className="space-y-7">
      {sections.map(section => (
        <div key={section} className="space-y-3.5">
          <div className="flex items-center gap-3">
            <h4 className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-primary/70" />
              {section}
            </h4>
            <span className="h-px flex-1 bg-border/60" />
            <span className="text-xs font-semibold text-muted-foreground">
              {tables.filter(t => (t.floorSection ?? 'General') === section).length} tables
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {tables.filter(t => (t.floorSection ?? 'General') === section).map(table => {
              const cfg = STATUS_CONFIG[table.status as TableStatus] ?? STATUS_CONFIG.AVAILABLE;
              const Icon = cfg.icon;
              const activeOrder = activeOrders.find(o => o.tableId === table.id);

              return (
                <Card
                  key={table.id}
                  onClick={() => onTableClick(table)}
                  className="relative overflow-hidden border-2 border-border/80 bg-card/90 hover:border-primary/50 transition-colors rounded-2xl group flex flex-col justify-between min-h-[160px] cursor-pointer"
                  style={{ borderLeftColor: cfg.color, borderLeftWidth: 4 }}
                >
                  <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h5 className="text-2xl font-semibold text-foreground">
                          {table.name}
                        </h5>
                        <div className="flex items-center gap-1.5 text-sm text-muted-foreground mt-1">
                          <Users size={14} className="text-muted-foreground/70" />
                          <span>{table.capacity} seats</span>
                        </div>
                      </div>

                      <Badge
                        variant="outline"
                        className="gap-1.5 py-1 px-3 text-sm font-semibold rounded-full border"
                        style={{ backgroundColor: cfg.bg, color: cfg.color, borderColor: `${cfg.color}40` }}
                      >
                        <Icon size={13} /> {cfg.label}
                      </Badge>
                    </div>

                    {/* Active Order Pill if served */}
                    {activeOrder && (
                      <div className="py-2 px-3 rounded-lg bg-muted flex items-center justify-between text-sm text-foreground font-medium">
                        <span className="flex items-center gap-1.5">
                          <ShoppingBag size={14} /> Bill #{activeOrder.orderNumber}
                        </span>
                        <span className="tabular-nums">₹{activeOrder.totalAmount.toFixed(2)}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-3 border-t border-border/60" onClick={e => e.stopPropagation()}>
                      {/* View Orders Action Button */}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onTableClick(table)}
                        className="h-11 text-sm font-semibold gap-2 px-4 rounded-lg border-border/80 hover:bg-muted transition-colors cursor-pointer"
                      >
                        <Receipt size={16} /> Open bill
                      </Button>

                      <div className="flex items-center gap-1.5">
                        {/* Status Dropdown Menu */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-11 w-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer" title="Change status">
                              <MoreHorizontal size={18} />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 p-1.5">
                            <DropdownMenuLabel className="text-sm font-semibold px-2 py-1">Mark table as</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {(Object.keys(STATUS_CONFIG) as TableStatus[]).map(s => {
                              const scfg = STATUS_CONFIG[s];
                              const SIcon = scfg.icon;
                              return (
                                <DropdownMenuItem
                                  key={s}
                                  onClick={() => onStatusChange(table, s)}
                                  className="text-base cursor-pointer gap-2.5 py-2.5 px-2.5 rounded-md"
                                >
                                  <SIcon size={14} style={{ color: scfg.color }} />
                                  <span>{scfg.label}</span>
                                  {table.status === s && <span className="ml-auto text-xs font-bold text-primary">✓</span>}
                                </DropdownMenuItem>
                              );
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>

                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                          onClick={() => onEditClick(table)}
                          style={{ display: canManage ? undefined : 'none' }}
                          title="Edit table"
                        >
                          <Pencil size={18} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                          onClick={() => onDelete(table)}
                          style={{ display: canManage ? undefined : 'none' }}
                          title="Delete table"
                        >
                          <Trash2 size={18} />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Main Tables Page ────────────────────────────────────────────────────────
export default function TablesPage() {
  const canSettle = useAuthStore(s => ['ADMIN', 'MANAGER', 'CASHIER'].includes(s.profile?.role || ''));
  const [settlement, setSettlement] = useState<{ order: Order; seats?: number[] } | null>(null);
  const canManage = useAuthStore(s => ['ADMIN', 'MANAGER'].includes(s.profile?.role || ''));
  const [tables, setTables] = useState<Table[]>([]);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [view, setView] = useState<'grid' | 'floor'>(() => window.matchMedia('(max-width: 767px)').matches ? 'grid' : 'floor');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [viewOrdersTable, setViewOrdersTable] = useState<Table | null>(null);
  const [seeding, setSeeding] = useState(false);

  const reloadData = async () => {
    try {
      const [t, o] = await Promise.all([fetchTables(), fetchActiveOrders()]);
      setTables(t);
      setActiveOrders(o);
      setViewOrdersTable(current => {
        if (!current) return null;
        const updated = t.find(table => table.id === current.id);
        return updated && updated.status !== current.status ? updated : current;
      });
    } catch (err) {
      console.error('TablesPage reload error:', err);
    }
  };

  useEffect(() => {
    reloadData();
    const ticker = setInterval(reloadData, 10000);
    return () => clearInterval(ticker);
  }, []);

  useSocketEvent('payment:completed', reloadData);
  useSocketEvent('order:updated', reloadData);
  useSocketEvent('connect', reloadData);
  useSocketEvent('order:statusChanged', reloadData);
  useSocketEvent('order:new', reloadData);
  useSocketEvent('table:updated', reloadData);
  useSocketEvent('table:statusChanged', reloadData);

  const sections = [...new Set(tables.map(t => t.floorSection ?? 'General'))];

  const stats = {
    total: tables.length,
    available: tables.filter(t => t.status === 'AVAILABLE').length,
    occupied: tables.filter(t => t.status === 'OCCUPIED').length,
    reserved: tables.filter(t => t.status === 'RESERVED').length,
    cleaning: tables.filter(t => t.status === 'CLEANING').length,
  };

  const handleStatusChange = async (table: Table, status: TableStatus) => {
    try {
      await updateTableStatus(table.id, status);
      toast.success(`${table.name} marked as ${STATUS_CONFIG[status].label}`);
      reloadData();
    } catch {
      toast.error('Failed to update status');
    }
  };

  const handleDelete = async (table: Table) => {
    if (table.status === 'OCCUPIED') {
      toast.error('Cannot delete an occupied table');
      return;
    }
    if (!confirm(`Delete table "${table.name}"?`)) return;
    try {
      await deleteTable(table.id);
      toast.success('Table deleted');
      reloadData();
    } catch {
      toast.error('Failed to delete table');
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await seedTables();
      toast.success('Sample tables created!');
      reloadData();
    } catch {
      toast.error('Seed failed');
    } finally {
      setSeeding(false);
    }
  };

  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);

  const handleViewReceipt = async (order: Order) => {
    try {
      const p = await getPaymentByOrderId(order.id);
      setReceiptOrder(order);
      setReceiptPayment(p);
    } catch {
      setReceiptOrder(order);
      setReceiptPayment(null);
    }
  };

  const handlePayOrder = (order: Order, seatInfo?: { seatNumbers: number[] }) => {
    if (canSettle) setSettlement({ order, seats: seatInfo?.seatNumbers });
  };

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto pb-8">
      {/* Stats row with Card components */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3.5 sm:grid-cols-5">
        {[
          { label: 'All tables', value: stats.total, dot: '' },
          { label: 'Free', value: stats.available, dot: STATUS_CONFIG.AVAILABLE.color },
          { label: 'Busy', value: stats.occupied, dot: STATUS_CONFIG.OCCUPIED.color },
          { label: 'Booked', value: stats.reserved, dot: STATUS_CONFIG.RESERVED.color },
          { label: 'Cleaning', value: stats.cleaning, dot: STATUS_CONFIG.CLEANING.color },
        ].map(s => (
          <Card key={s.label} className="border-border/80 bg-card shadow-none">
            <CardContent className="p-4 sm:p-5">
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                {s.dot && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.dot }} />}{s.label}
              </span>
              <p className="text-2xl sm:text-3xl font-semibold tabular-nums mt-1 text-foreground">{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Toolbar with Tabs and Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card/60 border border-border/70 p-3 rounded-2xl">
        <Tabs value={view} onValueChange={(v) => setView(v as 'grid' | 'floor')} className="w-auto">
          <TabsList className="bg-muted/60 h-11 p-1 rounded-xl">
            <TabsTrigger value="grid" className="gap-2 text-sm font-semibold px-4 rounded-lg data-[state=active]:bg-background cursor-pointer">
              <LayoutGrid size={16} /> List
            </TabsTrigger>
            <TabsTrigger value="floor" className="gap-2 text-sm font-semibold px-4 rounded-lg data-[state=active]:bg-background cursor-pointer">
              <Map size={16} /> Floor map
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-2.5">
          {canManage && tables.length === 0 && (
            <Button variant="outline" size="sm" onClick={handleSeed} disabled={seeding} className="h-11 gap-2 font-bold rounded-xl text-xs sm:text-sm">
              <Database size={15} /> {seeding ? 'Please wait' : 'Add sample tables'}
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => { setSelectedTable(null); setDialogOpen(true); }}
            style={{ display: canManage ? undefined : 'none' }}
            className="h-11 gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-sm rounded-xl px-4 cursor-pointer"
          >
            <Plus size={18} /> Add table
          </Button>
        </div>
      </div>

      {/* Main View */}
      {tables.length === 0 ? (
        <Card className="border-dashed p-12 text-center text-muted-foreground">
          <Armchair size={40} className="mx-auto mb-3 text-muted-foreground/60" />
          <h3 className="text-lg font-semibold text-foreground">No tables yet</h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
            Add the tables in your restaurant to start taking dine-in orders
          </p>
          <Button style={{ display: canManage ? undefined : 'none' }} className="mt-4 gap-1.5" onClick={() => { setSelectedTable(null); setDialogOpen(true); }}>
            <Plus size={18} /> Add first table
          </Button>
        </Card>
      ) : view === 'grid' ? (
        <ListView
          tables={tables}
          activeOrders={activeOrders}
          onTableClick={t => setViewOrdersTable(t)}
          onStatusChange={handleStatusChange}
          onEditClick={t => { setSelectedTable(t); setDialogOpen(true); }}
          onDelete={handleDelete}
        />
      ) : (
        <FloorPlanView
          tables={tables}
          sections={sections}
          activeOrders={activeOrders}
          onTableClick={t => setViewOrdersTable(t)}
          onStatusChange={handleStatusChange}
          onEditClick={t => { setSelectedTable(t); setDialogOpen(true); }}
          onDelete={handleDelete}
        />
      )}

      {/* Table Orders Viewer Drawer */}
      <TableOrdersSheet
        open={!!viewOrdersTable}
        table={viewOrdersTable}
        onClose={() => setViewOrdersTable(null)}
        onStatusChange={handleStatusChange}
        onPayOrder={handlePayOrder}
        onViewReceipt={handleViewReceipt}
      />

      {/* Table Create/Edit Dialog */}
      <TableDialog
        open={dialogOpen}
        table={selectedTable}
        sections={sections}
        allTables={tables}
        onClose={() => { setDialogOpen(false); setSelectedTable(null); }}
        onSuccess={reloadData}
      />

      {/* Payment Receipt Modal */}
      {settlement && canSettle && <PaymentConfirmationModal order={settlement.order} seats={settlement.seats} onClose={() => setSettlement(null)} onSettled={(payment) => { setReceiptOrder(settlement.order); setReceiptPayment(payment); setSettlement(null); toast.success('Payment saved. Table is free again'); void reloadData(); }} />}
      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          payment={receiptPayment}
          onClose={() => { setReceiptOrder(null); setReceiptPayment(null); }}
        />
      )}
    </div>
  );
}
