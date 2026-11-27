import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, ChevronRight, MessageCircle, Plus, Search, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import api from '../lib/api';
import { openExternalUrl } from '../lib/tauri';
import { useRestaurantSettings } from '../lib/settings';
import type { Leftovers } from '../components/LeftoverAlert';
import { useSocketEvent } from '../lib/socket';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { unitName } from '../lib/units';

const meals = ['Breakfast', 'Lunch', 'Tea & Snacks', 'Dinner'];
const defaultStarts = [360, 690, 960, 1140];
const clockTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const qty = (value: string | number) => Number(Number(value).toFixed(3)).toString();
const select = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

function newBatchId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

interface Ingredient { id: string; name: string; unit: string; quantity: string; lowStockAt: string | null; usedToday: string; usedWeek?: string; lastUsedAt?: string | null }
interface Dish {
  id: string; name: string; portions: number | null; madeToOrder?: boolean; mealPeriods: string[]; cookedToday: number; soldToday: number;
  stockUnit?: string; usualBatch?: number | null;
  recipe: { ingredientId: string; perPortion: string }[];
}
interface Inventory {
  ingredients: Ingredient[];
  dishes: Dish[];
  schedule: { timezone: string; starts: number[] } | null;
  meal: string | null;
  batches: { id: string; portions: number; createdAt: string; menuItem: { name: string }; usage: { name: string; unit: string; quantity: string }[] }[];
  returns: { id: string; quantity: number; menuItem: { name: string }; order: { orderNumber: number } }[];
  movements: { id: string; change: string; balance: string; reason: string; note: string | null; createdAt: string; ingredient: { name: string; unit: string } }[];
}

const reasonLabel: Record<string, string> = { PURCHASE: 'Purchased', COOKED: 'Used in cooking', WASTE: 'Wasted', CORRECTION: 'Stock count' };
const isLow = (item: Ingredient) => item.lowStockAt !== null && Number(item.quantity) <= Number(item.lowStockAt);

