import { useState, useEffect, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChefHat, Eye, EyeOff, Lock, Mail, KeyRound,
  AlertCircle,
  ArrowRight, Delete, Clock, CheckCircle2, Cable,
} from 'lucide-react';
import { loginWithEmail, loginWithPin } from '../services/auth.service';
import { useAuthStore } from '../store/authStore';
import { connectSocket } from '../lib/socket';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import toast from 'react-hot-toast';
import api from '../lib/api';
import { getServerUrl, validateServerUrl } from '../lib/server';
import { MobileDevicePairing } from '../components/DevicePairing';
import { Capacitor } from '@capacitor/core';
import { checkRestaurantConnection, restaurantJson } from '../lib/restaurantConnection';

function ServerConnection() {
  const [url, setUrl] = useState(getServerUrl);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return <details className="text-sm"><summary className="cursor-pointer py-2">Connect to restaurant computer</summary>
    <form className="flex flex-col items-start gap-4 pt-3" onSubmit={async e => {
      e.preventDefault(); setBusy(true); setMessage('');
      try {
        const server = validateServerUrl(url);
        await checkRestaurantConnection(server);
        localStorage.setItem('pos_server_url', server);
        localStorage.removeItem('pos_refresh_token');
        window.location.reload();
      } catch (err) { setMessage(err instanceof Error ? err.message : 'Connection failed'); }
      finally { setBusy(false); }
    }}>
      <label className="flex w-full flex-col gap-2">Restaurant server address<Input type="url" required placeholder="http://192.168.1.10:4000" value={url} onChange={e => setUrl(e.target.value)} /></label>
      <Button className="min-h-11" disabled={busy} type="submit">{busy ? 'Connecting…' : 'Connect'}</Button>
      {message && <p role="alert">{message}</p>}
    </form>
  </details>;
}

const NUMPAD_KEYS = [
  { val: '1', letters: '' },
  { val: '2', letters: 'ABC' },
  { val: '3', letters: 'DEF' },
  { val: '4', letters: 'GHI' },
  { val: '5', letters: 'JKL' },
  { val: '6', letters: 'MNO' },
  { val: '7', letters: 'PQRS' },
  { val: '8', letters: 'TUV' },
  { val: '9', letters: 'WXYZ' },
];

