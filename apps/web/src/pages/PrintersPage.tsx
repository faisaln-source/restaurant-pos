import { useEffect, useState } from 'react';
import api from '../lib/api';
import { Button } from '../components/ui/button';

export default function PrintersPage() {
  const [printers, setPrinters] = useState<string[]>([]);
  const [settings, setSettings] = useState({ kitchen: '', receipt: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void Promise.all([api.get<string[]>('/api/printers'), api.get<typeof settings>('/api/printers/settings')])
      .then(([names, saved]) => { setPrinters(names); setSettings(saved); })
      .catch(error => setMessage(error.message));
  }, []);
  return <section className="mx-auto max-w-xl space-y-5">
    <h1 className="text-2xl font-bold">Printers</h1>
    <p className="text-sm text-muted-foreground">Kitchen tickets print automatically. Customer receipts print when you choose Print in the receipt.</p>
    {(['kitchen', 'receipt'] as const).map(kind => <label key={kind} className="block space-y-2">
      <span>{kind === 'kitchen' ? 'Kitchen printer' : 'Customer receipt printer'}</span>
      <select aria-label={`${kind} printer`} className="w-full rounded-xl border bg-card p-3" value={settings[kind]} onChange={event => setSettings({ ...settings, [kind]: event.target.value })}>
        <option value="">Select printer</option>
        {printers.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>)}
    <Button disabled={busy} onClick={async () => {
      setBusy(true);
      try { await api.put('/api/printers/settings', settings); setMessage('Printer settings saved for the restaurant.'); }
      catch (error: any) { setMessage(error.message); }
      finally { setBusy(false); }
    }}>Save printers</Button>
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
