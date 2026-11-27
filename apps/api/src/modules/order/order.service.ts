import prisma from '../../lib/prisma';
import { notFoundError, badRequest } from '../../lib/errors';
import type { CreateOrderInput, OrderItemInput } from './order.schema';
import type { OrderStatus, OrderItemStatus, Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { calculateEffectiveItemPrice } from '../menu/pricing.utils';
import { computeSectionCharges } from '../section-charge/section-charge.service';
import { takePortions } from '../menu/stock.service';
import { getRestaurantSettings } from '../../lib/restaurant-settings';



// Tax rate — in production this would come from settings
const TAX_RATE = 0.05; // 5%

// ── Order number counter ───────────────────────────────────────────────────

/**
 * Returns the next order number inside a Prisma transaction.
 * Running inside the same tx as the INSERT means no other concurrent
 * transaction can claim the same number before this one commits.
 * Any collision on the unique index produces a retryable P2002 error.
 */
async function getNextOrderNumber(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]
): Promise<number> {
  const lastOrder = await tx.order.findFirst({
    orderBy: { orderNumber: 'desc' },
    select: { orderNumber: true },
  });
  return (lastOrder?.orderNumber ?? 1000) + 1;
}

// ── Consolidate table orders into one single bill ─────────────────────────

export async function consolidateTableOrders(tableId?: string) {
  try {
    if (tableId) {
      const activeOrders = await prisma.order.findMany({
        where: {
          tableId,
          status: { notIn: ['COMPLETED', 'CANCELLED', 'VOIDED'] },
        },
        orderBy: { createdAt: 'asc' },
      });

      if (activeOrders.length > 1) {
        const primaryOrder = activeOrders[0];
        const secondaryOrders = activeOrders.slice(1);

        for (const sec of secondaryOrders) {
          await prisma.orderItem.updateMany({
            where: { orderId: sec.id },
            data: { orderId: primaryOrder.id },
          });
          await prisma.order.delete({ where: { id: sec.id } });
        }

        return await _recalculateOrderTotals(primaryOrder.id);
      }
      return activeOrders[0] ?? null;
    } else {
      const occupiedTables = await prisma.table.findMany({
        where: { status: 'OCCUPIED' },
        select: { id: true },
      });
      for (const t of occupiedTables) {
        await consolidateTableOrders(t.id);
      }
    }
  } catch (err) {
    console.error('Error consolidating table orders:', err);
  }
}

// ── List orders ────────────────────────────────────────────────────────────

export async function listOrders(filters?: {
  status?: OrderStatus;
  type?: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  tableId?: string;
  userId?: string;
  from?: Date;
  to?: Date;
  activeOnly?: boolean;
}) {
  // NOTE: consolidateTableOrders intentionally NOT called here.
  // Each order placed for a table belongs to a distinct customer group and
  // must be billed separately. Merging them would combine unrelated guests.

  const where: Record<string, unknown> = {};

  if (filters?.status) where.status = filters.status;
  if (filters?.type) where.type = filters.type;
  if (filters?.tableId) where.tableId = filters.tableId;
  if (filters?.userId) where.userId = filters.userId;
  if (filters?.activeOnly) {
    where.status = { notIn: ['COMPLETED', 'CANCELLED', 'VOIDED'] };
  }
  if (filters?.from || filters?.to) {
    where.createdAt = {
      ...(filters?.from && { gte: filters.from }),
      ...(filters?.to && { lte: filters.to }),
    };
  }

  return prisma.order.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: {
      table: { select: { id: true, name: true } },
      user: { select: { id: true, name: true } },
      items: {
        include: { menuItem: { select: { id: true, name: true, isVeg: true, kitchenStationId: true } } },
      },
      payment: true,
    },
  });
}

// ── Get today's orders ─────────────────────────────────────────────────────

export async function getTodayOrders() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return listOrders({ from: today });
}

// ── Get single order ───────────────────────────────────────────────────────

export async function getOrderById(id: string) {
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      table: { select: { id: true, name: true } },
      user: { select: { id: true, name: true } },
      items: {
        include: { menuItem: { select: { id: true, name: true, isVeg: true, price: true, kitchenStationId: true } } },
        orderBy: { createdAt: 'asc' },
      },
      payment: true,
    },
  });
  if (!order) throw notFoundError('Order not found');
  return order;
}

