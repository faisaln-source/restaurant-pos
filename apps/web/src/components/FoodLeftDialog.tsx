import { useState } from 'react';
import { Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { unitName } from '../lib/units';

export interface FoodLeft { id: string; name: string; portions?: number | null; stockUnit?: string; offerPrice?: string | number | null }

/** Plates of cooked food still unsold, lowest first, so running-out dishes are seen first. */
export default function FoodLeftDialog({ open, onOpenChange, dishes, lowAt = 5 }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dishes: FoodLeft[];
  lowAt?: number;
}) {
  const [query, setQuery] = useState('');
  const counted = dishes.filter(dish => dish.portions != null);
  const shown = counted
    .filter(dish => dish.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (a.portions ?? 0) - (b.portions ?? 0) || a.name.localeCompare(b.name));
  const total = counted.reduce((sum, dish) => sum + (dish.portions ?? 0), 0);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[85dvh] overflow-hidden sm:max-w-lg flex flex-col">
      <DialogHeader>
        <DialogTitle className="text-xl">Food left now</DialogTitle>
        <DialogDescription className="text-base">{total} cooked items in {counted.length} dishes. Lowest first.</DialogDescription>
      </DialogHeader>
      {counted.length > 8 && <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search food left" placeholder="Search dishes" value={query} onChange={event => setQuery(event.target.value)} className="h-11 pl-10 text-base" />
      </div>}
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-xl border">
        {shown.length === 0 && <li className="p-4 text-base text-muted-foreground">{counted.length ? 'No dish matches' : 'No cooked food is left'}</li>}
        {shown.map(dish => {
          const left = dish.portions ?? 0;
          const tone = left === 0 ? 'text-red-700 dark:text-red-400' : left <= lowAt ? 'text-amber-700 dark:text-amber-400' : 'text-foreground';
          return <li key={dish.id} className="flex items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 truncate text-base">{dish.name}</span>
            {dish.offerPrice ? <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-sm text-emerald-700 dark:text-emerald-400">On offer</span> : null}
            <span className={`w-32 shrink-0 text-right text-lg font-semibold tabular-nums ${tone}`}>{left === 0 ? 'Sold out' : `${left} ${unitName(dish.stockUnit)} left`}</span>
          </li>;
        })}
      </ul>
    </DialogContent>
  </Dialog>;
}
