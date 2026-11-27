import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import MenuImage from '../components/MenuImage';
import { fetchCurrentMenu, type KioskCategory } from '../services/kiosk.service';
import { unitName } from '../lib/units';

export default function CurrentMenuPage() {
  const [menu, setMenu] = useState<{ meal: string | null; categories: KioskCategory[] }>();
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const { meal, categories } = await fetchCurrentMenu();
        if (active) {
          setMenu({ meal, categories: categories.filter(category => category.items.length) });
          setError(false);
        }
      } catch {
        if (active) setError(true);
      }
    }
    void refresh();
    const timer = setInterval(refresh, 15000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  return <main className="h-[100dvh] overflow-y-auto bg-background text-foreground">
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <h1 className="text-2xl font-bold sm:text-3xl">{menu?.meal ? `${menu.meal} menu` : 'Current menu'}</h1>
        <Link to="/kiosk" className="font-medium text-primary underline underline-offset-4">Place an order</Link>
      </header>
      {error ? <p role="alert">Unable to refresh the menu. Please ask staff for availability.</p>
        : !menu ? <p>Loading menu…</p>
        : !menu.categories.length ? <p>No dishes are available right now.</p>
        : menu.categories.map(category => <section key={category.id} className="space-y-3">
          <h2 className="text-lg font-semibold">{category.name}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {category.items.map(item => <article key={item.id} className="flex min-w-0 gap-3 rounded-xl border bg-card p-3">
              {item.imageUrl && <MenuImage src={item.imageUrl} alt="" fallback={null} className="h-16 w-16 rounded-lg object-cover" />}
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">{item.name}</h3>
                {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
                {item.portions != null && <p className="text-sm text-muted-foreground">{item.portions} {unitName(item.stockUnit)} available</p>}
              </div>
              <span className="font-semibold">₹{item.price.toFixed(2)}</span>
            </article>)}
          </div>
        </section>)}
    </div>
  </main>;
}