// ── Create order ───────────────────────────────────────────────────────────

/** Adds the customer to the customer list, or updates their name and area. */
export async function saveCustomer(tx: Prisma.TransactionClient, phone: string, name?: string | null, location?: string | null) {
  const cleanName = name?.trim();
  await tx.customer.upsert({
    where: { phone },
    create: { phone, name: cleanName || 'Customer', location: location?.trim() || null },
    update: { ...(cleanName ? { name: cleanName } : {}), ...(location?.trim() ? { location: location.trim() } : {}) },
  });
}

/** Records who the bill is for, so repeat visits are counted. */
export async function setOrderCustomer(id: string, input: { customerName?: string | null; customerPhone?: string | null; location?: string | null }) {
  return prisma.$transaction(async tx => {
    const order = await tx.order.findUnique({ where: { id } });
    if (!order) throw notFoundError('Order not found');
    if (input.customerPhone) await saveCustomer(tx, input.customerPhone, input.customerName, input.location);
    return tx.order.update({ where: { id }, data: {
      customerName: input.customerName?.trim() || order.customerName,
      customerPhone: input.customerPhone || order.customerPhone,
    } });
  });
}

export async function createOrder(input: CreateOrderInput, userId: string) {
  // Validate table for dine-in
  if (input.type === 'DINE_IN' && !input.tableId) {
    throw badRequest('Table is required for dine-in orders');
  }

  // Each call to createOrder always creates a NEW order.
  // Multiple customers can share a table — each gets their own separate order/bill.
  // The seat picker on the frontend ensures the waiter assigns the correct seats.

  // Lookup menu items and calculate prices
  const menuItemIds = [...new Set(input.items.map(i => i.menuItemId))];
  const menuItems = await prisma.menuItem.findMany({
    where: { id: { in: menuItemIds } },
  });

  if (menuItems.length !== menuItemIds.length) {
    throw badRequest('One or more menu items not found');
  }

  const unavailable = menuItems.filter(mi => !mi.isAvailable);
  if (unavailable.length > 0) {
    throw badRequest(`Unavailable items: ${unavailable.map(i => i.name).join(', ')}`);
  }

  const menuItemMap = new Map(menuItems.map(mi => [mi.id, mi]));

  // Build order items with calculated prices
  const orderItems = input.items.map(item => {
    const mi = menuItemMap.get(item.menuItemId)!;
    const unitPrice = calculateEffectiveItemPrice(mi);
    const totalPrice = unitPrice.mul(item.quantity);
    return {
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      unitPrice,
      totalPrice,
      note: item.note ?? null,
      seatNumber: (item as any).seatNumber ?? null,
      isParcel: item.isParcel ?? false,
    };
  });

  const subtotal = orderItems.reduce(
    (sum, item) => sum.add(item.totalPrice),
    new Decimal(0)
  );
  const settings = await getRestaurantSettings();
  const taxAmount = subtotal.mul(settings.taxRate / 100).toDecimalPlaces(2);

  // Auto-apply floor section charges if this is a dine-in table
  let floorSection: string | null = null;
  if (input.tableId && input.type === 'DINE_IN') {
    const tableRecord = await prisma.table.findUnique({
      where: { id: input.tableId },
      select: { floorSection: true },
    });
    floorSection = tableRecord?.floorSection ?? null;
  }
  const { total: sectionChargesTotal, detail: sectionChargesDetail } =
    await computeSectionCharges(floorSection, subtotal);

  const totalAmount = subtotal.add(taxAmount).add(sectionChargesTotal);

  // Wrap the order number fetch + INSERT in a transaction so the number
  // is reserved atomically. A unique-constraint collision (P2002) surfaces
  // as a retryable 409 rather than silently producing a duplicate number.
  const order = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(734203)`;
    let seatNumbers = [...new Set([...(input.seatNumbers ?? []), ...input.items.flatMap(i => i.seatNumber ? [i.seatNumber] : [])])];
    if (input.tableId) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`table:${input.tableId}`}))`;
      const table = await tx.table.findUnique({ where: { id: input.tableId } });
      if (!table) throw notFoundError('Table not found');
      if (!seatNumbers.length) seatNumbers = Array.from({ length: table.capacity }, (_, i) => i + 1);
      if (seatNumbers.some(s => s > table.capacity)) throw badRequest('Selected seat does not exist at this table');
      const active = await tx.order.findMany({ where: { tableId: input.tableId, status: { notIn: ['COMPLETED', 'CANCELLED', 'VOIDED'] } }, include: { items: true } });
      if (active.some(o => !o.seatNumbers.length && o.items.some(i => !i.isPaid && i.status !== 'CANCELLED'))) throw badRequest('An existing group has no saved seats. Open Tables → Edit group seats before seating another group.');
      const occupied = new Set(active.flatMap(o => [...o.seatNumbers, ...o.items.filter(i => !i.isPaid && i.status !== 'CANCELLED').flatMap(i => i.seatNumber ? [i.seatNumber] : [])]));
      if (seatNumbers.some(s => occupied.has(s))) throw badRequest('One or more selected seats are occupied. Refresh the table and select available seats.');
      await tx.table.update({ where: { id: input.tableId }, data: { status: 'OCCUPIED' } });
    } else if (seatNumbers.length) throw badRequest('Seats require a dining table');
    const tracked = await takePortions(tx, input.items);
    const orderNumber = await getNextOrderNumber(tx);
    if (input.customerPhone) await saveCustomer(tx, input.customerPhone, input.customerName);

    return tx.order.create({
      data: {
        orderNumber,
        seatNumbers,
        tableId: input.tableId ?? null,
        userId,
        type: input.type,
        status: settings.autoConfirmOrders ? 'CONFIRMED' : 'PENDING',
        customerName: input.customerName ?? null,
        customerPhone: input.customerPhone || null,
        note: input.note ?? null,
        subtotal,
        taxAmount,
        extraCharges: sectionChargesTotal,
        extraChargesDetail: sectionChargesDetail.length > 0 ? sectionChargesDetail : undefined,
        totalAmount,
        items: { create: orderItems.map(item => ({ ...item, trackedPortions: tracked.has(item.menuItemId) })) },
      },
      include: {
        table: { select: { id: true, name: true } },
        user: { select: { id: true, name: true } },
        items: {
          include: { menuItem: { select: { id: true, name: true, isVeg: true, kitchenStationId: true } } },
        },
      },
    });
  });

  return order;
}

