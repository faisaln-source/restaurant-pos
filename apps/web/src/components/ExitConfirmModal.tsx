import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { androidLifecycle } from '@/lib/capacitor';
import { useAuthStore } from '@/store/authStore';
import { roleHome } from '@/lib/permissions';
import { Power, ShieldCheck } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { exitApp, isTauri, listenTauri } from '@/lib/tauri';

export function ExitConfirmModal() {
  const [open, setOpen] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [error, setError] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const profile = useAuthStore(s => s.profile);
  const authenticated = useAuthStore(s => s.isAuthenticated);
  const current = useRef({ open, location, navigate, profile, authenticated });
  current.current = { open, location, navigate, profile, authenticated };
  const exiting = useRef(false);
  const allowUnload = useRef(false);

  useEffect(() => {
    // 1. Listen for custom DOM event dispatched from in-app exit buttons
    let disposed = false;
    const handleCustomExit = () => { if (!exiting.current) { setError(''); setOpen(true); } };
    window.addEventListener('app:request-exit', handleCustomExit);

    // 2. Listen for Tauri window close request (user clicked window 'X' or Alt+F4)
    let unlistenTauri: (() => void) | undefined;
    if (isTauri()) {
      listenTauri<void>('request-app-exit', () => {
        setOpen(true);
      }).then(cleanup => {
        if (disposed) cleanup();
        else unlistenTauri = cleanup;
      }).catch(err => {
        console.warn('Failed to register request-app-exit listener:', err);
      });
    }

    let removeBack: (() => void) | undefined;
    if (androidLifecycle.isAvailable()) {
      void androidLifecycle.onBack(() => {
        if (exiting.current) return;
        const state = current.current;
        if (state.open) { setOpen(false); return; }
        // Let an open sheet, dialog or menu consume Back before navigating/exiting.
        if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]')) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
          return;
        }
        const home = state.profile ? roleHome(state.profile.role) : '/login';
        if (!state.authenticated || state.location.pathname === '/login' || state.location.pathname === '/' || state.location.pathname === home) handleCustomExit();
        else if ((window.history.state?.idx ?? 0) > 0) state.navigate(-1);
        else state.navigate(home, { replace: true });
      }).then(listener => {
        if (disposed) void listener.remove();
        else removeBack = () => { void listener.remove(); };
      }).catch(err => console.warn('Could not register Android Back handler:', err));
    }

    // 3. Web browser safety: prompt on accidental tab close / reload
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowUnload.current) return;
      e.preventDefault();
      e.returnValue = 'Are you sure you want to exit the POS?';
      return e.returnValue;
    };
    const browserOnly = !Capacitor.isNativePlatform() && !isTauri();
    if (browserOnly) window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      disposed = true;
      window.removeEventListener('app:request-exit', handleCustomExit);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (unlistenTauri) unlistenTauri();
      removeBack?.();
    };
  }, []);

  const handleConfirmExit = async () => {
    if (exiting.current) return;
    exiting.current = true;
    allowUnload.current = true;
    setError('');
    setIsExiting(true);
    try {
      await exitApp();
    } catch (err) {
      console.error('Error during exit:', err);
      exiting.current = false;
      allowUnload.current = false;
      setIsExiting(false);
      setError('Could not close the application. Please try Exit Application again.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={val => { if (!isExiting) setOpen(val); }}>
      <DialogContent className="sm:max-w-md border-border/80 bg-card p-6 shadow-2xl">
        <DialogHeader className="text-center sm:text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/20 text-rose-500 shadow-inner">
            <Power className="h-7 w-7" />
          </div>
          <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
            Exit Restaurant POS?
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
            Close the application? Saved orders and payments remain on the restaurant computer. Items not yet sent to the kitchen may be lost.
          </DialogDescription>
        </DialogHeader>

        <div className="my-2 rounded-xl bg-muted/40 border border-border/60 p-3 text-xs text-muted-foreground flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
          <span>Previously saved orders and table sessions are preserved.</span>
        </div>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto h-10 font-medium"
            disabled={isExiting}
            onClick={() => setOpen(false)}
          >
            Cancel / Stay in POS
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="w-full sm:w-auto h-10 font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-950/20 flex items-center justify-center gap-2"
            disabled={isExiting}
            onClick={handleConfirmExit}
          >
            {isExiting ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Closing POS…</span>
              </>
            ) : (
              <>
                <Power className="w-4 h-4" />
                <span>Exit Application</span>
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export default ExitConfirmModal;

