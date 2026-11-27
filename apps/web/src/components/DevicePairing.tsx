import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { BrowserQRCodeReader, IScannerControls } from '@zxing/browser';
import api, { setAccessToken, setRefreshToken } from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from './ui/select';
import type { AuthTokens } from '../lib/types';
import { Smartphone } from 'lucide-react';
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { checkRestaurantConnection, restaurantJson, RestaurantRequestError } from '../lib/restaurantConnection';
import { validateServerUrl } from '../lib/server';

export function AdminDevicePairing() {
  const profile = useAuthStore(s => s.profile);
  const [requests, setRequests] = useState<{ id: string; deviceName: string }[]>([]);
  const [addresses, setAddresses] = useState<string[]>([]);
  const [address, setAddress] = useState('');
  const [qr, setQr] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [pins, setPins] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const seenRequests = useRef(new Set<string>());
  const refresh = async () => {
    const data = await api.get<{ records: typeof requests; addresses: string[] }>('/api/pairing');
    setRequests(data.records); setAddresses(data.addresses);
    if (data.records.some(r => !seenRequests.current.has(r.id))) setOpen(true);
    data.records.forEach(r => seenRequests.current.add(r.id));
    setAddress(a => a || data.addresses[0] || '');
  };
  useEffect(() => {
    if (profile?.role !== 'ADMIN') return;
    void refresh().catch(() => {});
    const timer = setInterval(() => void refresh().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [profile?.role]);
  if (profile?.role !== 'ADMIN') return null;
  const act = async (id: string, action: string) => {
    setBusy(true); setError('');
    try { await api.post(`/api/pairing/${id}/${action}`, { role: roles[id] || 'WAITER', pin: pins[id] }); await refresh(); window.dispatchEvent(new Event('staff:changed')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Approval failed'); }
    finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant="ghost" size="sm" className="h-10 gap-2 rounded-lg px-2 text-muted-foreground hover:text-foreground" aria-label={`Manage paired devices${requests.length ? `, ${requests.length} awaiting approval` : ''}`} title="Manage paired devices">
      <Smartphone className="h-4 w-4" />
      <span className="hidden lg:inline">Devices</span>
      {requests.length > 0 && <span className="rounded-full bg-muted px-1.5 text-xs font-semibold">{requests.length}</span>}
    </Button></DialogTrigger>
    <DialogContent className="sm:max-w-md max-h-[85dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Pair mobile device</DialogTitle><DialogDescription>Connect and approve staff phones and tablets.</DialogDescription></DialogHeader>
      <div className="space-y-4 text-sm">
      <p>Phone and computer must be on the same restaurant network. Use the computer’s Wi-Fi/Ethernet address, not a virtual adapter address. Confirm the device name before approval.</p>
      <label>Computer address<Input list="restaurant-addresses" value={address} onChange={e => { setAddress(e.target.value); setQr(''); }} /></label>
      <datalist id="restaurant-addresses">{addresses.map(a => <option key={a} value={a} />)}</datalist>
      <Button disabled={busy} onClick={async () => {
        setError(''); setBusy(true);
        try {
          const server = new URL(address);
          if (!['http:', 'https:'].includes(server.protocol) || ['localhost', '127.0.0.1'].includes(server.hostname)) throw Error('Use the computer’s LAN address');
          const { invite } = await api.post<{ invite: string }>('/api/pairing/invite');
          setQr(await QRCode.toDataURL(JSON.stringify({ type: 'restaurant-pos-pair', server: server.origin, invite })));
        } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate QR'); }
        finally { setBusy(false); }
      }}>Generate pairing QR</Button>
      {qr && <><img src={qr} alt="Scan to request device access" className="w-52" /><p>Single use; expires in 10 minutes.</p></>}
      {requests.map(r => <div key={r.id} className="border rounded p-3 space-y-2"><p>Device approval requested: <strong>{r.deviceName}</strong></p>
        <Select disabled={busy} value={roles[r.id] || 'WAITER'} onValueChange={role => setRoles(current => ({ ...current, [r.id]: role }))}>
          <SelectTrigger aria-label={`Role for ${r.deviceName}`} className="h-11 border-slate-600 bg-slate-900 text-slate-100 focus:ring-orange-400"><SelectValue /></SelectTrigger>
          <SelectContent className="z-[100] border-slate-600 bg-slate-900 text-slate-100 shadow-xl">
            {['WAITER', 'KITCHEN', 'CASHIER', 'MANAGER'].map(role => <SelectItem key={role} value={role} className="min-h-10 cursor-pointer text-slate-100 focus:bg-orange-500/20 focus:text-orange-200 data-[state=checked]:bg-orange-500/15 data-[state=checked]:text-orange-200">{role.charAt(0) + role.slice(1).toLowerCase()}</SelectItem>)}
          </SelectContent>
        </Select>
        <label className="block">Staff login PIN (4 digits)<Input type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={pins[r.id] || ''} onChange={e => setPins({ ...pins, [r.id]: e.target.value.replace(/\D/g, '') })} /></label>
        <p>Give this PIN to the staff member for future logins. Change it later under Staff → Edit.</p>
        <Button disabled={busy || !/^\d{4}$/.test(pins[r.id] || '')} onClick={() => void act(r.id, 'approve')}>Approve</Button>
        <Button disabled={busy} variant="outline" onClick={() => void act(r.id, 'reject')}>Reject</Button>
      </div>)}
      {error && <p role="alert">{error}</p>}
      </div>
    </DialogContent>
  </Dialog>;
}

export function MobileDevicePairing({ onLogin }: { onLogin: (result: AuthTokens) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [serverAddress, setServerAddress] = useState('');
  const [lastScan, setLastScan] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const active = useRef(false);
  const mounted = useRef(true);
  const scanVersion = useRef(0);
  const request = useRef<{ invite: string; server: string; claim: string } | undefined>(undefined);
  const approvalVersion = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; scanVersion.current++; approvalVersion.current++; controls.current?.stop(); if (timer.current) clearInterval(timer.current); };
  }, []);
  const scanned = async (text: string) => {
    if (active.current) return;
    active.current = true; controls.current?.stop(); setScanning(false);
    setConnecting(true); setError('');
    try {
      const qr = JSON.parse(text);
      if (!qr || qr.type !== 'restaurant-pos-pair' || typeof qr.server !== 'string' || !/^[a-f0-9]{64}$/.test(qr.invite)) throw Error('Invalid restaurant pairing QR');
      const server = validateServerUrl(qr.server);
      if (['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(new URL(server).hostname)) throw Error('This QR uses a computer-only address. Generate a QR using the computer’s Wi-Fi/Ethernet IP address.');
      setServerAddress(server); setLastScan(text);
      if (!request.current || request.current.invite !== qr.invite || request.current.server !== server) {
        request.current = { invite: qr.invite, server, claim: Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('') };
      }
      const { claim } = request.current;
      await checkRestaurantConnection(server);
      if (!mounted.current) return;
      await restaurantJson(server, '/api/pairing/request', { method: 'POST', body: { invite: qr.invite, claim, name } });
      if (!mounted.current) return;
      localStorage.setItem('pos_server_url', server); setPending(true);
      const version = ++approvalVersion.current;
      let polling = false;
      const deadline = Date.now() + 10 * 60_000;
      timer.current = setInterval(async () => {
        if (polling || !mounted.current || version !== approvalVersion.current) return; polling = true;
        try {
          if (Date.now() > deadline) throw new RestaurantRequestError(401, 'Pairing expired. Ask the administrator for a new QR.');
          const result = await restaurantJson<AuthTokens & { status: string }>(server, '/api/pairing/claim', { method: 'POST', body: { claim } });
          if (!mounted.current || version !== approvalVersion.current) return;
          setError('');
          if (result.status === 'APPROVED') {
            clearInterval(timer.current); setAccessToken(result.accessToken); setRefreshToken(result.refreshToken); onLogin(result);
          } else if (result.status === 'REJECTED' || result.status === 'CLAIMED') throw new RestaurantRequestError(409, 'Device request rejected or already used. Ask the admin for a new QR.');
        } catch (e) {
          if (!mounted.current || version !== approvalVersion.current) return;
          if (e instanceof RestaurantRequestError) { clearInterval(timer.current); setPending(false); active.current = false; }
          setError(e instanceof Error ? e.message : 'Connection interrupted. Retrying approval check…');
        }
        finally { polling = false; }
      }, 2000);
    } catch (e) { active.current = false; if (mounted.current) setError(e instanceof Error ? e.message : 'Invalid QR'); }
    finally { if (mounted.current) setConnecting(false); }
  };
  return <section className="rounded-xl border p-4" aria-label="Restaurant QR pairing"><h2 className="font-semibold">Scan QR to join restaurant</h2>
    <div className="flex flex-col items-start gap-4 pt-4"><label className="flex w-full flex-col gap-2">Your name / device name<Input value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="Alex — waiter tablet" /></label>
      <Button className="min-h-11" disabled={name.trim().length < 2 || pending || scanning || connecting} onClick={async () => {
        setError(''); setScanning(true);
        const version = ++scanVersion.current;
        try {
          const reader = new BrowserQRCodeReader();
          controls.current = await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, video.current!, result => { if (result && mounted.current && version === scanVersion.current) void scanned(result.getText()); });
          if (active.current) controls.current.stop();
        } catch { if (mounted.current) { setScanning(false); setError('Camera unavailable. Allow camera permission and try again.'); } }
      }}>Scan restaurant QR</Button>
      <video ref={video} className={scanning ? 'w-full max-h-[40dvh] aspect-[4/3] rounded-xl object-cover bg-black' : 'hidden'} muted playsInline />
      {scanning && <Button variant="outline" onClick={() => { scanVersion.current++; controls.current?.stop(); setScanning(false); }}>Cancel scan</Button>}
      {connecting && <p role="status">Connecting to {serverAddress || 'restaurant computer'}…</p>}
      {lastScan && !pending && <div className="w-full space-y-2"><label className="block">Restaurant computer address<Input aria-label="Pairing server address" type="url" value={serverAddress} disabled={connecting} onChange={e => setServerAddress(e.target.value)} /></label><Button variant="outline" disabled={connecting || name.trim().length < 2} onClick={() => void scanned(JSON.stringify({ ...JSON.parse(lastScan), server: serverAddress }))}>Retry connection</Button></div>}
      {pending && <p role="status">Waiting for administrator approval and role assignment…</p>}
      {pending && <Button variant="outline" onClick={() => { approvalVersion.current++; if (timer.current) clearInterval(timer.current); setPending(false); active.current = false; setError('Stopped checking. Retry this request or ask the administrator for a new QR.'); }}>Stop waiting</Button>}
      {error && <p role="alert">{error}</p>}
    </div>
  </section>;
}