// ── Add items to existing order ────────────────────────────────────────────

export async function updateOrderSeats(orderId: string, seats: number[]) {
  const initial = await prisma.order.findUnique({ where: { id: orderId } });
  if (!initial?.tableId) throw badRequest('This order has no dining table');
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`table:${initial.tableId}`}))`;
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true, table: true } });
    if (!order?.table || ['COMPLETED','CANCELLED','VOIDED'].includes(order.status)) throw badRequest('Seats may only be changed on an active table order');
    const selected = [...new Set(seats)];
    if (!selected.length || selected.some(s => s > order.table!.capacity)) throw badRequest('Choose valid seats for this group');
    if (order.items.some(i => !i.isPaid && i.status !== 'CANCELLED' && i.seatNumber !== null && !selected.includes(i.seatNumber))) throw badRequest('A seat with unpaid items cannot be removed');
    const others = await tx.order.findMany({ where: { tableId: order.tableId, id: { not: orderId }, status: { notIn: ['COMPLETED','CANCELLED','VOIDED'] } }, include: { items: true } });
    const occupied = new Set(others.flatMap(o => [...o.seatNumbers, ...o.items.filter(i => !i.isPaid && i.status !== 'CANCELLED').flatMap(i => i.seatNumber ? [i.seatNumber] : [])]));
    if (selected.some(s => occupied.has(s))) throw badRequest('A selected seat belongs to another group');
    return tx.order.update({ where: { id: orderId }, data: { seatNumbers: selected.sort((a,b) => a-b) } });
  });
}

export async function addItemsToOrder(orderId: string, items: OrderItemInput[]) {
  const initial = await prisma.order.findUnique({ where: { id: orderId }, select: { tableId: true } });
  if (!initial) throw notFoundError('Order not found');
  return prisma.$transaction(async tx => {
    const key = initial.tableId ? `table:${initial.tableId}` : `order:${orderId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw notFoundError('Order not found');

    if (['COMPLETED', 'CANCELLED', 'VOIDED'].includes(order.status)) {
      throw badRequest('Cannot add items to a completed/cancelled order');
    }
    if (items.some(i => i.seatNumber != null && !order.seatNumbers.includes(i.seatNumber))) throw badRequest('An item may only be assigned to a seat reserved by this group');

    const menuItemIds = items.map(i => i.menuItemId);
    const menuItems = await tx.menuItem.findMany({
      where: { id: { in: menuItemIds } },
    });
    const menuItemMap = new Map(menuItems.map(mi => [mi.id, mi]));

    const newItems = items.map(item => {
      const mi = menuItemMap.get(item.menuItemId);
      if (!mi) throw badRequest(`Menu item ${item.menuItemId} not found`);
      if (!mi.isAvailable) throw badRequest('This menu item is unavailable: ' + mi.name);
      const unitPrice = calculateEffectiveItemPrice(mi);
      const totalPrice = unitPrice.mul(item.quantity);
      return {
        orderId,
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        unitPrice,
        totalPrice,
        note: item.note ?? null,
        seatNumber: (item as any).seatNumber ?? null,
        isParcel: item.isParcel ?? false,
      };
    });

    const tracked = await takePortions(tx, items);
    await tx.orderItem.createMany({ data: newItems.map(item => ({ ...item, trackedPortions: tracked.has(item.menuItemId) })) });

    // If order was already READY or SERVED, revert back to PREPARING because new items need cooking
    if (['READY', 'SERVED'].includes(order.status)) {
      await tx.order.update({
        where: { id: orderId },
        data: { status: 'PREPARING' },
      });
    }

    // Recalculate totals
    return _recalculateOrderTotals(orderId, tx);
  });
}