export default function InventoryPage() {
  const [data, setData] = useState<Inventory>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'stock';

  const reload = () => api.get<Inventory>('/api/inventory').then(setData);
  useEffect(() => { reload().catch(err => setError(err.message)); }, []);
  useSocketEvent('menu:updated', () => { reload().catch(console.error); });

  async function run(action: () => Promise<unknown>, done = 'Saved') {
    setBusy(true);
    setError('');
    try {
      await action();
      toast.success(done);
      await reload();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save');
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="p-6">{error ? <p role="alert" className="text-destructive">{error}</p> : 'Loading inventory…'}</div>;
  const low = data.ingredients.filter(isLow);

  return <div className="mx-auto max-w-6xl space-y-4">
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Tabs value={tab} onValueChange={value => setParams({ tab: value }, { replace: true })}>
        <TabsList className="h-auto flex-wrap gap-1 p-1">
          <TabsTrigger className="h-10 px-4 text-sm" value="stock">Kitchen stock{low.length > 0 && <Badge variant="destructive" className="ml-2">{low.length} low</Badge>}</TabsTrigger>
          <TabsTrigger className="h-10 px-4 text-sm" value="cooked">Food cooked</TabsTrigger>
          <TabsTrigger className="h-10 px-4 text-sm" value="offers">Offers on leftover food</TabsTrigger>
          <TabsTrigger className="h-10 px-4 text-sm" value="meals">Meal menus</TabsTrigger>
        </TabsList>
        <fieldset disabled={busy} className="min-w-0">
          <TabsContent value="stock"><StockTab data={data} run={run} /></TabsContent>
          <TabsContent value="cooked"><CookedTab data={data} run={run} /></TabsContent>
          <TabsContent value="offers"><OffersTab run={run} /></TabsContent>
          <TabsContent value="meals"><MealsTab data={data} run={run} /></TabsContent>
        </fieldset>
      </Tabs>
  </div>;
}

type Run = (action: () => Promise<unknown>, done?: string) => Promise<boolean>;

type StockFilter = 'all' | 'low' | 'out' | 'most' | 'unused' | 'today';
const stockLevel = (item: Ingredient) => {
  const quantity = Number(item.quantity);
  if (quantity <= 0) return 'out';
  if (isLow(item)) return 'low';
  if (item.lowStockAt !== null && quantity <= Number(item.lowStockAt) * 2) return 'watch';
  return 'ok';
};
const levelStyle = {
  out: { bar: 'bg-red-600', dot: 'bg-red-600', text: 'text-red-700 dark:text-red-400', label: 'Out of stock' },
  low: { bar: 'bg-red-500', dot: 'bg-red-500', text: 'text-red-700 dark:text-red-400', label: 'Low, buy soon' },
  watch: { bar: 'bg-amber-500', dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400', label: 'Getting low' },
  ok: { bar: 'bg-emerald-500', dot: 'bg-emerald-500', text: 'text-muted-foreground', label: 'Enough' },
};
const changeTypes = [
  { value: 'PURCHASE', label: 'Bought', hint: 'Adds to stock' },
  { value: 'WASTE', label: 'Wasted', hint: 'Removes from stock' },
  { value: 'CORRECTION', label: 'Counted', hint: 'Sets the exact amount you counted' },
] as const;
const shortDate = (value: string) => new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick}
    className={`h-10 rounded-full border px-4 text-sm font-medium transition-colors ${active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}>
    {children}
  </button>;
}

interface IngredientHistory {
  usedIn: { dish: string; quantity: number; times: number; plates: number }[];
  movements: { id: string; change: string; balance: string; reason: string; note: string | null; createdAt: string; dish: string | null; plates: number | null }[];
}

function StockTab({ data, run }: { data: Inventory; run: Run }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [sort, setSort] = useState<'low' | 'name' | 'used'>('low');

  const rank = { out: 0, low: 1, watch: 2, ok: 3 };
  const low = data.ingredients.filter(item => ['out', 'low'].includes(stockLevel(item))).sort((a, b) => rank[stockLevel(a)] - rank[stockLevel(b)]);
  const usedWeek = (item: Ingredient) => Number(item.usedWeek ?? 0);
  const busiest = [...data.ingredients].filter(item => usedWeek(item) > 0).sort((a, b) => usedWeek(b) - usedWeek(a)).slice(0, 10).map(item => item.id);
  const matches: Record<StockFilter, (item: Ingredient) => boolean> = {
    all: () => true,
    low: item => stockLevel(item) === 'low',
    out: item => stockLevel(item) === 'out',
    most: item => busiest.includes(item.id),
    unused: item => usedWeek(item) === 0,
    today: item => Number(item.usedToday) > 0,
  };
  const count = (key: StockFilter) => data.ingredients.filter(matches[key]).length;
  const shown = data.ingredients
    .filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()))
    .filter(matches[filter])
    .sort((a, b) => filter === 'most' || sort === 'used' ? usedWeek(b) - usedWeek(a)
      : sort === 'name' ? a.name.localeCompare(b.name)
      : rank[stockLevel(a)] - rank[stockLevel(b)] || a.name.localeCompare(b.name));
  const open = data.ingredients.find(item => item.id === openId) ?? null;

  function addIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const lowStockAt = String(fields.get('lowStockAt') ?? '');
    void run(() => api.post('/api/inventory/ingredients', {
      name: fields.get('name'), unit: fields.get('unit'), quantity: Number(fields.get('quantity')),
      lowStockAt: lowStockAt ? Number(lowStockAt) : null,
    }), 'Ingredient added').then(ok => { if (ok) { form.reset(); setAdding(false); } });
  }

  const usageText = (item: Ingredient) => usedWeek(item) > 0
    ? `Used ${qty(item.usedWeek ?? 0)} ${item.unit} this week`
    : item.lastUsedAt ? `Not used since ${new Date(item.lastUsedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'Never used in cooking';

  return <div className="space-y-3">
    {low.length > 0 && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-500/40 bg-red-50 px-4 py-3 text-red-950 dark:bg-red-950/30 dark:text-red-100">
      <span className="text-base font-semibold">{low.length} {low.length === 1 ? 'item is' : 'items are'} low</span>
      <span className="min-w-0 flex-1 truncate text-base">{low.slice(0, 5).map(item => `${item.name} (${qty(item.quantity)} ${item.unit})`).join(', ')}{low.length > 5 ? ` and ${low.length - 5} more` : ''}</span>
      <Button variant="outline" className="h-10 border-red-600/40 bg-transparent" onClick={() => setFilter(count('out') && !count('low') ? 'out' : 'low')}>Show them</Button>
    </div>}

    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 sm:max-w-xs">
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search ingredients" placeholder="Search ingredients" value={query} onChange={event => setQuery(event.target.value)} className="h-11 pl-10 text-base" />
      </div>
      <select aria-label="Sort ingredients" className="h-11 rounded-xl border border-input bg-background px-3 text-base" value={sort} onChange={event => setSort(event.target.value as typeof sort)}>
        <option value="low">Lowest stock first</option>
        <option value="name">A to Z</option>
        <option value="used">Most used first</option>
      </select>
      <Button className="h-11 gap-2 px-4 text-base sm:ml-auto" onClick={() => setAdding(!adding)}><Plus size={18} /> Add ingredient</Button>
    </div>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
      {([['all', 'All'], ['low', 'Low stock'], ['out', 'Out of stock'], ['most', 'Most used'], ['unused', 'Not used this week'], ['today', 'Used today']] as const).map(([key, label]) =>
        <FilterChip key={key} active={filter === key} onClick={() => setFilter(key)}>{label} · {key === 'most' ? busiest.length : count(key)}</FilterChip>)}
    </div>

    {adding && <form className="grid gap-2 rounded-2xl border border-border/80 bg-card p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]" onSubmit={addIngredient}>
      <Input required autoFocus name="name" aria-label="Ingredient name" placeholder="Name, e.g. Matta rice" maxLength={100} className="h-11 text-base" />
      <Input required name="unit" aria-label="Stock unit" placeholder="Unit: kg, L, pcs" maxLength={24} list="units" className="h-11 text-base" />
      <Input required name="quantity" aria-label="Opening quantity" type="number" min="0" step=".001" placeholder="In stock now" className="h-11 text-base" />
      <Input name="lowStockAt" aria-label="Low stock alert" type="number" min="0" step=".001" placeholder="Warn me below" className="h-11 text-base" />
      <Button type="submit" className="h-11">Save</Button>
      <datalist id="units"><option value="kg" /><option value="g" /><option value="L" /><option value="ml" /><option value="pcs" /></datalist>
    </form>}

    {data.ingredients.length === 0 ? <p className="rounded-2xl border border-dashed p-8 text-center text-base text-muted-foreground">No ingredients yet. Tap Add ingredient to start.</p>
      : shown.length === 0 ? <p className="rounded-2xl border border-dashed p-8 text-center text-base text-muted-foreground">Nothing matches. Try another search or filter.</p>
      : <ul className="divide-y rounded-2xl border border-border/80 bg-card">
        {shown.map(item => {
          const style = levelStyle[stockLevel(item)];
          const full = Math.max(Number(item.quantity), Number(item.lowStockAt ?? 0) * 4, 0.001);
          return <li key={item.id} aria-label={item.name}>
            <button type="button" onClick={() => setOpenId(item.id)} aria-label={`Open ${item.name}`}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left transition-colors hover:bg-muted/50 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem_auto]">
              <span className="min-w-0">
                <span className="block truncate text-base font-medium">{item.name}</span>
                <span className={`flex items-center gap-1.5 text-sm ${style.text}`}><span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} />{style.label}</span>
              </span>
              <span className="order-last col-span-3 space-y-1 sm:order-none sm:col-span-1">
                <span className="block h-2 rounded-full bg-muted" aria-hidden><span className={`block h-2 rounded-full ${style.bar}`} style={{ width: `${Math.min(100, (Number(item.quantity) / full) * 100)}%` }} /></span>
                <span className="block text-xs text-muted-foreground">{usageText(item)}</span>
              </span>
              <span className="text-right text-xl font-semibold tabular-nums">{qty(item.quantity)} <span className="text-sm font-normal text-muted-foreground">{item.unit}</span></span>
              <ChevronRight size={18} className="text-muted-foreground" />
            </button>
          </li>;
        })}
      </ul>}

    {open && <IngredientDialog item={open} run={run} onClose={() => setOpenId(null)} />}
  </div>;
}

function IngredientDialog({ item, run, onClose }: { item: Ingredient; run: Run; onClose: () => void }) {
  const [history, setHistory] = useState<IngredientHistory>();
  const [changeType, setChangeType] = useState<(typeof changeTypes)[number]['value']>('PURCHASE');
  const [warnAt, setWarnAt] = useState(item.lowStockAt === null ? '' : qty(item.lowStockAt));
  const load = () => api.get<IngredientHistory>(`/api/inventory/ingredients/${item.id}/history`).then(setHistory).catch(() => undefined);
  useEffect(() => { void load(); }, [item.id, item.quantity]);
  const style = levelStyle[stockLevel(item)];
  const most = Math.max(...(history?.usedIn.map(row => row.quantity) ?? [0]), 0.001);

  function changeStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void run(() => api.post(`/api/inventory/ingredients/${item.id}/stock`, {
      reason: changeType, quantity: Number(fields.get('quantity')), note: fields.get('note') || undefined,
    }), 'Stock updated').then(ok => ok && form.reset());
  }

  return <Dialog open onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle className="text-2xl">{item.name}</DialogTitle>
        <DialogDescription className={`flex items-center gap-1.5 text-base ${style.text}`}><span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />{style.label}</DialogDescription>
      </DialogHeader>

      <div className="grid grid-cols-3 gap-2">
        {[['In stock', `${qty(item.quantity)} ${item.unit}`], ['Used today', `${qty(item.usedToday)} ${item.unit}`], ['Used this week', `${qty(item.usedWeek ?? 0)} ${item.unit}`]].map(([label, value]) =>
          <div key={label} className="rounded-xl bg-muted p-3"><p className="text-sm text-muted-foreground">{label}</p><p className="text-xl font-semibold tabular-nums">{value}</p></div>)}
      </div>

      <section className="space-y-2 rounded-xl border p-3">
        <p className="text-base font-semibold">Update stock</p>
        <form className="space-y-2" onSubmit={changeStock}>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="What happened">
            {changeTypes.map(type => <button key={type.value} type="button" aria-pressed={changeType === type.value} onClick={() => setChangeType(type.value)}
              className={`h-11 rounded-xl border text-base font-medium ${changeType === type.value ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'}`}>{type.label}</button>)}
          </div>
          <p className="text-sm text-muted-foreground">{changeTypes.find(type => type.value === changeType)?.hint}</p>
          <div className="flex flex-wrap gap-2">
            <Input required name="quantity" aria-label={`${item.name} quantity in ${item.unit}`} type="number" min="0" step=".001" placeholder={`Amount in ${item.unit}`} className="h-11 w-40 text-base" />
            <Input name="note" aria-label="Note" placeholder="Note (optional)" maxLength={200} className="h-11 min-w-0 flex-1" />
            <Button type="submit" className="h-11 px-5">Save</Button>
          </div>
        </form>
        <form className="flex flex-wrap items-center gap-2 border-t pt-2" onSubmit={event => {
          event.preventDefault();
          void run(() => api.patch(`/api/inventory/ingredients/${item.id}`, { name: item.name, unit: item.unit, lowStockAt: warnAt === '' ? null : Number(warnAt) }), 'Warning level saved');
        }}>
          <label htmlFor="warn-at" className="text-sm font-medium">Warn me when below</label>
          <Input id="warn-at" type="number" min="0" step=".001" value={warnAt} onChange={event => setWarnAt(event.target.value)} className="h-10 w-28" />
          <span className="text-sm text-muted-foreground">{item.unit}</span>
          <Button type="submit" variant="outline" className="h-10">Save</Button>
        </form>
      </section>

      <section className="space-y-2">
        <p className="text-base font-semibold">Used in (last 30 days)</p>
        {!history ? <p className="text-sm text-muted-foreground">Loading</p> : history.usedIn.length === 0 ? <p className="text-sm text-muted-foreground">Not used in any cooking yet</p> :
          <ul className="space-y-2">{history.usedIn.map(row => <li key={row.dish} className="space-y-1">
            <div className="flex justify-between gap-2 text-sm"><span className="truncate font-medium">{row.dish}</span><span className="shrink-0 tabular-nums text-muted-foreground">{qty(row.quantity)} {item.unit} · {row.plates} plates · {row.times} {row.times === 1 ? 'time' : 'times'}</span></div>
            <div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${(row.quantity / most) * 100}%` }} /></div>
          </li>)}</ul>}
      </section>

      <section className="space-y-2">
        <p className="text-base font-semibold">History</p>
        {history && history.movements.length === 0 && <p className="text-sm text-muted-foreground">No changes yet</p>}
        <ul className="divide-y rounded-xl border">
          {history?.movements.slice(0, 50).map(move => <li key={move.id} className="flex items-center gap-3 px-3 py-2.5">
            <span className={`w-24 shrink-0 text-right text-base font-semibold tabular-nums ${Number(move.change) < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{Number(move.change) > 0 ? '+' : ''}{qty(move.change)} {item.unit}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base">{move.dish ? `Cooked ${move.plates} × ${move.dish}` : reasonLabel[move.reason] ?? move.reason}{move.note && !move.dish ? ` · ${move.note}` : ''}</span>
              <span className="block text-sm text-muted-foreground">{shortDate(move.createdAt)} · left {qty(move.balance)} {item.unit}</span>
            </span>
          </li>)}
        </ul>
      </section>
    </DialogContent>
  </Dialog>;
}

const unitLabel: Record<string, string> = { plate: 'plates', piece: 'pieces', count: 'nos' };
const units = [['plate', 'Plates'], ['piece', 'Pieces'], ['count', 'Count (nos)']] as const;
const unitOf = (dish?: Dish) => unitName(dish?.stockUnit);

function CookedTab({ data, run }: { data: Inventory; run: Run }) {
  const [dishId, setDishId] = useState('');
  const [portions, setPortions] = useState('');
  const [usage, setUsage] = useState<Record<string, string>>({});
  const [selectedReturn, setSelectedReturn] = useState('');
  const [foodQuery, setFoodQuery] = useState('');
  const [dishQuery, setDishQuery] = useState('');
  const [ingredientQuery, setIngredientQuery] = useState('');
  const [view, setView] = useState<'left' | 'cook'>('left');
  const [mealFilter, setMealFilter] = useState(data.meal ?? 'All');
  const [allHistory, setAllHistory] = useState(false);
  const batch = useRef<{ key: string; id: string } | null>(null);
  const dish = data.dishes.find(item => item.id === dishId);
  const ingredient = (id: string) => data.ingredients.find(item => item.id === id);
  const tracked = data.dishes.filter(item => item.portions !== null || item.cookedToday > 0)
    .sort((a, b) => (a.portions ?? 0) - (b.portions ?? 0) || a.name.localeCompare(b.name));
  const totals = tracked.reduce((sum, item) => ({
    cooked: sum.cooked + item.cookedToday, sold: sum.sold + item.soldToday, left: sum.left + (item.portions ?? 0),
  }), { cooked: 0, sold: 0, left: 0 });
  // Batch-cooked dishes first, then those for the current meal, then the rest.
  const rank = (item: Dish) => (item.madeToOrder ? 2 : 0) + (data.meal && item.mealPeriods.length && !item.mealPeriods.includes(data.meal) ? 1 : 0);
  const forMeal = (item: Dish) => mealFilter === 'All' || !item.mealPeriods.length || item.mealPeriods.includes(mealFilter);
  const dishChoices = data.dishes.filter(item => (dishQuery.trim() ? true : forMeal(item)) && item.name.toLowerCase().includes(dishQuery.trim().toLowerCase()))
    .sort((a, b) => rank(a) - rank(b) || Number(!a.usualBatch) - Number(!b.usualBatch) || a.name.localeCompare(b.name));
  const ingredientChoices = data.ingredients.filter(item => !(item.id in usage) && item.name.toLowerCase().includes(ingredientQuery.trim().toLowerCase()));

  function pickDish(item: Dish) {
    setDishId(item.id);
    setPortions(item.usualBatch ? String(item.usualBatch) : '');
    setDishQuery('');
  }

  // Prefill usage from the saved usual batch, scaled to the amount made; the cook can change it.
  useEffect(() => {
    const count = Number(portions) || 0;
    setUsage(Object.fromEntries((dish?.recipe ?? []).map(line => [line.ingredientId, count ? qty(Number(line.perPortion) * count) : ''])));
  }, [dishId, portions, dish?.recipe]);

  function recordBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dish) return;
    const count = Number(portions);
    const lines = Object.entries(usage).filter(([, value]) => Number(value) > 0)
      .map(([ingredientId, value]) => ({ ingredientId, quantity: Number(value) }));
    const key = JSON.stringify([dish.id, count, lines]);
    if (batch.current?.key !== key) batch.current = { key, id: newBatchId() };
    const id = batch.current.id;
    void run(() => api.post(`/api/inventory/dishes/${dish.id}/batches`, { id, portions: count, usage: lines }), 'Cooking recorded')
      .then(ok => { if (ok) { batch.current = null; setDishId(''); setPortions(''); setView('left'); } });
  }

  function saveUsual() {
    if (!dish || !Number(portions)) return;
    const count = Number(portions);
    const recipe = Object.entries(usage).filter(([, value]) => Number(value) > 0)
      .map(([ingredientId, value]) => ({ ingredientId, perPortion: Number((Number(value) / count).toFixed(6)) || 0.000001 }));
    void run(() => api.patch(`/api/inventory/dishes/${dish.id}`, { recipe, usualBatch: count }), `Usual batch saved for ${dish.name}`);
  }

  function setUnit(stockUnit: string) {
    if (!dish || (dish.stockUnit ?? 'plate') === stockUnit) return;
    void run(() => api.patch(`/api/inventory/dishes/${dish.id}`, { stockUnit }), `${dish.name} counted in ${unitLabel[stockUnit]}`);
  }

  const short = Object.entries(usage).filter(([id, value]) => Number(value) > Number(ingredient(id)?.quantity ?? 0));
  const current = dish?.stockUnit ?? 'plate';

  return <div className="space-y-4">
    <div className="grid grid-cols-3 gap-3">
      {[['Cooked today', totals.cooked], ['Sold today', totals.sold], ['Left now', totals.left]].map(([label, value]) =>
        <div key={label} className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
        </div>)}
    </div>

    <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted p-1.5" role="group" aria-label="Food cooked view">
      {([['left', 'Food left now'], ['cook', 'Record what was cooked']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}
          className={`h-12 rounded-xl text-base font-semibold ${view === value ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>{label}</button>)}
    </div>

    <div>
      {view === 'left' && <Card className="border-border/80 shadow-none">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <div>
            <CardTitle className="text-lg font-semibold">Ready to sell</CardTitle>
            <CardDescription>Lowest first</CardDescription>
          </div>
          {tracked.length > 6 && <div className="relative w-full sm:w-56">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search prepared food" placeholder="Search dishes" value={foodQuery} onChange={event => setFoodQuery(event.target.value)} className="h-11 pl-10 text-base" />
          </div>}
        </CardHeader>
        <CardContent>
          {tracked.length === 0 ? <p className="text-base text-muted-foreground">Nothing cooked yet. Use Record cooking to add the first batch.</p> :
            <table className="w-full text-base">
              <thead><tr className="border-b text-left text-sm text-muted-foreground">
                <th className="py-2 font-medium">Dish</th><th className="py-2 text-right font-medium">Cooked</th>
                <th className="py-2 text-right font-medium">Sold</th><th className="py-2 text-right font-medium">Left</th>
              </tr></thead>
              <tbody>
                {tracked.filter(item => item.name.toLowerCase().includes(foodQuery.trim().toLowerCase())).map(item => {
                  const left = item.portions ?? 0;
                  return <tr key={item.id} className="border-b last:border-0">
                    <td className="py-3 pr-2"><span className="font-medium">{item.name}</span> <span className="text-sm text-muted-foreground">{unitOf(item)}</span></td>
                    <td className="py-3 text-right tabular-nums">{item.cookedToday}</td>
                    <td className="py-3 text-right tabular-nums">{item.soldToday}</td>
                    <td className="py-3 text-right font-semibold tabular-nums">
                      {left === 0 ? <span className="text-red-700 dark:text-red-400">Sold out</span>
                        : <span className={left <= 5 ? 'text-amber-700 dark:text-amber-400' : ''}>{left}</span>}
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>}
        </CardContent>
      </Card>}

      {view === 'cook' && <Card className="mx-auto max-w-3xl border-border/80 shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg font-semibold">Record cooking</CardTitle>
          <CardDescription>Tap the dish, check the amounts, record</CardDescription>
        </CardHeader>
        <CardContent>
          {data.dishes.length === 0 ? <p className="text-base text-muted-foreground">Add a dish in Menu first.</p> : !dish ?
            <div className="space-y-3">
              <div className="relative">
                <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Find dish" placeholder="Type to find the dish" value={dishQuery} onChange={event => setDishQuery(event.target.value)} className="h-12 pl-10 text-base" />
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Cooked for">
                {['All', ...meals].map(meal => <FilterChip key={meal} active={mealFilter === meal} onClick={() => setMealFilter(meal)}>
                  {meal === 'All' ? 'All dishes' : meal}{meal === data.meal ? ' (now)' : ''}</FilterChip>)}
              </div>
              <div className="grid max-h-[460px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                {dishChoices.map(item => <button key={item.id} type="button" onClick={() => pickDish(item)}
                  className="rounded-xl border border-border bg-background p-3 text-left hover:border-primary hover:bg-primary/5">
                  <span className="block text-base font-medium leading-tight">{item.name}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {item.usualBatch ? `Usually ${item.usualBatch} ${unitOf(item)}` : item.madeToOrder ? 'Made fresh' : unitOf(item)}
                  </span>
                </button>)}
                {dishChoices.length === 0 && <p className="col-span-full text-base text-muted-foreground">{dishQuery.trim() ? 'No dish matches.' : 'No dishes set for this meal. Tap All dishes.'}</p>}
              </div>
            </div> :
            <form className="space-y-4" onSubmit={recordBatch}>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 p-3">
                <span className="text-lg font-semibold">{dish.name}</span>
                <Button type="button" variant="outline" className="h-10" onClick={() => { setDishId(''); setPortions(''); }}>Change dish</Button>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">Counted in</p>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label="Counted in">
                  {units.map(([value, label]) => <Button key={value} type="button" variant={current === value ? 'default' : 'outline'}
                    className="h-10" aria-pressed={current === value} onClick={() => setUnit(value)}>{label}</Button>)}
                </div>
              </div>
              <div className="space-y-1">
                <label htmlFor="portions-made" className="text-sm font-medium">How many {unitOf(dish)} made</label>
                <div className="flex gap-2">
                  <Input id="portions-made" aria-label="Portions made" required type="number" min="1" max="100000" step="1" value={portions}
                    onChange={event => setPortions(event.target.value)} className="h-12 w-28 text-lg" />
                  {[...new Set([dish.usualBatch, 10, 25, 50].filter((count): count is number => !!count))].slice(0, 3).map(count =>
                    <Button key={count} type="button" variant="outline" className="h-12 flex-1" onClick={() => setPortions(String(count))}>{count}</Button>)}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">Ingredients used{dish.usualBatch ? ` (filled from usual batch of ${dish.usualBatch})` : ''}</p>
                {data.ingredients.length === 0 && <p className="text-sm text-muted-foreground">Add ingredients in Kitchen stock to take them out of stock.</p>}
                {Object.keys(usage).length === 0 && data.ingredients.length > 0 && <p className="text-sm text-muted-foreground">No usual batch saved yet. Add what was used below, then tap Save as usual batch.</p>}
                <ul className="space-y-2">
                  {Object.entries(usage).map(([id, value]) => {
                    const item = ingredient(id);
                    const tooMuch = Number(value) > Number(item?.quantity ?? 0);
                    return <li key={id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-base">{item?.name}</span>
                      <Input className={`h-11 w-24 text-base ${tooMuch ? 'border-red-500' : ''}`} aria-label={`${item?.name} used`} type="number" min="0" step=".001"
                        value={value} onChange={event => setUsage({ ...usage, [id]: event.target.value })} />
                      <span className="w-8 text-sm text-muted-foreground">{item?.unit}</span>
                      <Button type="button" size="icon" variant="ghost" className="h-10 w-10" aria-label={`Remove ${item?.name}`}
                        onClick={() => setUsage(Object.fromEntries(Object.entries(usage).filter(([key]) => key !== id)))}><X size={16} /></Button>
                    </li>;
                  })}
                </ul>
                {data.ingredients.some(item => !(item.id in usage)) && <div className="space-y-2 rounded-xl border border-dashed border-input p-2">
                  <Input aria-label="Add ingredient used" placeholder="+ Add ingredient: type its name" value={ingredientQuery}
                    onChange={event => setIngredientQuery(event.target.value)} className="h-11 text-base" />
                  {ingredientQuery.trim() && <div className="flex flex-wrap gap-2">
                    {ingredientChoices.slice(0, 12).map(item => <Button key={item.id} type="button" variant="outline" className="h-10"
                      onClick={() => { setUsage({ ...usage, [item.id]: '' }); setIngredientQuery(''); }}>
                      {item.name} <span className="ml-1 text-muted-foreground">{qty(item.quantity)} {item.unit}</span></Button>)}
                    {ingredientChoices.length === 0 && <p className="text-sm text-muted-foreground">No ingredient matches.</p>}
                  </div>}
                </div>}
                {short.length > 0 && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Not enough {short.map(([id]) => ingredient(id)?.name).join(', ')} in stock</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" className="h-12 flex-1 text-base">Record cooking</Button>
                <Button type="button" variant="outline" className="h-12" disabled={!Number(portions)} onClick={saveUsual}>Save as usual batch</Button>
              </div>
            </form>}
        </CardContent>
      </Card>}
    </div>

    {data.returns.length > 0 && <Card className="border-border/80 shadow-none">
      <CardHeader className="pb-3"><CardTitle className="text-lg font-semibold">Cancelled plates</CardTitle><CardDescription>Put a cancelled, unpaid plate back only if it can still be sold</CardDescription></CardHeader>
      <CardContent className="space-y-2">{data.returns.map(item => <div key={item.id} className="flex flex-wrap items-center gap-2">
        <span className="flex-1 text-base">Bill #{item.order.orderNumber} · {item.quantity} × {item.menuItem.name}</span>
        {selectedReturn === item.id ? <>
          <Button className="h-10" onClick={() => void run(() => api.post(`/api/inventory/returns/${item.id}`, { confirmed: true }), 'Returned').then(() => setSelectedReturn(''))}>Confirm all portions are sellable</Button>
          <Button variant="outline" className="h-10" onClick={() => setSelectedReturn('')}>Cancel</Button>
        </> : <Button variant="outline" className="h-10" onClick={() => setSelectedReturn(item.id)}>Return to stock</Button>}
      </div>)}</CardContent>
    </Card>}

    <Card className="border-border/80 shadow-none">
      <CardHeader className="pb-3"><CardTitle className="text-lg font-semibold">Cooking history</CardTitle></CardHeader>
      <CardContent>
        {!data.batches.length ? <p className="text-base text-muted-foreground">No cooking recorded yet</p> : <>
          <ul className="divide-y">
            {data.batches.slice(0, allHistory ? undefined : 5).map(item => <li key={item.id} className="py-2.5">
              <p className="text-base"><span className="font-medium">{item.portions} × {item.menuItem.name}</span> <span className="text-sm text-muted-foreground">· {new Date(item.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></p>
              {item.usage.length > 0 && <p className="text-sm text-muted-foreground">Used {item.usage.map(line => `${qty(line.quantity)} ${line.unit} ${line.name}`).join(', ')}</p>}
            </li>)}
          </ul>
          {data.batches.length > 5 && <Button variant="outline" className="mt-2 h-10 w-full" onClick={() => setAllHistory(!allHistory)}>{allHistory ? 'Show less' : `Show all ${data.batches.length}`}</Button>}
        </>}
      </CardContent>
    </Card>
  </div>;
}

const rupees = (value: string | number) => `₹${Number(value).toFixed(Number(value) % 1 ? 2 : 0)}`;
const clock = (date: Date) => date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

type Offer = { name: string; price: string; offerPrice: string };
const offerTemplates: { id: string; label: string; write: (shop: string, meal: string | null, offers: Offer[]) => string }[] = [
  {
    id: 'specials', label: 'Meal specials',
    write: (shop, meal, offers) => [
      `🔥 *${shop} | ${meal ? `${meal} Specials` : "Today's Specials"}* 🔥`,
      '',
      'Your favourites at special prices, today only:',
      '',
      ...offers.map(dish => `🍽️ *${dish.name}* now just *${rupees(dish.offerPrice)}* ~${rupees(dish.price)}~`),
      '',
      '⏰ Limited time. Available while stocks last.',
      '📍 Dine in, take away or call us to order.',
      '',
      'See you soon! 😊',
    ].join('\n'),
  },
  {
    id: 'flash', label: 'Flash deal',
    write: (shop, _meal, offers) => [
      `⚡ *FLASH DEAL at ${shop}* ⚡`,
      '',
      'For the next hour only:',
      ...offers.map(dish => `✅ ${dish.name} @ *${rupees(dish.offerPrice)}* (save ${rupees(Number(dish.price) - Number(dish.offerPrice))})`),
      '',
      'Hurry in before it is gone! 🏃‍♂️',
    ].join('\n'),
  },
  {
    id: 'polite', label: 'Simple and polite',
    write: (shop, meal, offers) => [
      `Hello from *${shop}* 👋`,
      '',
      `${meal ? `This ${meal.toLowerCase()}` : 'Today'}, enjoy these dishes at a special price:`,
      ...offers.map(dish => `• ${dish.name}: ${rupees(dish.offerPrice)}`),
      '',
      'Visit us or call to place your order. Thank you for choosing us 🙏',
    ].join('\n'),
  },
];

function OffersTab({ run }: { run: Run }) {
  const { restaurantName } = useRestaurantSettings();
  const [data, setData] = useState<Leftovers>();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [template, setTemplate] = useState(offerTemplates[0].id);
  const [message, setMessage] = useState('');
  const load = () => api.get<Leftovers>('/api/inventory/leftovers').then(setData);
  useEffect(() => {
    load().catch(console.error);
    const timer = setInterval(() => load().catch(console.error), 60000);
    return () => clearInterval(timer);
  }, []);
  useSocketEvent('menu:updated', () => { load().catch(console.error); });

  const offers = (data?.dishes.filter(dish => dish.offerPrice) ?? []) as Offer[];
  const draft = offers.length ? offerTemplates.find(item => item.id === template)!.write(restaurantName, data?.meal ?? null, offers) : '';
  useEffect(() => { setMessage(draft); }, [draft]);

  const save = (id: string, price: number | null) => run(() => api.post(`/api/inventory/dishes/${id}/offer`, { price }),
    price === null ? 'Offer removed' : 'Offer price saved').then(ok => { if (ok) load(); });

  if (!data) return <p className="p-4">Loading</p>;
  // WhatsApp sending opens with the leftover alert, one hour before the next meal.
  const canSend = data.minutesLeft !== null && data.minutesLeft <= 60;
  const opensAt = data.minutesLeft !== null ? new Date(Date.now() + (data.minutesLeft - 60) * 60000) : null;

  return <div className="space-y-4">
    <Card className="border-border/80 shadow-none">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Food left now</CardTitle>
        <CardDescription>
          {data.nextMeal ? `${data.nextMeal} starts in ${data.minutesLeft} min. ` : ''}
          Set a lower price to sell leftover food. Bills use the offer price until the end of today.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {data.dishes.length === 0 ? <p className="text-base text-muted-foreground">No cooked food is left. Food shows here after you record cooking in Food cooked.</p> :
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.dishes.map(dish => <div key={dish.id} className={`space-y-3 rounded-xl border p-4 ${dish.offerPrice ? 'border-emerald-500/50 bg-emerald-500/5' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-base font-semibold leading-snug">{dish.name}</p>
                <span className="shrink-0 text-sm text-muted-foreground">{dish.portions} left</span>
              </div>
              {dish.offerPrice ? <div className="flex items-center justify-between gap-2">
                <p className="text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{rupees(dish.offerPrice)} <span className="text-base font-normal text-muted-foreground line-through">{rupees(dish.price)}</span></p>
                <Button variant="outline" className="h-11" onClick={() => save(dish.id, null)}>End offer</Button>
              </div> : <form className="flex items-center gap-2" onSubmit={event => { event.preventDefault(); save(dish.id, Number(prices[dish.id])); }}>
                <span className="text-sm text-muted-foreground">Now {rupees(dish.price)} →</span>
                <Input required className="h-11 w-24 text-base" type="number" min="1" step="0.5" max={Number(dish.price) - 0.5}
                  aria-label={`Offer price for ${dish.name}`} placeholder="₹" value={prices[dish.id] ?? ''}
                  onChange={event => setPrices({ ...prices, [dish.id]: event.target.value })} />
                <Button type="submit" className="h-11">Save offer</Button>
              </form>}
            </div>)}
          </div>}
      </CardContent>
    </Card>

    <Card className="border-border/80 shadow-none">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Tell customers on WhatsApp</CardTitle>
        <CardDescription>Pick a message style. WhatsApp opens with it ready; choose your customers group and press Send once.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!offers.length ? <p className="text-base text-muted-foreground">Save an offer price above to write the message.</p> : <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Message style">
            {offerTemplates.map(item => <FilterChip key={item.id} active={template === item.id} onClick={() => setTemplate(item.id)}>{item.label}</FilterChip>)}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <textarea aria-label="Offer message" className="min-h-64 w-full rounded-xl border bg-background p-3 text-base" value={message} onChange={event => setMessage(event.target.value)} />
            <div className="rounded-xl bg-[#e5ddd5] p-4 dark:bg-[#0b141a]" aria-label="WhatsApp preview">
              <div className="ml-auto max-w-sm whitespace-pre-wrap rounded-lg rounded-tr-none bg-[#d9fdd3] p-3 text-[15px] leading-snug text-[#111b21] shadow-sm dark:bg-[#005c4b] dark:text-[#e9edef]">
                {message.split(/(\*[^*\n]+\*|~[^~\n]+~)/g).map((part, index) => part.startsWith('*') && part.endsWith('*') && part.length > 2
                  ? <strong key={index}>{part.slice(1, -1)}</strong>
                  : part.startsWith('~') && part.endsWith('~') && part.length > 2 ? <s key={index}>{part.slice(1, -1)}</s> : part)}
              </div>
            </div>
          </div>
          <Button className="h-12 gap-2 px-5 text-base" disabled={!canSend} onClick={() => void openExternalUrl(`https://wa.me/?text=${encodeURIComponent(message)}`)}>
            <MessageCircle size={20} /> Send on WhatsApp
          </Button>
          {!canSend && <p className="text-sm text-muted-foreground">
            {opensAt ? `Sending opens at ${clock(opensAt)}, one hour before ${data.nextMeal}, when the leftover alert starts.` : 'Set meal times in Meal menus to send offers.'}
          </p>}
          <p className="text-sm text-muted-foreground">No group yet? Make one in WhatsApp, then save its invite link in Customers so new customers can join.</p>
        </>}
      </CardContent>
    </Card>
  </div>;
}

const mealColors = ['bg-amber-400', 'bg-orange-500', 'bg-teal-500', 'bg-indigo-500'];

function MealsTab({ data, run }: { data: Inventory; run: Run }) {
  const [periods, setPeriods] = useState(() => Object.fromEntries(data.dishes.map(dish => [dish.id, dish.mealPeriods])));
  const [starts, setStarts] = useState(() => data.schedule?.starts ?? defaultStarts);
  const [activeMeal, setActiveMeal] = useState(data.meal ?? meals[0]);
  const [query, setQuery] = useState('');
  const changed = data.dishes.filter(dish => [...(periods[dish.id] ?? [])].sort().join() !== [...dish.mealPeriods].sort().join());
  const toggle = (id: string, meal: string) => setPeriods(current => ({
    ...current, [id]: current[id]?.includes(meal) ? current[id].filter(value => value !== meal) : [...(current[id] ?? []), meal],
  }));
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const inMeal = (meal: string) => data.dishes.filter(dish => periods[dish.id]?.includes(meal));
  const allDay = data.dishes.filter(dish => !periods[dish.id]?.length);
  const shown = data.dishes.filter(dish => dish.name.toLowerCase().includes(query.trim().toLowerCase()));

  function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(() => api.patch('/api/inventory/schedule', { timezone: fields.get('timezone'), starts }), 'Meal times saved');
  }

  // Day segments from midnight; the last meal wraps past midnight to the first start.
  const segments = [{ meal: meals[3], from: 0, to: starts[0], color: 3 },
    ...meals.map((meal, index) => ({ meal, from: starts[index], to: index === 3 ? 1440 : starts[index + 1], color: index }))];

  return <div className="space-y-4">
    <Card className="border-border/80 shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg font-semibold">Meal times</CardTitle>
        <CardDescription>
          {data.schedule ? <>Now serving <strong>{data.meal}</strong>. </> : 'Timed menus are off until you save meal times. '}
          Each meal runs until the next one starts. <Link to="/today-menu" className="text-primary underline underline-offset-4">Open the customer menu</Link>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="relative mb-2 flex h-10 overflow-hidden rounded-xl" aria-hidden>
          {segments.map((segment, index) => <div key={index} className={`${mealColors[segment.color]} flex items-center justify-center overflow-hidden text-sm font-medium text-white`}
            style={{ width: `${((segment.to - segment.from) / 1440) * 100}%` }}>{index > 0 && segment.to - segment.from >= 150 ? segment.meal : ''}</div>)}
          <div className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${(nowMinutes / 1440) * 100}%` }} />
        </div>
        <div className="mb-4 flex justify-between text-xs text-muted-foreground"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>12 am</span></div>
        <form className="space-y-3" onSubmit={saveSchedule}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {meals.map((meal, index) => <label key={meal} className="space-y-1 text-sm font-medium">
              <span className="flex items-center gap-2"><span className={`h-3 w-3 rounded-full ${mealColors[index]}`} />{meal} starts</span>
              <Input required type="time" name={meal} value={clockTime(starts[index])} className="h-11 text-base"
                onChange={event => setStarts(starts.map((value, position) => position === index ? toMinutes(event.target.value) : value))} />
            </label>)}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm font-medium">Timezone<Input required name="timezone" defaultValue={data.schedule?.timezone ?? 'Asia/Kolkata'} className="h-11 w-48" /></label>
            <Button type="submit" variant="outline" className="h-11">Save meal times</Button>
          </div>
        </form>
      </CardContent>
    </Card>

    <Card className="border-border/80 shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg font-semibold">Dishes per meal</CardTitle>
        <CardDescription>Pick a meal, then tap dishes to add or remove them. Dishes in no meal are served all day.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="tablist" aria-label="Meal">
          {meals.map((meal, index) => <button key={meal} type="button" role="tab" aria-selected={activeMeal === meal} onClick={() => setActiveMeal(meal)}
            className={`rounded-xl border p-3 text-left transition-colors ${activeMeal === meal ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'}`}>
            <span className="flex items-center gap-2 text-base font-semibold"><span className={`h-3 w-3 rounded-full ${mealColors[index]}`} />{meal}</span>
            <span className="text-sm text-muted-foreground">{inMeal(meal).length} dishes</span>
          </button>)}
        </div>
        <div className="relative sm:max-w-xs">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search dishes for meal" placeholder="Search dishes" value={query} onChange={event => setQuery(event.target.value)} className="h-11 pl-10 text-base" />
        </div>
        <div className="flex flex-wrap gap-2">
          {shown.map(dish => {
            const on = periods[dish.id]?.includes(activeMeal) ?? false;
            return <button key={dish.id} type="button" aria-pressed={on} aria-label={`${dish.name} at ${activeMeal}`} onClick={() => toggle(dish.id, activeMeal)}
              className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-base transition-colors ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'}`}>
              {on ? <Check size={16} /> : <Plus size={16} className="text-muted-foreground" />}{dish.name}
            </button>;
          })}
        </div>
        {allDay.length > 0 && <p className="text-sm text-muted-foreground">Served all day: {allDay.map(dish => dish.name).join(', ')}</p>}
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <Button className="h-11 px-5" disabled={!changed.length} onClick={() => void run(() => Promise.all(changed.map(dish =>
            api.patch(`/api/inventory/dishes/${dish.id}`, { mealPeriods: periods[dish.id] }))), 'Meal menus saved')}>
            Save meal menus{changed.length > 0 && ` (${changed.length})`}
          </Button>
          {changed.length > 0 && <Button variant="ghost" className="h-11" onClick={() => setPeriods(Object.fromEntries(data.dishes.map(dish => [dish.id, dish.mealPeriods])))}>Undo changes</Button>}
        </div>
      </CardContent>
    </Card>
  </div>;
}
