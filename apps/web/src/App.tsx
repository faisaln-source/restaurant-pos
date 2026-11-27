import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { tryRestoreSession } from './services/auth.service';
import { connectSocket, disconnectSocket } from './lib/socket';
import { isTauri, getLicenseInfo, LicenseVerifyResult } from './lib/tauri';
import { LicenseActivationScreen } from './components/LicenseActivationScreen';
import StartupScreen from './components/StartupScreen';
import RestaurantLicenseGate from './components/RestaurantLicenseGate';
import { Capacitor } from '@capacitor/core';
import { canAccessPage, roleHome } from './lib/permissions';

// Pages
import LoginPage from './pages/LoginPage';
import AppShell from './components/layout/AppShell';
import DashboardPage from './pages/DashboardPage';
import OrdersPage from './pages/OrdersPage';
import MenuPage from './pages/MenuPage';
import CurrentMenuPage from './pages/CurrentMenuPage';
import InventoryPage from './pages/InventoryPage';
import CustomersPage from './pages/CustomersPage';
import BillsPage from './pages/BillsPage';
import TablesPage from './pages/TablesPage';
import StaffPage from './pages/StaffPage';
import ReportsPage from './pages/ReportsPage';
import KDSPage from './pages/KDSPage';
import SettingsPage from './pages/SettingsPage';
import KioskPage from './pages/KioskPage';
import SupportPage from './pages/SupportPage';
import PrintersPage from './pages/PrintersPage';

// Guards
import ProtectedRoute from './components/auth/ProtectedRoute';
import RoleGuard from './components/auth/RoleGuard';

