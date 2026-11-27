import { ReactNode, useEffect, useState } from 'react';
import api from '../lib/api';
import { getServerUrl } from '../lib/server';
import { isTauri } from '../lib/tauri';
import { useAuthStore } from '../store/authStore';
import { connectSocket } from '../lib/socket';

export default function RestaurantLicenseGate({ children }: { children: ReactNode }) {
  const profile = useAuthStore(s => s.profile);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let running = false;
    const check = async () => {
      if (running) return;
      if (!getServerUrl() && !isTauri() && !profile) { setChecked(true); return; }
      running = true;
      try {
        const result = await api.get<{ valid: boolean; reason?: string }>('/api/license/status', { noAuth: true, signal: AbortSignal.timeout(8000) });
        if (!cancelled) { setBlocked(result.valid ? null : result.reason || 'Restaurant license is unavailable.'); setChecked(true); if (result.valid && profile) connectSocket(); }
      } catch { if (!cancelled) { setBlocked('Unable to verify the restaurant license. Check the connection to the main computer.'); setChecked(true); } }
      finally { running = false; }
    };
    const onBlocked = () => { setBlocked('Restaurant license requires renewal on the main computer.'); void check(); };
    void check();
    const timer = setInterval(() => void check(), 5000);
    window.addEventListener('license:blocked', onBlocked);
    window.addEventListener('focus', check);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('license:blocked', onBlocked); window.removeEventListener('focus', check); };
  }, [profile?.id]);
  if (!checked) return <div className="min-h-screen grid place-items-center">Checking restaurant license…</div>;
  if (blocked) return <div className="min-h-screen flex items-center justify-center p-6 bg-background"><div className="max-w-md space-y-4 text-center"><h1 className="text-xl font-bold">Restaurant access unavailable</h1><p role="alert">{blocked}</p><p>All connected devices use the main computer’s restaurant license. Access resumes automatically after renewal and reconnection.</p></div></div>;
  return <>{children}</>;
}
