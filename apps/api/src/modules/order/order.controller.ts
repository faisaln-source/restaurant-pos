import { Request, Response } from 'express';
import { param } from '../../lib/params';
import { forbidden, badRequest } from '../../lib/errors';
import { z } from 'zod';
import { printKitchenOrder } from '../../routes/printer.routes';
import { kitchenPrintFailure } from '../../lib/kitchen-print-error';

export async function updateOrderSeats(req: Request, res: Response) {
  const { seatNumbers } = z.object({ seatNumbers: z.array(z.number().int().positive()).min(1) }).parse(req.body);
  const data = await orderService.updateOrderSeats(param(req, 'id'), seatNumbers);
  req.app.get('io')?.emit('order:updated', data);
  res.json({ success: true, data });
}
import * as orderService from './order.service';
import {
  createOrderSchema, addItemsSchema,
  updateOrderStatusSchema, updateItemStatusSchema, extraChargesSchema,
} from './order.schema';


export async function listOrders(req: Request, res: Response) {
  const q = req.query;
  const filters: Parameters<typeof orderService.listOrders>[0] = {};

  if (typeof q.status === 'string') filters.status = q.status as any;
  if (typeof q.type === 'string') filters.type = q.type as any;
  if (typeof q.tableId === 'string') filters.tableId = q.tableId;
  if (typeof q.userId === 'string') filters.userId = q.userId;
  if (q.activeOnly === 'true') filters.activeOnly = true;
  if (typeof q.from === 'string') filters.from = new Date(q.from);
  if (typeof q.to === 'string') filters.to = new Date(q.to);

  const data = await orderService.listOrders(filters);
  res.json({ success: true, data });
}

export async function getTodayOrders(_req: Request, res: Response) {
  const data = await orderService.getTodayOrders();
  res.json({ success: true, data });
}

export async function getOrderById(req: Request, res: Response) {
  const data = await orderService.getOrderById(param(req, 'id'));
  res.json({ success: true, data });
}

export async function createOrder(req: Request, res: Response) {
  const input = createOrderSchema.parse(req.body);
  const data = await orderService.createOrder(input, req.user!.userId);
  void printKitchenOrder(data).catch(error => {
    console.error('Kitchen print failed', error.message);
    req.app.get('io')?.emit('printer:error', { orderId: data.id, message: kitchenPrintFailure(error, `Order #${data.orderNumber} saved.`) });
  });

  const io = req.app.get('io');
  if (io) {
    // Broadcast to all (KDS "All Kitchens" view + POS)
    io.emit('order:new', data);

    if (data.tableId) {
      io.emit('table:updated', { tableId: data.tableId, status: 'OCCUPIED' });
    }
  }

  res.status(201).json({ success: true, data });
}

export async function addItems(req: Request, res: Response) {
  const { items } = addItemsSchema.parse(req.body);
  const before = await orderService.getOrderById(param(req, 'id'));
  const data = await orderService.addItemsToOrder(param(req, 'id'), items);
  const previousIds = new Set(before.items.map(item => item.id));
  void printKitchenOrder(data, data.items.filter(item => !previousIds.has(item.id))).catch(error => {
    console.error('Kitchen print failed', error.message);
    req.app.get('io')?.emit('printer:error', { orderId: data.id, message: kitchenPrintFailure(error, `Items added to bill #${data.orderNumber}.`) });
  });

  const io = req.app.get('io');
  if (io) {
    io.emit('order:updated', data);

  }

  res.json({ success: true, data });
}

export async function updateOrderStatus(req: Request, res: Response) {
  const { status } = updateOrderStatusSchema.parse(req.body);
  if (req.user?.role === 'KITCHEN' && !['PREPARING', 'READY'].includes(status)) throw forbidden('Kitchen staff may only prepare orders or mark them ready');
  if (req.user?.role === 'WAITER' && status !== 'SERVED') throw forbidden('Waiters may only mark orders as served');
  if (status === 'VOIDED' && !['ADMIN', 'MANAGER'].includes(req.user!.role)) throw forbidden('Only administrators and managers may void orders');
  if (status === 'COMPLETED') throw badRequest('Use payment confirmation to settle and complete the order');
  const data = await orderService.updateOrderStatus(param(req, 'id'), status);

  const io = req.app.get('io');
  if (io) {
    io.emit('order:statusChanged', data);
    io.emit('order:updated', data);
  }

  res.json({ success: true, data });
}

export async function updateItemStatus(req: Request, res: Response) {
  const { status } = updateItemStatusSchema.parse(req.body);
  if (req.user?.role === 'KITCHEN' && !['PREPARING', 'READY'].includes(status)) throw forbidden('Kitchen staff may only prepare items or mark them ready');
  if (req.user?.role === 'WAITER' && status !== 'SERVED') throw forbidden('Waiters may only mark items as served');
  const orderId = param(req, 'orderId');
  const itemId = param(req, 'itemId');
  const data = await orderService.updateOrderItemStatus(orderId, itemId, status);

  const io = req.app.get('io');
  if (io) {
    // Notify item-level change (KDS uses this to re-render individual item rows)
    io.emit('orderItem:statusChanged', { orderId, item: data });
    // Notify order-level change (KDS badge + POS use this for the order header status)
    // The service may have auto-promoted the parent order status, so always emit this.
    io.emit('order:statusChanged', { orderId });
  }

  res.json({ success: true, data });
}

export async function voidOrder(req: Request, res: Response) {
  const data = await orderService.voidOrder(param(req, 'id'));

  const io = req.app.get('io');
  if (io) {
    io.emit('order:voided', data);
    io.emit('order:statusChanged', data);
  }

  res.json({ success: true, data });
}

export async function updateExtraCharges(req: Request, res: Response) {
  const { extraCharges } = extraChargesSchema.parse(req.body);
  const data = await orderService.updateExtraCharges(param(req, 'id'), extraCharges);

  const io = req.app.get('io');
  if (io) {
    io.emit('order:updated', data);
  }

  res.json({ success: true, data });
}
