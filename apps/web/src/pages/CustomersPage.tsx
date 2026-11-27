import { useEffect, useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { MessageCircle, Pencil, Trash2, Search } from 'lucide-react';
import api from '../lib/api';
import { openExternalUrl } from '../lib/tauri';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';

interface Customer { id: string; name: string; phone: string; location: string | null; visits: number; spent: number; lastVisit: string | null }
interface Insights {
  days: number; orders: number; revenue: number; repeatCustomers: number;
  topCustomers: { phone: string; name: string; location: string | null; visits: number; spent: number; lastVisit: string }[];
  topDishes: { name: string; quantity: number; revenue: number; orders: number }[];
  meals: { meal: string; orders: number; revenue: number }[];
}

/** Customers with this many visits are marked as regulars. */
const REGULAR_VISITS = 3;
const money = (value: number) => `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const date = (value: string | null) => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—';
const waNumber = (phone: string) => { const digits = phone.replace(/\D/g, ''); return digits.length === 10 ? `91${digits}` : digits; };

export default function CustomersPage() {
  return <div className="mx-auto max-w-6xl space-y-4"><CustomerList /></div>;
}

function CustomerList() {
  const [data, setData] = useState<{ customers: Customer[]; groupLink: string | null }>();
  const [editing, setEditing] = useState<Customer | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get<{ customers: Customer[]; groupLink: string | null }>('/api/customers').then(setData);
  useEffect(() => { load().catch(err => toast.error(err.message)); }, []);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await action(); toast.success(done); await load(); return true; }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); return false; }
    finally { setBusy(false); }
  }

  function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = { name: fields.get('name'), phone: String(fields.get('phone')).replace(/[\s-]/g, ''), location: fields.get('location') || null };
    void run(() => editing ? api.patch(`/api/customers/${editing.id}`, body) : api.post('/api/customers', body), editing ? 'Customer updated' : 'Customer added')
      .then(ok => { if (ok) { form.reset(); setEditing(null); } });
  }

  function saveLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(() => api.put('/api/customers/group-link', { link: new FormData(event.currentTarget).get('link') || null }), 'Group link saved');
  }

  if (!data) return <p className="p-4">Loading</p>;
  // Most visits first, so regular customers are always at the top.
  const shown = data.customers
    .filter(customer => `${customer.name} ${customer.phone} ${customer.location ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => b.visits - a.visits || b.spent - a.spent || a.name.localeCompare(b.name));
  const invite = (customer: Customer) => openExternalUrl(`https://wa.me/${waNumber(customer.phone)}?text=${encodeURIComponent(`Hello ${customer.name}, join our WhatsApp group to get today's offers first: ${data.groupLink}`)}`);

  return <fieldset disabled={busy} className="min-w-0 space-y-4">
    <Card className="border-border/80 shadow-none">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">{editing ? `Edit ${editing.name}` : 'Add a customer'}</CardTitle>
        <CardDescription>Customers are also saved by themselves when you type their phone number on a bill.</CardDescription>
      </CardHeader>
      <CardContent>
        <form key={editing?.id ?? 'new'} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]" onSubmit={saveCustomer}>
          <Input required name="name" aria-label="Customer name" placeholder="Name" maxLength={100} defaultValue={editing?.name} className="h-11 text-base" />
          <Input required name="phone" type="tel" inputMode="tel" aria-label="Phone number" placeholder="Phone number" defaultValue={editing?.phone} className="h-11 text-base" />
          <Input name="location" aria-label="Area or place" placeholder="Area or place" maxLength={200} defaultValue={editing?.location ?? ''} className="h-11 text-base" />
          <div className="flex gap-2">
            <Button type="submit" className="h-11 flex-1 px-5 text-base">{editing ? 'Save' : 'Add customer'}</Button>
            {editing && <Button type="button" variant="ghost" className="h-11" onClick={() => setEditing(null)}>Cancel</Button>}
          </div>
        </form>
      </CardContent>
    </Card>

    <Card className="border-border/80 shadow-none">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">WhatsApp group for offers</CardTitle>
        <CardDescription>Make a group in WhatsApp, copy its invite link, and paste it here. Then tap Invite next to a customer to send them the link.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-wrap gap-2" onSubmit={saveLink}>
          <Input name="link" type="url" aria-label="WhatsApp group invite link" placeholder="https://chat.whatsapp.com/…" defaultValue={data.groupLink ?? ''} className="h-11 min-w-0 flex-1 text-base" />
          <Button type="submit" variant="outline" className="h-11 px-5">Save link</Button>
        </form>
      </CardContent>
    </Card>

    <Card className="border-border/80 shadow-none">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-lg font-semibold">{data.customers.length} customers</CardTitle>
        <div className="relative w-full sm:w-72">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search customers" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)} className="h-11 pl-10 text-base" />
        </div>
      </CardHeader>
      <CardContent>
        {shown.length === 0 ? <p className="text-base text-muted-foreground">{data.customers.length ? 'No customer matches your search' : 'No customers yet. Add one above or type a phone number on a bill.'}</p> :
          <div className="overflow-x-auto"><Table>
            <TableHeader><TableRow>
              <TableHead>Name</TableHead><TableHead>Phone</TableHead><TableHead>Area</TableHead>
              <TableHead className="text-right">Visits</TableHead><TableHead className="text-right">Spent</TableHead><TableHead className="text-right">Last visit</TableHead><TableHead />
            </TableRow></TableHeader>
            <TableBody>{shown.map(customer => <TableRow key={customer.id}>
              <TableCell className="text-base font-medium">{customer.name}{customer.visits >= REGULAR_VISITS && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">Regular</span>}</TableCell>
              <TableCell className="tabular-nums">{customer.phone}</TableCell>
              <TableCell className="text-muted-foreground">{customer.location || '—'}</TableCell>
              <TableCell className="text-right tabular-nums">{customer.visits}</TableCell>
              <TableCell className="text-right tabular-nums">{money(customer.spent)}</TableCell>
              <TableCell className="text-right text-muted-foreground">{date(customer.lastVisit)}</TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  {data.groupLink && <Button variant="outline" className="h-10 gap-1.5" onClick={() => void invite(customer)}><MessageCircle size={16} /> Invite</Button>}
                  <Button variant="ghost" className="h-10 gap-1.5" onClick={() => setEditing(customer)}><Pencil size={16} /> Edit</Button>
                  <Button variant="ghost" className="h-10 gap-1.5 text-muted-foreground hover:text-destructive" onClick={() => {
                    if (confirm(`Delete ${customer.name}? Their past bills stay.`)) void run(() => api.delete(`/api/customers/${customer.id}`), 'Customer deleted');
                  }}><Trash2 size={16} /> Delete</Button>
                </div>
              </TableCell>
            </TableRow>)}</TableBody>
          </Table></div>}
      </CardContent>
    </Card>
  </fieldset>;
}
