import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingCart, UtensilsCrossed, ArrowRight, ChefHat, BarChart3, Users, Package, Contact, Receipt,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow,
} from '@/components/ui/table';
import { fetchTodayOrders } from '@/services/order.service';
import { fetchTables } from '@/services/table.service';
import { useSocketEvent } from '@/lib/socket';
import type { Order, Table as TableType } from '@/lib/types';

interface Stats {
  todayOrders: number;
  todayRevenue: number;
  activeOrders: number;
  availableTables: number;
  occupiedTables: number;
}

const STATUS_CONFIG: Record<string, { label: string; style: string }> = {
  PENDING:   { label: 'Waiting',   style: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700' },
  CONFIRMED: { label: 'Accepted', style: 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-900/50 dark:text-indigo-200 dark:border-indigo-700' },
  PREPARING: { label: 'Cooking', style: 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-900/50 dark:text-orange-200 dark:border-orange-700' },
  READY:     { label: 'Ready to serve',     style: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700' },
  COMPLETED: { label: 'Paid', style: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700' },
  CANCELLED: { label: 'Cancelled', style: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-900/50 dark:text-red-200 dark:border-red-700' },
  VOIDED:    { label: 'Cancelled', style: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-900/50 dark:text-red-200 dark:border-red-700' },
  SERVED:    { label: 'Served', style: 'bg-cyan-100 text-cyan-800 border-cyan-300 dark:bg-cyan-900/50 dark:text-cyan-200 dark:border-cyan-700' },
};

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats>({
    todayOrders: 0, todayRevenue: 0, activeOrders: 0,
    availableTables: 0, occupiedTables: 0,
  });
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const [orders, tables] = await Promise.all([
        fetchTodayOrders(),
        fetchTables(),
      ]);

      let revenue = 0;
      let active = 0;
      for (const o of orders) {
        if (['CANCELLED', 'VOIDED'].includes(o.status)) continue;
        revenue += o.totalAmount ?? 0;
        if (!['COMPLETED', 'SERVED'].includes(o.status)) active++;
      }

      const available = tables.filter((t: TableType) => t.status === 'AVAILABLE').length;
      const occupied = tables.filter((t: TableType) => t.status === 'OCCUPIED').length;

      setStats({
        todayOrders: orders.length,
        todayRevenue: revenue,
        activeOrders: active,
        availableTables: available,
        occupiedTables: occupied,
      });
      setRecentOrders(orders);
    } catch (err) {
      console.error('Dashboard load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  // Live updates via Socket.IO
  useSocketEvent('order:new', () => loadData());
  useSocketEvent('order:statusChanged', () => loadData());
  useSocketEvent('payment:completed', () => loadData());

  const statCards = [
    { label: 'Bills today', value: String(stats.todayOrders), note: `${stats.activeOrders} still open` },
    { label: 'Sales today', value: `₹${stats.todayRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`, note: 'Before payments are checked' },
    { label: 'Being cooked', value: String(stats.activeOrders), note: 'Orders in the kitchen' },
    { label: 'Free tables', value: `${stats.availableTables} of ${stats.availableTables + stats.occupiedTables}`, note: `${stats.occupiedTables} busy` },
  ];
  const typeLabel: Record<string, string> = { DINE_IN: 'Dine in', TAKEAWAY: 'Parcel', DELIVERY: 'Delivery' };

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-4 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-semibold text-foreground">Today</h2>
          <p className="text-base text-muted-foreground mt-1">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        <Link to="/orders" className="inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary/90 transition-colors">
          <ShoppingCart className="h-5 w-5" /> Take order
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((s) => (
          <Card key={s.label} className="border-border/80 bg-card shadow-none">
            <CardContent className="p-4 sm:p-5">
              <span className="text-sm text-muted-foreground">{s.label}</span>
              {loading ? (
                <div className="mt-2 h-9 w-24 rounded bg-muted" />
              ) : (
                <p className="text-3xl font-semibold text-foreground mt-1 tabular-nums">{s.value}</p>
              )}
              <p className="text-sm text-muted-foreground mt-1 truncate">{s.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Recent Orders - Scrollable Table Container */}
      <Card className="border-border/80 bg-card shadow-none overflow-hidden flex flex-col lg:flex-1 lg:min-h-0">
        <CardHeader className="flex flex-row items-center justify-between p-5 sm:p-6 border-b border-border/60 shrink-0">
          <div>
            <div className="flex items-center gap-2.5">
              <CardTitle className="text-lg font-semibold">Today's bills</CardTitle>
              {recentOrders.length > 0 && (
                <Badge variant="secondary" className="text-xs font-bold px-2 py-0.5">
                  {recentOrders.length}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">Newest first, updates by itself</p>
          </div>
          <Link
            to="/orders"
            className="h-11 px-3 rounded-lg text-sm font-semibold text-primary hover:bg-primary/10 flex items-center gap-1 transition-colors"
          >
            Go to orders <ArrowRight className="h-4 w-4" />
          </Link>
        </CardHeader>
        <CardContent className="p-0 flex flex-col lg:flex-1 lg:min-h-0">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-primary" />
            </div>
          ) : recentOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
              <ShoppingCart className="h-10 w-10 opacity-30" />
              <p className="text-base">No bills yet today</p>
            </div>
          ) : (
            <div className="max-h-[340px] lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto overflow-x-auto relative">
              <Table>
                <TableHeader className="bg-card sticky top-0 z-10 border-b border-border/80">
                  <TableRow className="border-border/60 hover:bg-transparent">
                    <TableHead className="w-[100px] h-11 text-sm">Bill</TableHead>
                    <TableHead className="h-11 text-sm">Where</TableHead>
                    <TableHead className="h-11 text-sm">Status</TableHead>
                    <TableHead className="h-11 text-sm text-right">Amount</TableHead>
                    <TableHead className="text-right h-11 text-sm pr-6">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentOrders.map(o => {
                    const statusInfo = STATUS_CONFIG[o.status] ?? { label: o.status, style: 'bg-muted text-foreground' };
                    return (
                      <TableRow key={o.id} className="border-border/50 hover:bg-muted/40 transition-colors h-13">
                        <TableCell className="tabular-nums font-medium text-base text-foreground">
                          #{o.orderNumber}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-base text-foreground">
                              {o.tableName ? `Table ${o.tableName}` : 'Counter'}
                            </span>
                            <span className="text-sm text-muted-foreground">{typeLabel[o.type] ?? o.type}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`font-medium text-sm px-2.5 py-0.5 border ${statusInfo.style}`}>
                            {statusInfo.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-semibold text-base text-foreground tabular-nums text-right">
                          ₹{(o.totalAmount ?? 0).toFixed(2)}
                        </TableCell>
                        <TableCell className="text-right text-sm text-muted-foreground pr-6 tabular-nums">
                          {o.createdAt ? new Date(o.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <div>
        <h3 className="text-base font-semibold text-foreground mb-2">Go to</h3>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
          {[
            { href: '/orders', icon: ShoppingCart, label: 'Orders' },
            { href: '/bills', icon: Receipt, label: 'Bills' },
            { href: '/tables', icon: UtensilsCrossed, label: 'Tables' },
            { href: '/kds', icon: ChefHat, label: 'Kitchen' },
            { href: '/menu', icon: UtensilsCrossed, label: 'Menu' },
            { href: '/inventory', icon: Package, label: 'Stock' },
            { href: '/customers', icon: Contact, label: 'Customers' },
            { href: '/reports', icon: BarChart3, label: 'Reports' },
            { href: '/staff', icon: Users, label: 'Staff' },
          ].map(a => (
            <Link
              key={a.href}
              to={a.href}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-card p-2 h-[76px] text-center hover:border-primary/50 hover:bg-muted/40 transition-colors"
            >
              <a.icon className="h-6 w-6 text-muted-foreground" />
              <span className="text-sm font-medium text-foreground">{a.label}</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

function getTimeOfDay() {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
