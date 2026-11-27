import type { UserProfile } from './types';
type Role = UserProfile['role'];
export const ROLE_PAGES: Record<Role, readonly string[]> = {
  ADMIN: ['dashboard', 'orders', 'bills', 'tables', 'menu', 'inventory', 'customers', 'kds', 'staff', 'reports', 'settings', 'kiosk', 'customer', 'order'],
  MANAGER: ['dashboard', 'orders', 'bills', 'tables', 'menu', 'inventory', 'customers', 'kds', 'staff', 'reports', 'kiosk', 'customer', 'order'],
  CASHIER: ['orders', 'bills', 'tables', 'kiosk', 'customer', 'order'],
  WAITER: ['orders', 'bills', 'tables'],
  KITCHEN: ['kds'],
};
export function roleHome(role: Role) { return role === 'KITCHEN' ? '/kds' : role === 'ADMIN' || role === 'MANAGER' ? '/dashboard' : '/orders'; }
export function canAccessPage(role: Role, path: string) { const page = path.split('/').filter(Boolean)[0]; return (page === 'printers' && role !== 'WAITER') || ['support', 'about'].includes(page) || (ROLE_PAGES[role]?.includes(page) ?? false); }