// ── Update order status ────────────────────────────────────────────────────

export async function updateOrderStatus(orderId: string, status: OrderStatus) {
  const initial = await prisma.order.findUnique({ where: { id: orderId } });
  if (!initial) throw notFoundError('Order not found');
  return prisma.$transaction(async tx => {
    const key = initial.tableId ? `table:${initial.tableId}` : `order:${orderId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

  const order = await tx.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError('Order not found');
  if (['COMPLETED', 'CANCELLED', 'VOIDED'].includes(order.status)) throw badRequest('This order is closed and cannot be reopened by a status update');


  // When order is marked SERVED or COMPLETED, promote all active items to SERVED as well
  if (status === 'SERVED' || status === 'COMPLETED') {
    await tx.orderItem.updateMany({
      where: {
        orderId,
        status: { not: 'CANCELLED' },
      },
      data: { status: 'SERVED' },
    });
  }

  const updated = await tx.order.update({
    where: { id: orderId },
    data: { status },
    include: {
      table: { select: { id: true, name: true } },
      user: { select: { id: true, name: true } },
      items: {
        include: { menuItem: { select: { id: true, name: true, isVeg: true, kitchenStationId: true } } },
      },
    },
  });

  // Free table when order is completed/cancelled/voided
  if (order.tableId && ['COMPLETED', 'CANCELLED', 'VOIDED'].includes(status)) {
    // Check if table has any other active orders
    const otherActive = await tx.order.count({
      where: {
        tableId: order.tableId,
        id: { not: orderId },
        status: { notIn: ['COMPLETED', 'CANCELLED', 'VOIDED'] },
      },
    });
    if (otherActive === 0) {
      await tx.table.update({
        where: { id: order.tableId },
        data: { status: 'AVAILABLE' },
      });
    }
  }

  return updated;

  });
}

// ── Update individual item status (for KDS) ────────────────────────────────

export async function updateOrderItemStatus(
  orderId: string,
  itemId: string,
  status: OrderItemStatus
) {
  const initial = await prisma.order.findUnique({ where: { id: orderId } });
  if (!initial) throw notFoundError('Order not found');
  return prisma.$transaction(async tx => {
    const key = initial.tableId ? `table:${initial.tableId}` : `order:${orderId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

  const order = await tx.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError('Order not found');
  if (['COMPLETED', 'CANCELLED', 'VOIDED'].includes(order.status)) throw badRequest('This order is closed and cannot be reopened by a status update');

  // Verify item belongs to order
  const item = await tx.orderItem.findFirst({
    where: { id: itemId, orderId },
  });
  if (!item) throw notFoundError('Order item not found');
  if (item.trackedPortions && item.status === 'CANCELLED' && status !== 'CANCELLED') throw badRequest('Create a new order line for cancelled portions');

  const updatedItem = await tx.orderItem.update({
    where: { id: itemId },
    data: { status },
    include: { menuItem: { select: { id: true, name: true, isVeg: true, kitchenStationId: true } } },
  });

  // ── Auto-promote order status based on item statuses ──────────────────
  // Fetch all sibling items (excluding cancelled) after the update
  const siblings = await tx.orderItem.findMany({
    where: { orderId, status: { not: 'CANCELLED' } },
    select: { status: true },
  });

  if (siblings.length > 0) {
    const statuses = siblings.map(s => s.status);
    let nextOrderStatus: string | null = null;

    if (statuses.every(s => s === 'SERVED')) {
      nextOrderStatus = 'SERVED';
    } else if (statuses.every(s => s === 'READY' || s === 'SERVED')) {
      nextOrderStatus = 'READY';
    } else if (statuses.some(s => s === 'PREPARING' || s === 'READY')) {
      nextOrderStatus = 'PREPARING';
    }

    if (nextOrderStatus) {
      await tx.order.update({
        where: { id: orderId },
        data: { status: nextOrderStatus as any },
      });
    }
  }

  return updatedItem;

  });
}

// ── Void / Cancel order ────────────────────────────────────────────────────

export async function voidOrder(orderId: string) {
  return updateOrderStatus(orderId, 'VOIDED');
}

// ── Recalculate totals ─────────────────────────────────────────────────────

async function _recalculateOrderTotals(orderId: string, db: Prisma.TransactionClient = prisma) {
  const items = await db.orderItem.findMany({
    where: { orderId, status: { not: 'CANCELLED' } },
  });

  const subtotal = items.reduce(
    (sum, item) => sum.add(item.totalPrice),
    new Decimal(0)
  );
  // Preserve any manually set extra charges on the order
  const order = await db.order.findUnique({ where: { id: orderId }, select: { extraCharges: true, subtotal: true, taxAmount: true } });
  const rate = order?.subtotal.gt(0) ? order.taxAmount.div(order.subtotal) : new Decimal(TAX_RATE);
  const taxAmount = subtotal.mul(rate).toDecimalPlaces(2);
  const extraCharges = order?.extraCharges ?? new Decimal(0);
  const totalAmount = subtotal.add(taxAmount).add(extraCharges);

  return db.order.update({
    where: { id: orderId },
    data: { subtotal, taxAmount, totalAmount },
    include: {
      table: { select: { id: true, name: true } },
      user: { select: { id: true, name: true } },
      items: {
        include: { menuItem: { select: { id: true, name: true, isVeg: true, kitchenStationId: true } } },
      },
    },
  });
}

// ── Update extra charges for a session ──────────────────────────────────

export async function updateExtraCharges(orderId: string, extraCharges: number) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError('Order not found');
  if (['COMPLETED', 'CANCELLED', 'VOIDED'].includes(order.status)) {
    throw badRequest('Cannot edit extra charges on a completed/cancelled order');
  }

  const items = await prisma.orderItem.findMany({
    where: { orderId, status: { not: 'CANCELLED' } },
  });
  const subtotal = items.reduce((sum, i) => sum.add(i.totalPrice), new Decimal(0));
  const rate = order.subtotal.gt(0) ? order.taxAmount.div(order.subtotal) : new Decimal(TAX_RATE);
  const taxAmount = subtotal.mul(rate).toDecimalPlaces(2);
  const extra = new Decimal(extraCharges);
  const totalAmount = subtotal.add(taxAmount).add(extra);

  return prisma.order.update({
    where: { id: orderId },
    data: { extraCharges: extra, totalAmount },
    include: {
      table: { select: { id: true, name: true } },
      user: { select: { id: true, name: true } },
      items: {
        include: { menuItem: { select: { id: true, name: true, isVeg: true, kitchenStationId: true } } },
      },
    },
  });
}
