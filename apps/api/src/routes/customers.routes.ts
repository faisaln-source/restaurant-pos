import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { authenticate, authorize } from '../middleware/auth';
import { badRequest } from '../lib/errors';
import { param } from '../lib/params';
import { activeMeal, mealSchedule } from '../modules/menu/stock.service';

const router = Router();
router.use(authenticate, authorize('ADMIN', 'MANAGER'));

const phone = z.string().trim().regex(/^\+?\d{10,15}$/, 'Enter a 10 to 15 digit phone number');
const fields = z.object({
  name: z.string().trim().min(1).max(100),
  phone,
  location: z.string().trim().max(200).optional().nullable(),
});
const counted = { status: { notIn: ['CANCELLED', 'VOIDED'] as ('CANCELLED' | 'VOIDED')[] } };

router.get('/', async (_req, res) => {
  const [customers, visits, settings] = await Promise.all([
    prisma.customer.findMany({ orderBy: { name: 'asc' } }),
    prisma.order.groupBy({
      by: ['customerPhone'], where: { customerPhone: { not: null }, ...counted },
      _count: { _all: true }, _sum: { totalAmount: true }, _max: { createdAt: true },
    }),
    prisma.restaurantSetting.findUnique({ where: { id: 'restaurant' }, select: { whatsappGroupLink: true } }),
  ]);
  const byPhone = new Map(visits.map(row => [row.customerPhone, row]));
  res.json({ success: true, data: {
    groupLink: settings?.whatsappGroupLink ?? null,
    customers: customers.map(customer => {
      const row = byPhone.get(customer.phone);
      return { ...customer, visits: row?._count._all ?? 0, spent: Number(row?._sum.totalAmount ?? 0), lastVisit: row?._max.createdAt ?? null };
    }),
  } });
});

router.post('/', async (req, res) => {
  const input = fields.parse(req.body);
  if (await prisma.customer.findUnique({ where: { phone: input.phone } })) throw badRequest('A customer with this phone number already exists');
  res.status(201).json({ success: true, data: await prisma.customer.create({ data: input }) });
});

router.patch('/:id', async (req, res) => {
  res.json({ success: true, data: await prisma.customer.update({ where: { id: param(req, 'id') }, data: fields.parse(req.body) }) });
});

router.delete('/:id', async (req, res) => {
  await prisma.customer.delete({ where: { id: param(req, 'id') } });
  res.json({ success: true });
});

router.put('/group-link', async (req, res) => {
  const link = z.string().trim().url().max(300)
    .refine(value => /^https:\/\/(chat\.whatsapp\.com|whatsapp\.com\/channel)\//.test(value), 'Paste a WhatsApp group or channel invite link')
    .nullable().parse(req.body.link || null);
  await prisma.restaurantSetting.upsert({ where: { id: 'restaurant' }, create: { id: 'restaurant', whatsappGroupLink: link }, update: { whatsappGroupLink: link } });
  res.json({ success: true, data: { groupLink: link } });
});

// Who comes back, what sells, and which meal is busiest.
router.get('/insights', async (req, res) => {
  const days = z.coerce.number().int().min(1).max(365).default(30).parse(req.query.days);
  // Either a from/to date range (as Reports uses) or the last N days.
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
  const from = day.parse(req.query.from);
  const to = day.parse(req.query.to);
  const since = from ? new Date(from + 'T00:00:00') : new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const until = to ? new Date(new Date(to + 'T00:00:00').getTime() + 24 * 60 * 60 * 1000) : new Date();
  const [orders, customers, schedule] = await Promise.all([
    prisma.order.findMany({
      where: { createdAt: { gte: since, lt: until }, ...counted },
      select: {
        createdAt: true, customerName: true, customerPhone: true, totalAmount: true,
        items: { where: { status: { not: 'CANCELLED' } }, select: { menuItemId: true, quantity: true, totalPrice: true, menuItem: { select: { name: true } } } },
      },
      take: 50000,
    }),
    prisma.customer.findMany({ select: { phone: true, name: true, location: true } }),
    mealSchedule(),
  ]);
  const saved = new Map(customers.map(customer => [customer.phone, customer]));
  const people = new Map<string, { phone: string; name: string; location: string | null; visits: number; spent: number; lastVisit: Date }>();
  const dishes = new Map<string, { name: string; quantity: number; revenue: number; orders: number }>();
  const meals = new Map<string, { meal: string; orders: number; revenue: number }>();
  for (const order of orders) {
    const total = Number(order.totalAmount);
    if (order.customerPhone) {
      const known = saved.get(order.customerPhone);
      const person = people.get(order.customerPhone) ?? {
        phone: order.customerPhone, name: known?.name ?? order.customerName ?? 'Customer', location: known?.location ?? null,
        visits: 0, spent: 0, lastVisit: order.createdAt,
      };
      person.visits += 1;
      person.spent += total;
      if (order.createdAt > person.lastVisit) person.lastVisit = order.createdAt;
      people.set(order.customerPhone, person);
    }
    for (const item of order.items) {
      const dish = dishes.get(item.menuItemId) ?? { name: item.menuItem.name, quantity: 0, revenue: 0, orders: 0 };
      dish.quantity += item.quantity;
      dish.revenue += Number(item.totalPrice);
      dish.orders += 1;
      dishes.set(item.menuItemId, dish);
    }
    const meal = activeMeal(schedule, order.createdAt) ?? 'All day';
    const slot = meals.get(meal) ?? { meal, orders: 0, revenue: 0 };
    slot.orders += 1;
    slot.revenue += total;
    meals.set(meal, slot);
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  res.json({ success: true, data: {
    days,
    orders: orders.length,
    revenue: round(orders.reduce((sum, order) => sum + Number(order.totalAmount), 0)),
    repeatCustomers: [...people.values()].filter(person => person.visits > 1).length,
    topCustomers: [...people.values()].sort((a, b) => b.visits - a.visits || b.spent - a.spent).slice(0, 20)
      .map(person => ({ ...person, spent: round(person.spent) })),
    topDishes: [...dishes.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 20).map(dish => ({ ...dish, revenue: round(dish.revenue) })),
    meals: [...meals.values()].sort((a, b) => b.orders - a.orders).map(slot => ({ ...slot, revenue: round(slot.revenue) })),
  } });
});

export default router;
