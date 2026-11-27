import { useState, useEffect, useMemo } from 'react';
import api from '../lib/api';
import { BarChart3, UtensilsCrossed, ShoppingBag, Truck } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow,
} from '@/components/ui/table';
import { getOrdersForRange, computeSummary, type SummaryStats } from '../services/report.service';
import { getPaymentsForRange } from '../services/payment.service';
import type { Order, Payment } from '../lib/types';

/** Format a Date as YYYY-MM-DD for <input type="date"> */
function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Parse a YYYY-MM-DD string to start/end of day Dates in LOCAL time (avoids UTC-shift bug) */
function parseRange(fromStr: string, toStr: string): [Date, Date] {
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  const from = new Date(fy, fm - 1, fd, 0, 0, 0, 0);
  const to   = new Date(ty, tm - 1, td, 23, 59, 59, 999);
  return [from, to];
}

const TYPE_ICONS = { DINE_IN: UtensilsCrossed, TAKEAWAY: ShoppingBag, DELIVERY: Truck };

export default function ReportsPage() {
  const todayStr = toDateStr(new Date());
  const [fromStr, setFromStr] = useState(todayStr);
  const [toStr,   setToStr]   = useState(todayStr);
  const [meals, setMeals] = useState<{ meal: string; orders: number; revenue: number }[]>([]);
  useEffect(() => {
    api.get<{ meals: { meal: string; orders: number; revenue: number }[] }>(`/api/customers/insights?from=${fromStr}&to=${toStr}`)
      .then(data => setMeals(data.meals)).catch(() => setMeals([]));
  }, [fromStr, toStr]);
  const [orders,   setOrders]   = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading,  setLoading]  = useState(true);

  const [from, to] = useMemo(() => parseRange(fromStr, toStr), [fromStr, toStr]);

  useEffect(() => {
    setLoading(true);
    let cancelled = false;
    Promise.all([getOrdersForRange(from, to), getPaymentsForRange(from, to)])
      .then(([o, p]) => {
        if (cancelled) return;
        setOrders(Array.isArray(o) ? o : []);
        setPayments(Array.isArray(p) ? p : []);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load analytical reports:', err);
        setOrders([]);
        setPayments([]);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [from, to]);

  const summary: SummaryStats = useMemo(
    () => computeSummary(orders ?? [], payments ?? [], from, to),
    [orders, payments, from, to]
  );

  const spanDays = useMemo(() => {
    // Use local-date arithmetic to avoid DST/UTC offset issues
    const [fy, fm, fd] = fromStr.split('-').map(Number);
    const [ty, tm, td] = toStr.split('-').map(Number);
    const msPerDay = 86_400_000;
    const fromMs = new Date(fy, fm - 1, fd).getTime();
    const toMs   = new Date(ty, tm - 1, td).getTime();
    return Math.round((toMs - fromMs) / msPerDay) + 1;
  }, [fromStr, toStr]);

  const chartItems = useMemo(() => {
    if (spanDays <= 1) {
      // Single day → hourly breakdown
      return (summary.hourlyStats ?? []).map(h => ({
        id: `hour-${h.hour}`,
        label: h.label,
        sublabel: '',
        revenue: h.revenue,
        orders: h.orders,
      }));
    }

    if (spanDays > 90) {
      // Long range → monthly buckets
      const monthlyMap = new Map<string, { label: string; revenue: number; orders: number }>();
      for (const d of (summary.dailyStats ?? [])) {
        const [year, month] = d.date.split('-');
        const key = `${year}-${month}`;
        const dateObj = new Date(Number(year), Number(month) - 1, 1);
        const label = dateObj.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
        if (!monthlyMap.has(key)) monthlyMap.set(key, { label, revenue: 0, orders: 0 });
        const m = monthlyMap.get(key)!;
        m.revenue += d.revenue;
        m.orders  += d.orders;
      }
      return Array.from(monthlyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, val]) => ({ id, label: val.label, sublabel: '', revenue: val.revenue, orders: val.orders }));
    }

    if (spanDays > 31) {
      // Medium range → weekly buckets (group by ISO week)
      const weeklyMap = new Map<string, { label: string; revenue: number; orders: number }>();
      const sorted = (summary.dailyStats ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));
      for (const d of sorted) {
        const dateObj = new Date(d.date + 'T12:00:00'); // noon avoids DST edge
        // ISO week: Monday-aligned week number within the year
        const dayOfWeek = (dateObj.getDay() + 6) % 7; // Mon=0 … Sun=6
        const monday = new Date(dateObj);
        monday.setDate(dateObj.getDate() - dayOfWeek);
        const weekKey = monday.toISOString().slice(0, 10);
        const label = monday.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
        if (!weeklyMap.has(weekKey)) weeklyMap.set(weekKey, { label, revenue: 0, orders: 0 });
        const w = weeklyMap.get(weekKey)!;
        w.revenue += d.revenue;
        w.orders  += d.orders;
      }
      return Array.from(weeklyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, val]) => ({ id, label: val.label, sublabel: '', revenue: val.revenue, orders: val.orders }));
    }

    // 2–31 days → daily
    return (summary.dailyStats ?? [])
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(d => ({
        id: d.date,
        label: new Date(d.date + 'T12:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        sublabel: '',
        revenue: d.revenue,
        orders: d.orders,
      }));
  }, [summary, spanDays]);

  // Determine chart title based on grouping mode
  const chartMode = spanDays <= 1 ? 'hour' : spanDays > 90 ? 'month' : spanDays > 31 ? 'week' : 'day';
  const chartTitle = {
    hour: 'Sales by hour',
    day: 'Sales by day',
    week: 'Sales by week',
    month: 'Sales by month',
  }[chartMode];

  const maxChartRev = Math.max(...chartItems.map(d => Number(d.revenue) || 0), 1);
  const maxItemQty = (summary.topItems?.length ?? 0) > 0 ? (summary.topItems[0].qty || 1) : 1;

  const totalTypeOrders = (summary.ordersByType?.DINE_IN ?? 0) + (summary.ordersByType?.TAKEAWAY ?? 0) + (summary.ordersByType?.DELIVERY ?? 0);
  const displayedPayments = {
    CASH: summary.paymentBreakdown.CASH,
    CARD: summary.paymentBreakdown.CARD,
    UPI: summary.paymentBreakdown.UPI,
  };
  const totalPayments = Object.values(displayedPayments).reduce((sum, count) => sum + count, 0);


  const rupees = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;
  const typeRows = [
    { label: 'Dine in', value: summary.ordersByType?.DINE_IN ?? 0 },
    { label: 'Parcel', value: summary.ordersByType?.TAKEAWAY ?? 0 },
    { label: 'Delivery', value: summary.ordersByType?.DELIVERY ?? 0 },
  ];
  const paymentRows = [
    { label: 'Cash', value: displayedPayments.CASH },
    { label: 'UPI', value: displayedPayments.UPI },
    { label: 'Card', value: displayedPayments.CARD },
  ];
  const cancelledShare = summary.totalOrders > 0 ? Math.round((summary.cancelledOrders / summary.totalOrders) * 100) : 0;
  const split = (rows: { label: string; value: number }[], total: number) => <div className="space-y-3">
    {rows.map(row => <div key={row.label} className="space-y-1">
      <div className="flex justify-between text-base"><span>{row.label}</span><span className="tabular-nums font-medium">{row.value}</span></div>
      <div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-foreground/30" style={{ width: `${total ? (row.value / total) * 100 : 0}%` }} /></div>
    </div>)}
  </div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm text-muted-foreground">From
          <input id="report-from" type="date" value={fromStr} max={toStr}
            onChange={e => { if (e.target.value) setFromStr(e.target.value); }}
            className="block h-11 rounded-xl border border-border bg-card px-3 text-base text-foreground" />
        </label>
        <label className="space-y-1 text-sm text-muted-foreground">To
          <input id="report-to" type="date" value={toStr} min={fromStr} max={todayStr}
            onChange={e => { if (e.target.value) setToStr(e.target.value); }}
            className="block h-11 rounded-xl border border-border bg-card px-3 text-base text-foreground" />
        </label>
        <button type="button" onClick={() => { setFromStr(todayStr); setToStr(todayStr); }}
          className="h-11 rounded-xl border border-border bg-card px-4 text-base hover:bg-muted transition-colors">Today</button>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 gap-3 text-muted-foreground">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-base">Loading</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Bills', value: String(summary.totalOrders) },
              { label: 'Sales', value: rupees(Number(summary.totalRevenue || 0)) },
              { label: 'Average bill', value: rupees(Number(summary.avgOrderValue || 0)) },
              { label: 'Paid and closed', value: String(summary.completedOrders) },
              { label: 'Cancelled', value: String(summary.cancelledOrders), note: `${cancelledShare}% of bills` },
            ].map(card => (
              <Card key={card.label} className="border-border/80 shadow-none">
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">{card.label}</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{card.value}</p>
                  {card.note && <p className="mt-1 text-sm text-muted-foreground">{card.note}</p>}
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2 border-border/80 shadow-none">
              <CardHeader className="pb-2 flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="text-lg font-semibold">{chartTitle}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-0.5">Tap or point at a bar to see the amount</p>
                </div>
                <span className="text-lg font-semibold tabular-nums">{rupees(Number(summary.totalRevenue || 0))}</span>
              </CardHeader>
              <CardContent>
                {chartItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-muted-foreground text-base">
                    <BarChart3 className="w-8 h-8 opacity-30 mb-2" />
                    <p>No sales in these dates</p>
                  </div>
                ) : (() => {
                  const n = chartItems.length;
                  const labelEvery = n <= 16 ? 1 : n <= 32 ? 2 : n <= 52 ? 4 : 6;
                  const barGap = n <= 20 ? 'gap-1 sm:gap-2' : n <= 40 ? 'gap-px' : 'gap-0';
                  const best = chartItems.reduce((top, item) => Number(item.revenue) > Number(top.revenue) ? item : top, chartItems[0]);
                  return (
                    <div className="h-64 w-full flex flex-col pt-4 px-1">
                      <div className={`flex-1 flex items-end ${barGap} w-full`}>
                        {chartItems.map(d => {
                          const heightPercent = maxChartRev > 0 ? Math.round((d.revenue / maxChartRev) * 100) : 0;
                          const hasSales = d.revenue > 0;
                          return (
                            <div key={d.id} className="flex-1 h-full flex flex-col items-center group relative" style={{ minWidth: n > 60 ? '6px' : n > 30 ? '10px' : '18px' }}>
                              <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-8 left-1/2 -translate-x-1/2 bg-popover text-popover-foreground text-sm py-1 px-2.5 rounded-md shadow-md border border-border whitespace-nowrap z-30 pointer-events-none">
                                {d.label}: ₹{Number(d.revenue).toFixed(0)} · {d.orders} {d.orders === 1 ? 'bill' : 'bills'}
                              </div>
                              <div title={`${d.label}: ₹${Number(d.revenue).toFixed(0)}, ${d.orders} ${d.orders === 1 ? 'bill' : 'bills'}`} className="flex-1 w-full flex items-end rounded-t-sm cursor-pointer">
                                <div className={`w-full rounded-t-md ${hasSales ? (d.id === best.id ? 'bg-primary' : 'bg-foreground/25') : 'bg-border'}`}
                                  style={{ height: hasSales ? `${Math.max(4, heightPercent)}%` : '2px' }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="w-full h-px bg-border shrink-0" />
                      <div className={`flex ${barGap} w-full shrink-0`} style={{ height: '24px' }}>
                        {chartItems.map((d, idx) => (
                          <div key={d.id} className="flex-1 flex items-start justify-center overflow-hidden" style={{ minWidth: n > 60 ? '6px' : n > 30 ? '10px' : '18px' }}>
                            {idx % labelEvery === 0 && <span className="text-xs text-muted-foreground whitespace-nowrap pt-1">{d.label}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-none">
              <CardHeader className="pb-2"><CardTitle className="text-lg font-semibold">How customers ordered</CardTitle></CardHeader>
              <CardContent>{split(typeRows, totalTypeOrders)}</CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2 border-border/80 shadow-none">
              <CardHeader className="pb-2"><CardTitle className="text-lg font-semibold">Best selling dishes</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {summary.topItems.length === 0 ? (
                  <p className="py-8 text-center text-base text-muted-foreground">No dishes sold in these dates</p>
                ) : summary.topItems.map((item, i) => (
                  <div key={item.name} className="flex items-center gap-3">
                    <span className="w-6 text-right text-base tabular-nums text-muted-foreground">{i + 1}</span>
                    <span className="flex-1 truncate text-base font-medium text-foreground">{item.name}</span>
                    <div className="hidden sm:block w-40 h-2 bg-muted rounded-full overflow-hidden shrink-0">
                      <div className={`h-full rounded-full ${i === 0 ? 'bg-primary' : 'bg-foreground/30'}`} style={{ width: `${(item.qty / maxItemQty) * 100}%` }} />
                    </div>
                    <span className="w-24 text-right text-base tabular-nums">{item.qty} {item.qty === 1 ? 'plate' : 'plates'}</span>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-lg font-semibold">Payments received</CardTitle>
                <p className="text-sm text-muted-foreground">Payments confirmed in the app, by method</p>
              </CardHeader>
              <CardContent>{split(paymentRows, totalPayments)}</CardContent>
            </Card>
          </div>

          <Card className="border-border/80 shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold">Bills by meal</CardTitle>
              <p className="text-sm text-muted-foreground">Which part of the day sells the most</p>
            </CardHeader>
            <CardContent>
              {meals.length === 0 ? <p className="text-base text-muted-foreground">No bills in these dates</p> : (() => {
                const most = Math.max(...meals.map(slot => slot.orders), 1);
                return <ul className="space-y-3">{meals.map((slot, index) => <li key={slot.meal} className="grid grid-cols-[120px_1fr_auto] items-center gap-3 text-base">
                  <span className="font-medium">{slot.meal}</span>
                  <div className="h-3 rounded-full bg-muted"><div className={`h-3 rounded-full ${index === 0 ? 'bg-primary' : 'bg-foreground/25'}`} style={{ width: `${(slot.orders / most) * 100}%` }} /></div>
                  <span className="tabular-nums text-muted-foreground">{slot.orders} bills · {rupees(slot.revenue)}</span>
                </li>)}</ul>;
              })()}
            </CardContent>
          </Card>

          {summary.dailyStats.length > 0 && (
            <Card className="border-border/80 shadow-none overflow-hidden">
              <CardHeader className="pb-3 border-b border-border/60"><CardTitle className="text-lg font-semibold">Day by day</CardTitle></CardHeader>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">Sales</TableHead>
                      <TableHead className="text-right">Average bill</TableHead>
                      <TableHead className="text-right">Dine in</TableHead>
                      <TableHead className="text-right">Parcel</TableHead>
                      <TableHead className="text-right">Delivery</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.dailyStats.map(d => (
                      <TableRow key={d.date} className="text-base">
                        <TableCell className="font-medium">{new Date(d.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</TableCell>
                        <TableCell className="text-right tabular-nums">{d.orders}</TableCell>
                        <TableCell className="text-right tabular-nums font-medium">{rupees(d.revenue)}</TableCell>
                        <TableCell className="text-right tabular-nums">{rupees(d.avgOrderValue)}</TableCell>
                        <TableCell className="text-right tabular-nums">{d.byType.DINE_IN}</TableCell>
                        <TableCell className="text-right tabular-nums">{d.byType.TAKEAWAY}</TableCell>
                        <TableCell className="text-right tabular-nums">{d.byType.DELIVERY}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