export default function LoginPage() {
  const navigate = useNavigate();
  const [setupRequired, setSetupRequired] = useState<boolean | null>(() => Capacitor.isNativePlatform() && getServerUrl() ? false : null);
  const [nativePinLogin, setNativePinLogin] = useState(false);
  const [setupName, setSetupName] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupError, setSetupError] = useState('');
  const checkSetup = () => restaurantJson<{ required: boolean }>(getServerUrl(), '/api/auth/setup')
    .then(s => { setSetupRequired(s.required); setSetupError(''); })
    .catch(e => setSetupError(e instanceof Error ? e.message : 'Unable to connect. Retry to check first-time setup.'));
  useEffect(() => { void checkSetup(); }, []);
  const [activeTab, setActiveTab] = useState<'pin' | 'email'>('pin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pin, setPin] = useState(['', '', '', '']);
  const [currentTime, setCurrentTime] = useState('');

  const { setProfile, setAuthenticated } = useAuthStore();

  // Live POS Terminal Clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleLoginSuccess = (result: { user: { id: string; name: string; email: string; role: string } }) => {
    setProfile({
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
      role: result.user.role as 'ADMIN' | 'MANAGER' | 'CASHIER' | 'WAITER' | 'KITCHEN',
      isActive: true,
      createdAt: '',
      updatedAt: '',
    });
    setAuthenticated(true);
    connectSocket();
    toast.success(`Signed in as ${result.user.name}`);
    const role = result.user.role;
    if (role === 'KITCHEN') {
      navigate('/kds');
    } else {
      navigate(role === 'WAITER' || role === 'CASHIER' ? '/orders' : '/dashboard');
    }
  };

  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await loginWithEmail(email, password);
      handleLoginSuccess(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      setError(
        msg.includes('Invalid') || msg.includes('invalid')
          ? 'Invalid email or password'
          : msg
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePinInput = (val: string, idx: number) => {
    if (!/^\d?$/.test(val)) return;
    const next = [...pin];
    next[idx] = val;
    setPin(next);
    if (val && idx < 3) {
      const nextInput = document.getElementById(`pin-${idx + 1}`);
      (nextInput as HTMLInputElement)?.focus();
    }
    // Auto-submit when all 4 digits entered
    if (val && idx === 3 && next.every(d => d !== '')) {
      submitPin(next.join(''));
    }
  };

  const handlePinKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'Backspace' && !pin[idx] && idx > 0) {
      const prev = document.getElementById(`pin-${idx - 1}`);
      (prev as HTMLInputElement)?.focus();
    }
  };

  const handleNumpadPress = (num: string) => {
    const next = [...pin];
    const emptyIdx = next.findIndex(d => d === '');
    if (emptyIdx !== -1) {
      next[emptyIdx] = num;
      setPin(next);
      if (emptyIdx === 3 && next.every(d => d !== '')) {
        submitPin(next.join(''));
      }
    } else {
      // If already full, start fresh with the clicked digit
      setPin([num, '', '', '']);
    }
  };

  const handleNumpadBackspace = () => {
    const next = [...pin];
    for (let i = 3; i >= 0; i--) {
      if (next[i] !== '') {
        next[i] = '';
        setPin(next);
        break;
      }
    }
  };

  const submitPin = async (fullPin: string) => {
    setError('');
    setLoading(true);
    try {
      const result = await loginWithPin(fullPin);
      handleLoginSuccess(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid PIN';
      setError(msg);
      setPin(['', '', '', '']);
      (document.getElementById('pin-0') as HTMLInputElement)?.focus();
    } finally {
      setLoading(false);
    }
  };

  if (Capacitor.isNativePlatform() && !nativePinLogin && (setupRequired === null || setupRequired)) return (
    <div className="pos-login min-h-screen flex items-center justify-center bg-[#0b0c10] text-white p-4 sm:p-6">
      <Card className="w-full max-w-md p-6 space-y-4">
        <h1 className="text-2xl font-bold">Welcome to RestoPOS</h1>
        <p>Scan the pairing QR shown on your restaurant’s admin computer to request access. Your administrator will assign your role and PIN.</p>
        <MobileDevicePairing onLogin={handleLoginSuccess} />
        <p className="text-sm text-muted-foreground">Connect your phone to the restaurant Wi-Fi before sending the request.</p>
        <ServerConnection />
        <Button type="button" className="w-full min-h-11 h-auto whitespace-normal bg-orange-500 text-white hover:bg-orange-600" onClick={() => { setNativePinLogin(true); setActiveTab('pin'); setSetupError(''); }}>Already paired? Continue to PIN login</Button>
        {setupError && <p role="status">{setupError}</p>}
      </Card>
    </div>
  );

  if ((setupRequired === null || setupRequired) && !(Capacitor.isNativePlatform() && nativePinLogin)) return (
    <div className="pos-login min-h-screen flex items-center justify-center bg-[#0b0c10] text-white p-4 sm:p-6">
      <Card className="w-full max-w-md p-6 space-y-4">
        <h1 className="text-xl font-bold">{setupRequired ? 'Create your administrator account' : 'Checking restaurant setup'}</h1>
        <ServerConnection />
        <MobileDevicePairing onLogin={handleLoginSuccess} />
        {setupError && <p role="alert">{setupError}</p>}
        {setupRequired === null ? <Button onClick={() => void checkSetup()}>Retry</Button> : <form className="space-y-4" onSubmit={async e => {
          e.preventDefault(); setError('');
          if (password !== confirmPassword) { setError('Passwords do not match'); return; }
          setLoading(true);
          try {
            await api.post('/api/auth/setup', { name: setupName, email, password, pin: setupPin }, { noAuth: true });
            setSetupRequired(false);
            handleLoginSuccess(await loginWithEmail(email, password));
          } catch (err) { setError(err instanceof Error ? err.message : 'Setup failed'); }
          finally { setLoading(false); }
        }}>
          <p>Choose your admin credentials. After signing in, use Staff to create accounts for your team.</p>
          <label className="block">Your name<Input required minLength={2} value={setupName} onChange={e => setSetupName(e.target.value)} autoComplete="name" /></label>
          <label className="block">Email<Input required type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" /></label>
          <label className="block">Password (at least 6 characters)<Input required type={showPass ? 'text' : 'password'} minLength={6} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" /></label>
          <label className="block">Confirm password<Input required type={showPass ? 'text' : 'password'} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" /></label>
          <Button type="button" variant="outline" aria-pressed={showPass} onClick={() => setShowPass(v => !v)}>
            {showPass ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
            {showPass ? 'Hide passwords' : 'Show passwords'}
          </Button>
          <label className="block">4-digit PIN<Input required type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={setupPin} onChange={e => setSetupPin(e.target.value)} /></label>
          {error && <p role="alert">{error}</p>}
          <Button disabled={loading} type="submit">{loading ? 'Creating account…' : 'Create administrator'}</Button>
        </form>}
      </Card>
    </div>
  );

  return (
    <div className="pos-login min-h-[100dvh] w-full flex flex-col items-center justify-start sm:justify-center py-3 sm:py-8 px-3 sm:px-6 bg-[#0b0c10] selection:bg-primary/20 relative overflow-x-hidden overflow-y-auto">
      {/* Background Ambient Glows */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/3 w-[550px] h-[550px] bg-orange-500/10 rounded-full blur-[140px]" />
        <div className="absolute bottom-10 right-1/4 w-[450px] h-[450px] bg-amber-600/10 rounded-full blur-[140px]" />
      </div>

      <div className="w-full max-w-[440px] relative z-10 flex flex-col gap-3.5">
        {/* Top Kiosk Header Bar */}
        <div className="flex items-center justify-between px-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-400 " />
            <span className="font-semibold text-zinc-300">POS Terminal #01</span>
            <span className="text-muted-foreground/60 hidden sm:inline">• Counter Main Station</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="tabular-nums text-[13px] text-emerald-400 font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" /> Station Online
            </span>
            <span className="text-muted-foreground/40 hidden sm:inline">|</span>
            <span className="text-[13px] hidden sm:inline tabular-nums">RestoPOS v2.4</span>
          </div>
        </div>

        {/* Main Kiosk Card */}
        <Card className="border border-white/10 bg-[#13151f]/95 backdrop-blur-2xl shadow-2xl shadow-black/90 rounded-3xl overflow-hidden flex flex-col w-full">
          {/* Left Column: Staff Profiles & Station Status (5 cols) */}
          <div className="p-6 sm:px-8 sm:pt-8 pb-0">
            <div className="flex flex-col gap-4">
              {/* Brand Header */}
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-amber-500 via-orange-500 to-amber-400 text-white shadow-lg shadow-orange-500/25 ring-2 ring-orange-500/20 shrink-0">
                  <ChefHat className="h-6 w-6 stroke-[2.5]" />
                </div>
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-white leading-none">
                    RestoPOS
                  </h1>
                  <p className="text-[13px] text-zinc-400 mt-1">
                    Restaurant POS &amp; KDS
                  </p>
                </div>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="ml-auto shrink-0 rounded-xl text-zinc-400 hover:bg-white/5 hover:text-white"
                      aria-label="Connect to restaurant"
                      title="Connect to restaurant"
                    >
                      <Cable className="h-4 w-4" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-h-[85dvh] overflow-y-auto border-white/10 bg-[#13151f] text-white sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Connect to restaurant</DialogTitle>
                      <DialogDescription>Join using the administrator's QR code or enter the restaurant computer address.</DialogDescription>
                    </DialogHeader>
                    <MobileDevicePairing onLogin={handleLoginSuccess} />
                    <ServerConnection />
                  </DialogContent>
                </Dialog>
              </div>

              {/* Station Clock & Status Pill */}
              <div className="flex items-center justify-between py-2 px-3 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
                <span className="flex items-center gap-2 text-zinc-300 font-medium">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Terminal Active
                </span>
                <span className="tabular-nums text-zinc-400 text-[13px] flex items-center gap-1.5">
                  <Clock className="h-3 w-3 text-zinc-400" />
                  {currentTime || '12:00 PM'}
                </span>
              </div>

            </div>
          </div>

          {/* Right Column: Keypad & Auth Tabs (7 cols) */}
          <div className="p-4 sm:p-8 flex flex-col gap-3 sm:gap-4">
            <Tabs
              value={activeTab}
              onValueChange={(v) => {
                setActiveTab(v as 'pin' | 'email');
                setError('');
              }}
              className="w-full flex-1 flex flex-col justify-between gap-4"
            >
              <div className="w-full max-w-[340px] mx-auto flex flex-col gap-4">
                {/* Segmented Mode Switcher */}
                <TabsList className="grid w-full grid-cols-2 h-11 bg-black/40 p-1 rounded-xl border border-white/10">
                  <TabsTrigger
                    value="pin"
                    className="gap-2 text-xs font-bold rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs transition-colors cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Staff PIN Keypad
                  </TabsTrigger>
                  <TabsTrigger
                    value="email"
                    className="gap-2 text-xs font-bold rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs transition-colors cursor-pointer"
                  >
                    <Mail className="h-3.5 w-3.5" /> Email &amp; Password
                  </TabsTrigger>
                </TabsList>

                {/* Error Banner */}
                {error && (
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-destructive/15 text-destructive text-xs font-medium border border-destructive/20 animate-in fade-in">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </div>

              {/* ─── PIN Pad View (Default for POS) ─── */}
              <TabsContent value="pin" className="m-0 focus-visible:outline-none flex-1 flex flex-col justify-center">
                <div className="w-full max-w-[340px] mx-auto flex flex-col items-center gap-2.5 sm:gap-3.5">
                  <p className="text-center text-xs text-zinc-400 font-medium">
                    Enter 4-digit staff terminal PIN
                  </p>

                  {/* 4 Distinct PIN Input / Display Boxes */}
                  <div className="flex justify-center items-center gap-2.5 sm:gap-3 w-full">
                    {pin.map((digit, i) => (
                      <input
                        key={i}
                        id={`pin-${i}`}
                        type="password"
                        maxLength={1}
                        inputMode="numeric"
                        value={digit}
                        onChange={(e) => handlePinInput(e.target.value, i)}
                        onKeyDown={(e) => handlePinKeyDown(e, i)}
                        className={`h-11 w-11 sm:h-13 sm:w-13 rounded-2xl border-2 text-center text-2xl font-semibold transition-colors outline-none ${
                          digit
                            ? 'border-primary bg-primary/20 text-primary shadow-lg shadow-primary/25 scale-105'
                            : 'border-white/15 bg-black/40 text-white hover:border-white/30 focus:border-primary/80 focus:ring-2 focus:ring-primary/25'
                        }`}
                      />
                    ))}
                  </div>

                  {/* Tactile On-Screen Touch Numpad with Solid Raised Keycaps */}
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 w-full pt-0.5 sm:pt-1">
                    {NUMPAD_KEYS.map((k) => (
                      <button
                        key={k.val}
                        type="button"
                        onClick={() => handleNumpadPress(k.val)}
                        className="h-10 sm:h-12 w-full rounded-xl sm:rounded-2xl border border-white/10 bg-white/[0.04] text-white hover:border-primary/80 hover:bg-primary/10 active:scale-95 transition-colors duration-150 flex flex-col items-center justify-center cursor-pointer select-none group shadow-xs"
                      >
                        <span className="text-xl font-semibold leading-none tracking-tight group-hover:text-primary transition-colors">
                          {k.val}
                        </span>
                        {k.letters && (
                          <span className="text-xs font-semibold text-zinc-400 mt-0.5">
                            {k.letters}
                          </span>
                        )}
                      </button>
                    ))}

                    {/* Clear Button */}
                    <button
                      type="button"
                      onClick={() => setPin(['', '', '', ''])}
                      className="h-10 sm:h-12 w-full rounded-xl sm:rounded-2xl border border-destructive/40 bg-destructive/15 text-destructive hover:bg-destructive/25 text-xs font-semibold transition-colors duration-150 active:scale-95 flex items-center justify-center cursor-pointer select-none shadow-xs"
                    >
                      Clear
                    </button>

                    {/* 0 Button */}
                    <button
                      type="button"
                      onClick={() => handleNumpadPress('0')}
                      className="h-10 sm:h-12 w-full rounded-xl sm:rounded-2xl border border-white/10 bg-white/[0.04] text-white hover:border-primary/80 hover:bg-primary/10 active:scale-95 transition-colors duration-150 flex flex-col items-center justify-center cursor-pointer select-none group shadow-xs"
                    >
                      <span className="text-xl font-semibold leading-none tracking-tight group-hover:text-primary transition-colors">
                        0
                      </span>
                      <span className="text-xs font-semibold text-zinc-400 mt-0.5">
                        +
                      </span>
                    </button>

                    {/* Backspace Button */}
                    <button
                      type="button"
                      onClick={handleNumpadBackspace}
                      className="h-10 sm:h-12 w-full rounded-xl sm:rounded-2xl border border-white/10 bg-white/[0.04] text-zinc-400 hover:text-white hover:border-white/20 hover:bg-white/[0.08] active:scale-95 transition-colors duration-150 flex items-center justify-center cursor-pointer select-none shadow-xs"
                    >
                      <Delete className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Authorize Terminal Button */}
                  <div className="w-full pt-1">
                    <Button
                      type="button"
                      onClick={() => submitPin(pin.join(''))}
                      className="w-full h-12 rounded-xl font-bold text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-orange-500/25 gap-2 cursor-pointer transition-colors"
                      disabled={loading || pin.some((d) => d === '')}
                    >
                      {loading ? (
                        <span className="flex items-center gap-2">
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                          Verifying PIN...
                        </span>
                      ) : (
                        <>
                          Authorize Terminal
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </TabsContent>

              {/* ─── Email & Password View ─── */}
              <TabsContent value="email" className="m-0 focus-visible:outline-none flex-1 flex flex-col justify-center">
                <div className="w-full max-w-[340px] mx-auto flex flex-col justify-center gap-3.5 py-2">
                  <div className="text-center pb-1">
                    <h3 className="text-sm font-bold text-white">Staff Credential Sign In</h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Enter your email and password</p>
                  </div>

                  <form onSubmit={handleEmailLogin} className="flex flex-col gap-3.5">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-zinc-300">
                        Email Address
                      </label>
                      <div className="relative flex items-center">
                        <div className="absolute left-3.5 text-zinc-400 pointer-events-none z-10 flex items-center">
                          <Mail className="h-4 w-4" />
                        </div>
                        <Input
                          type="email"
                          placeholder="admin@restaurant.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          style={{ paddingLeft: '2.75rem', paddingRight: '1rem' }}
                          className="h-11 bg-black/40 border-white/15 focus-visible:ring-primary/40 text-sm rounded-xl text-white"
                          required
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-zinc-300">
                        Password
                      </label>
                      <div className="relative flex items-center">
                        <div className="absolute left-3.5 text-zinc-400 pointer-events-none z-10 flex items-center">
                          <Lock className="h-4 w-4" />
                        </div>
                        <Input
                          type={showPass ? 'text' : 'password'}
                          placeholder="••••••••"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          style={{ paddingLeft: '2.75rem', paddingRight: '2.75rem' }}
                          className="h-11 bg-black/40 border-white/15 focus-visible:ring-primary/40 text-sm rounded-xl text-white"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPass(!showPass)}
                          className="absolute right-3.5 text-zinc-400 hover:text-white transition-colors p-1"
                          tabIndex={-1}
                        >
                          {showPass ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="pt-2">
                      <Button
                        type="submit"
                        className="w-full h-12 rounded-xl font-bold text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-orange-500/25 gap-2 cursor-pointer transition-colors"
                        disabled={loading}
                      >
                        {loading ? (
                          <span className="flex items-center gap-2">
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                            Authenticating...
                          </span>
                        ) : (
                          <>
                            Sign In to Terminal
                            <ArrowRight className="h-4 w-4" />
                          </>
                        )}
                      </Button>
                    </div>

                    <p className="text-center text-[13px] text-zinc-400 pt-1">
                      Use the credentials provided by your administrator.
                    </p>
                  </form>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        </Card>

        {/* Footer Note */}
        <p className="text-center text-xs text-zinc-500 pt-1 pb-1">
          RestoPOS Enterprise POS System • Touch &amp; Barcode Terminal Ready
        </p>
      </div>
    </div>
  );
}
