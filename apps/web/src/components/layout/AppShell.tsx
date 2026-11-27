import { useCallback, useRef } from 'react';
import { Outlet } from 'react-router-dom';
import toast from 'react-hot-toast';
import Sidebar from './Sidebar';
import Header from './Header';
import './AppShell.css';
import { useSocketEvent } from '../../lib/socket';
import { printKitchenTicket } from '../../lib/kitchenTicket';
import type { Order } from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import LeftoverAlert from '../LeftoverAlert';
import { Capacitor } from '@capacitor/core';

/** Normalise the raw Prisma socket payload to the client Order shape */
function normaliseOrder(raw: any): Order {
  return {
    ...raw,
    tableName:      raw.table?.name    ?? raw.tableName    ?? undefined,
    userName:       raw.user?.name     ?? raw.userName     ?? '',
    totalAmount:    Number(raw.totalAmount    ?? 0),
    subtotal:       Number(raw.subtotal       ?? raw.totalAmount ?? 0),
    taxAmount:      Number(raw.taxAmount      ?? 0),
    taxRate:        Number(raw.taxRate ?? (Number(raw.subtotal) > 0 ? Math.round(Number(raw.taxAmount) / Number(raw.subtotal) * 10000) / 100 : 5)),
    discountAmount: Number(raw.discountAmount ?? 0),
    items: (raw.items ?? []).map((i: any) => ({
      ...i,
      menuItemName: i.menuItem?.name ?? i.menuItemName ?? 'Item',
      unitPrice:    Number(i.unitPrice  ?? 0),
      totalPrice:   Number(i.totalPrice ?? 0),
    })),
  };
}

/** Global auto-print hook — fires from any page when an order is placed */
function useKitchenAutoPrint() {
  const printedOrders = useRef(new Set<string>());
  const onNewOrder = useCallback((raw: any) => {
    const order = normaliseOrder(raw);
    if (printedOrders.current.has(order.id)) return;
    printedOrders.current.add(order.id);
    toast(`Order #${order.orderNumber} sent to kitchen`, { duration: 2500 });
  }, []);

  useSocketEvent<any>('order:new', onNewOrder);
  useSocketEvent<any>('printer:error', event => toast.error(event.message));
}

export default function AppShell() {
  useKitchenAutoPrint();

  return (
    <div className="app-layout flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <Sidebar />
      <div className="main-content flex flex-1 flex-col overflow-hidden min-w-0 h-full">
        <Header />
        <LeftoverAlert />
        <main className="page-content flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 lg:p-6 bg-background">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