function App() {
  const { setProfile, setLoading, setAuthenticated, reset, isAuthenticated } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const profile = useAuthStore(s => s.profile);

  // ── Startup gate (Tauri only) ───────────────────────────────────────────
  // Shows the "Setting up database…" screen while postgres + API initialise.
  // In browser/web mode this is skipped immediately.
  const [setupReady, setSetupReady] = useState(!isTauri());

  // ── License gate (Tauri desktop only) ──────────────────────────────────
  // 'unknown' = still checking, 'valid' = licensed, 'invalid' = show activation
  const [licenseState, setLicenseState] = useState<'unknown' | 'valid' | 'invalid'>(
    isTauri() ? 'unknown' : 'valid', // skip check entirely in browser/web mode
  );
  const [licenseReason, setLicenseReason]       = useState<string | undefined>();
  const [clockTampered, setClockTampered]        = useState(false);

  useEffect(() => {
    // Only run license check after setup (postgres + API) is ready
    if (!isTauri() || !setupReady) return;
    const check = () => getLicenseInfo().then(result => {
      if (result?.valid) {
        setLicenseState('valid');
      } else {
        setClockTampered(result?.clockTampered ?? false);
        setLicenseReason(result?.reason ?? undefined);
        setLicenseState('invalid');
      }
    }).catch(() => {
      setLicenseReason('Could not read license. Please re-activate.');
      setLicenseState('invalid');
    });
    void check();
    const timer = setInterval(() => void check(), 5000);
    return () => clearInterval(timer);
  }, [setupReady]);

  // Listen for session expiry events fired by the API client
  useEffect(() => {
    const handleAuthLogout = () => {
      reset();
      disconnectSocket();
      navigate('/login', { replace: true });
    };
    window.addEventListener('auth:logout', handleAuthLogout);
    return () => window.removeEventListener('auth:logout', handleAuthLogout);
  }, [reset, navigate]);

  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        const result = await tryRestoreSession();
        if (result && mounted) {
          setProfile({
            id: result.user.id,
            name: result.user.name,
            email: result.user.email,
            role: result.user.role,
            isActive: true,
            createdAt: '',
            updatedAt: '',
          });
          setAuthenticated(true);
          connectSocket();
        }
      } catch {
        // No valid session
      } finally {
        if (mounted) setLoading(false);
      }
    }

    init();

    return () => {
      mounted = false;
      disconnectSocket();
    };
  }, [setProfile, setLoading, setAuthenticated]);

  // ── 1. Startup gate: show progress screen while postgres + API initialise ──
  if (!setupReady) {
    return <StartupScreen onReady={() => setSetupReady(true)} />;
  }

  // ── 2. Show spinner while checking license (avoids flash) ─────────────────
  if (licenseState === 'unknown') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Show license screen if running in Tauri and no valid license (or clock tampered)
  if (licenseState === 'invalid') {
    return (
      <LicenseActivationScreen
        clockTampered={clockTampered}
        initialReason={licenseReason}
        onActivated={(_result: LicenseVerifyResult) => {
          setClockTampered(false);
          setLicenseReason(undefined);
          setLicenseState('valid');
        }}
      />
    );
  }

  // Pairing must remain reachable before a server/license can be contacted.
  // The API still enforces licensing for all pairing and login requests.
  if (Capacitor.isNativePlatform() && !isAuthenticated) return <LoginPage />;
  if (isAuthenticated && profile && location.pathname !== '/today-menu' && !canAccessPage(profile.role, location.pathname)) return <Navigate to={roleHome(profile.role)} replace />;

  return (
    <>
      <RestaurantLicenseGate>
      <Routes>
      <Route path="/today-menu" element={<CurrentMenuPage />} />
      <Route path="/login" element={<LoginPage />} />
      {/* Public Customer Self-Ordering Kiosk (KFC / McDonald's style) */}
      <Route path="/kiosk" element={isAuthenticated ? <Navigate to="/orders" replace /> : <KioskPage />} />
      <Route path="/customer" element={isAuthenticated ? <Navigate to="/orders" replace /> : <KioskPage />} />
      <Route path="/order" element={isAuthenticated ? <Navigate to="/orders" replace /> : <KioskPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="support" element={<SupportPage />} />
        <Route path="printers" element={<RoleGuard allowed={['ADMIN', 'MANAGER', 'CASHIER', 'KITCHEN']}><PrintersPage /></RoleGuard>} />
        <Route path="about" element={<SupportPage about />} />
        <Route path="dashboard" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER']}>
            <DashboardPage />
          </RoleGuard>
        } />
        <Route path="orders" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER', 'CASHIER', 'WAITER']}>
            <OrdersPage />
          </RoleGuard>
        } />
        <Route path="orders/new" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER', 'CASHIER', 'WAITER']}>
            <OrdersPage />
          </RoleGuard>
        } />
        <Route path="menu" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER']}>
            <MenuPage />
          </RoleGuard>
        } />
        <Route path="tables" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER', 'CASHIER', 'WAITER']}>
            <TablesPage />
          </RoleGuard>
        } />
        <Route path="kds" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER', 'KITCHEN']}>
            <KDSPage />
          </RoleGuard>
        } />
        <Route path="staff" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER']}>
            <StaffPage />
          </RoleGuard>
        } />
        <Route path="bills" element={<RoleGuard allowed={['ADMIN', 'MANAGER', 'CASHIER', 'WAITER']}><BillsPage /></RoleGuard>} />
        <Route path="customers" element={<RoleGuard allowed={['ADMIN', 'MANAGER']}><CustomersPage /></RoleGuard>} />
        <Route path="inventory" element={<RoleGuard allowed={['ADMIN', 'MANAGER']}><InventoryPage /></RoleGuard>} />
        <Route path="reports" element={
          <RoleGuard allowed={['ADMIN', 'MANAGER']}>
            <ReportsPage />
          </RoleGuard>
        } />
        <Route path="kiosk" element={<KioskPage />} />
        <Route path="settings" element={<RoleGuard allowed={['ADMIN']}><SettingsPage /></RoleGuard>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
      </RestaurantLicenseGate>
    </>
  );
}

export default App;
