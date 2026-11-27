import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, X } from 'lucide-react';
import api from '../lib/api';
import { useSocketEvent } from '../lib/socket';
import { useAuthStore } from '../store/authStore';
import { Button } from './ui/button';
import FoodLeftDialog from './FoodLeftDialog';

export interface Leftovers {
  meal: string | null;
  nextMeal: string | null;
  minutesLeft: number | null;
  alert: boolean;
  dishes: { id: string; name: string; portions: number; price: string; offerPrice: string | null }[];
}

/** Warns the owner when cooked food is still left within an hour of the next meal. */
export default function LeftoverAlert() {
  const role = useAuthStore(state => state.profile?.role);
  const navigate = useNavigate();
  const [data, setData] = useState<Leftovers>();
  const [listOpen, setListOpen] = useState(false);
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('leftover-alert-hidden'));
  const enabled = role === 'ADMIN' || role === 'MANAGER';

  const load = () => { if (enabled) api.get<Leftovers>('/api/inventory/leftovers').then(setData).catch(() => undefined); };
  useEffect(() => {
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [enabled]);
  useSocketEvent('menu:updated', load);

  const key = data ? `${new Date().toDateString()}:${data.nextMeal}` : '';
  if (!enabled || !data?.alert || hidden === key) return null;
  const plates = data.dishes.reduce((sum, dish) => sum + dish.portions, 0);

  return <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-500/30 bg-amber-50 px-4 py-2.5 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100 sm:px-6">
    <Clock size={20} className="shrink-0" />
    <p className="min-w-0 flex-1 text-base">
      <strong className="font-semibold">{data.nextMeal} starts in {data.minutesLeft} min</strong>
      <span className="text-amber-900/80 dark:text-amber-100/80"> · {plates} plates left in {data.dishes.length} {data.dishes.length === 1 ? 'dish' : 'dishes'}</span>
    </p>
    <Button variant="outline" className="h-10 border-amber-600/40 bg-transparent px-4 hover:bg-amber-100 dark:hover:bg-amber-900/40" onClick={() => setListOpen(true)}>See food left</Button>
    <Button className="h-10 px-4" onClick={() => navigate('/inventory?tab=offers')}>Give offer price</Button>
    <Button variant="ghost" size="icon" className="h-10 w-10" aria-label="Hide until next meal" title="Hide until next meal"
      onClick={() => { sessionStorage.setItem('leftover-alert-hidden', key); setHidden(key); }}>
      <X size={20} />
    </Button>
    <FoodLeftDialog open={listOpen} onOpenChange={setListOpen} dishes={data.dishes} />
  </div>;
}
