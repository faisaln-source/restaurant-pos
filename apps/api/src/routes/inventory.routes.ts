import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { authenticate, authorize } from '../middleware/auth';
import { badRequest, notFoundError } from '../lib/errors';
import { param } from '../lib/params';
import { Prisma } from '@prisma/client';
import { activeMeal, lockInventory, mealNames, mealStatus, mealSchedule, moveStock, startOfToday } from '../modules/menu/stock.service';

const router = Router();
const quantity = z.number().finite().nonnegative().max(1e12)
  .refine(value => Number(value.toFixed(3)) === value, 'Use up to three decimal places');
const portions = z.number().int().positive().max(100000);
router.use(authenticate, authorize('ADMIN', 'MANAGER'));

router.get('/', async (_req, res) => {
  const today = await startOfToday();
  const [ingredients, dishes, schedule, batches, returns, movements, usedToday, cookedToday, soldToday] = await Promise.all([
    prisma.ingredient.findMany({ orderBy: { name: 'asc' } }),
    prisma.menuItem.findMany({ orderBy: { name: 'asc' }, select: {
      id: true, name: true, portions: true, madeToOrder: true, mealPeriods: true, stockUnit: true, usualBatch: true,
      recipe: { select: { ingredientId: true, perPortion: true } },
    } }),
    mealSchedule(),
    prisma.productionBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { menuItem: { select: { name: true } } } }),
    prisma.orderItem.findMany({
      where: { trackedPortions: true, restockedAt: null, isPaid: false, OR: [
        { status: 'CANCELLED' }, { order: { status: { in: ['CANCELLED', 'VOIDED'] } } },
      ] },
      orderBy: { updatedAt: 'desc' }, take: 100,
      select: { id: true, quantity: true, menuItem: { select: { name: true } }, order: { select: { orderNumber: true } } },
    }),
    prisma.stockMovement.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { ingredient: { select: { name: true, unit: true } } } }),
    prisma.stockMovement.groupBy({ by: ['ingredientId'], where: { reason: 'COOKED', createdAt: { gte: today } }, _sum: { change: true } }),
    prisma.productionBatch.groupBy({ by: ['menuItemId'], where: { createdAt: { gte: today } }, _sum: { portions: true } }),
    prisma.orderItem.groupBy({ by: ['menuItemId'], where: {
      trackedPortions: true, createdAt: { gte: today }, status: { not: 'CANCELLED' },
      order: { status: { notIn: ['CANCELLED', 'VOIDED'] } },
    }, _sum: { quantity: true } }),
  ]);
  const used = new Map(usedToday.map(row => [row.ingredientId, row._sum.change?.abs().toString() ?? '0']));
  // Last 7 days of cooking use, and when each ingredient was last used.
  const week = await prisma.stockMovement.groupBy({
    by: ['ingredientId'], where: { reason: 'COOKED', createdAt: { gte: new Date(Date.now() - 7 * 24 * 3600000) } },
    _sum: { change: true }, _max: { createdAt: true },
  });
  const lastUse = await prisma.stockMovement.groupBy({ by: ['ingredientId'], where: { reason: 'COOKED' }, _max: { createdAt: true } });
  const usedWeek = new Map(week.map(row => [row.ingredientId, row._sum.change?.abs().toString() ?? '0']));
  const lastUsed = new Map(lastUse.map(row => [row.ingredientId, row._max.createdAt]));
  const cooked = new Map(cookedToday.map(row => [row.menuItemId, row._sum.portions ?? 0]));
  const sold = new Map(soldToday.map(row => [row.menuItemId, row._sum.quantity ?? 0]));
  res.json({ success: true, data: {
    ingredients: ingredients.map(item => ({
      ...item, usedToday: used.get(item.id) ?? '0', usedWeek: usedWeek.get(item.id) ?? '0', lastUsedAt: lastUsed.get(item.id) ?? null,
    })),
    dishes: dishes.map(dish => ({ ...dish, cookedToday: cooked.get(dish.id) ?? 0, soldToday: sold.get(dish.id) ?? 0 })),
    schedule, meal: activeMeal(schedule), batches, returns, movements,
  } });
});

const ingredientFields = z.object({
  name: z.string().trim().min(1).max(100),
  unit: z.string().trim().min(1).max(24),
  lowStockAt: quantity.nullable().optional(),
});

router.post('/ingredients', async (req, res) => {
  const { quantity: opening, ...input } = ingredientFields.extend({ quantity }).parse(req.body);
  if (await prisma.ingredient.findUnique({ where: { name: input.name } })) throw badRequest(`${input.name} already exists`);
  const data = await prisma.$transaction(async tx => {
    await lockInventory(tx);
    const created = await tx.ingredient.create({ data: input });
    return opening ? moveStock(tx, created.id, new Prisma.Decimal(opening), 'PURCHASE', 'Opening stock') : created;
  });
  res.status(201).json({ success: true, data });
});

// Everything that happened to one ingredient, and which dishes used it.
router.get('/ingredients/:id/history', async (req, res) => {
  const id = param(req, 'id');
  const ingredient = await prisma.ingredient.findUnique({ where: { id } });
  if (!ingredient) throw notFoundError('Ingredient not found');
  const movements = await prisma.stockMovement.findMany({ where: { ingredientId: id }, orderBy: { createdAt: 'desc' }, take: 200 });
  const batchIds = [...new Set(movements.flatMap(move => move.batchId ? [move.batchId] : []))];
  const batches = await prisma.productionBatch.findMany({
    where: { id: { in: batchIds } }, select: { id: true, portions: true, menuItem: { select: { name: true } } },
  });
  const batchById = new Map(batches.map(batch => [batch.id, batch]));
  const since = new Date(Date.now() - 30 * 24 * 3600000);
  const byDish = new Map<string, { dish: string; quantity: number; times: number; plates: number }>();
  for (const move of movements) {
    const batch = move.batchId ? batchById.get(move.batchId) : undefined;
    if (move.reason !== 'COOKED' || !batch || move.createdAt < since) continue;
    const row = byDish.get(batch.menuItem.name) ?? { dish: batch.menuItem.name, quantity: 0, times: 0, plates: 0 };
    row.quantity += Math.abs(Number(move.change));
    row.times += 1;
    row.plates += batch.portions;
    byDish.set(row.dish, row);
  }
  res.json({ success: true, data: {
    ingredient,
    usedIn: [...byDish.values()].sort((a, b) => b.quantity - a.quantity).map(row => ({ ...row, quantity: Math.round(row.quantity * 1000) / 1000 })),
    movements: movements.map(move => {
      const batch = move.batchId ? batchById.get(move.batchId) : undefined;
      return { ...move, dish: batch?.menuItem.name ?? null, plates: batch?.portions ?? null };
    }),
  } });
});

router.patch('/ingredients/:id', async (req, res) => {
  const data = await prisma.ingredient.update({ where: { id: param(req, 'id') }, data: ingredientFields.parse(req.body) });
  res.json({ success: true, data });
});

// PURCHASE adds, WASTE removes, CORRECTION sets the counted amount.
router.post('/ingredients/:id/stock', async (req, res) => {
  const id = param(req, 'id');
  const input = z.object({
    reason: z.enum(['PURCHASE', 'WASTE', 'CORRECTION']),
    quantity,
    note: z.string().trim().max(200).optional(),
  }).parse(req.body);
  if (input.reason !== 'CORRECTION' && !input.quantity) throw badRequest('Enter a quantity above zero');
  const data = await prisma.$transaction(async tx => {
    await lockInventory(tx);
    const current = await tx.ingredient.findUnique({ where: { id } });
    if (!current) throw notFoundError('Ingredient not found');
    const amount = new Prisma.Decimal(input.quantity);
    const change = input.reason === 'PURCHASE' ? amount : input.reason === 'WASTE' ? amount.neg() : amount.sub(current.quantity);
    if (change.isZero()) return current;
    return moveStock(tx, id, change, input.reason, input.note || null);
  });
  res.json({ success: true, data });
});

router.patch('/dishes/:id', async (req, res) => {
  const id = param(req, 'id');
  const { recipe, mealPeriods, stockUnit, usualBatch } = z.object({
    // Per-portion amounts are usual-batch amounts divided by the batch size, so allow six decimals.
    recipe: z.array(z.object({ ingredientId: z.string().min(1), perPortion: z.number().finite().positive().max(1e12)
      .refine(value => Number(value.toFixed(6)) === value, 'Use up to six decimal places') })).max(100).optional(),
    stockUnit: z.enum(['plate', 'piece', 'count']).optional(),
    usualBatch: portions.nullable().optional(),
    mealPeriods: z.array(z.enum(mealNames)).max(4).optional(),
  }).parse(req.body);
  if (recipe && new Set(recipe.map(line => line.ingredientId)).size !== recipe.length) throw badRequest('Each ingredient can appear once per recipe');
  const data = await prisma.$transaction(async tx => {
    await lockInventory(tx);
    return tx.menuItem.update({ where: { id }, data: {
      ...(mealPeriods && { mealPeriods: [...new Set(mealPeriods)] }),
      ...(stockUnit && { stockUnit }),
      ...(usualBatch !== undefined && { usualBatch }),
      ...(recipe && { recipe: { deleteMany: {}, createMany: { data: recipe } } }),
    } });
  });
  req.app.get('io')?.emit('menu:updated');
  res.json({ success: true, data });
});

router.post('/dishes/:id/batches', async (req, res) => {
  const menuItemId = param(req, 'id');
  const input = z.object({
    id: z.string().uuid(),
    portions,
    // Actual amounts used. When omitted, the saved recipe × portions is used.
    usage: z.array(z.object({ ingredientId: z.string().min(1), quantity: quantity.refine(value => value > 0) })).max(100).optional(),
  }).parse(req.body);
  if (input.usage && new Set(input.usage.map(line => line.ingredientId)).size !== input.usage.length) {
    throw badRequest('Each ingredient can appear once per batch');
  }
  const data = await prisma.$transaction(async tx => {
    await lockInventory(tx);
    const previous = await tx.productionBatch.findUnique({ where: { id: input.id } });
    if (previous) {
      if (previous.menuItemId !== menuItemId || previous.portions !== input.portions) throw badRequest('Batch reference already used');
      return previous;
    }
    const dish = await tx.menuItem.findUnique({ where: { id: menuItemId }, include: { recipe: { include: { ingredient: true } } } });
    if (!dish) throw notFoundError('Dish not found');
    const lines = input.usage?.map(line => ({ ingredientId: line.ingredientId, used: new Prisma.Decimal(line.quantity) }))
      ?? dish.recipe.map(line => ({ ingredientId: line.ingredientId, used: line.perPortion.mul(input.portions) }));
    const usage = [];
    for (const line of lines) {
      const ingredient = await moveStock(tx, line.ingredientId, line.used.neg(), 'COOKED', `${input.portions} × ${dish.name}`, input.id);
      usage.push({ name: ingredient.name, unit: ingredient.unit, quantity: line.used.toString() });
    }
    await tx.menuItem.update({ where: { id: menuItemId }, data: { portions: (dish.portions ?? 0) + input.portions } });
    return tx.productionBatch.create({ data: { id: input.id, portions: input.portions, menuItemId, usage } });
  });
  req.app.get('io')?.emit('menu:updated');
  res.status(201).json({ success: true, data });
});

// Food still left before the next meal starts, for the leftover alert.
router.get('/leftovers', async (_req, res) => {
  const schedule = await mealSchedule();
  const now = new Date();
  const dishes = (await prisma.menuItem.findMany({
    where: { portions: { gt: 0 }, isAvailable: true }, orderBy: { name: 'asc' },
    select: { id: true, name: true, portions: true, stockUnit: true, price: true, offerPrice: true, offerEndsAt: true },
  })).map(dish => ({ ...dish, offerPrice: dish.offerEndsAt && dish.offerEndsAt > now ? dish.offerPrice : null }));
  const status = mealStatus(schedule, now);
  res.json({ success: true, data: {
    ...status, alert: status.minutesLeft !== null && status.minutesLeft <= 60 && dishes.length > 0, dishes,
  } });
});

// Reduced price for leftover food until the end of today; null ends the offer.
router.post('/dishes/:id/offer', async (req, res) => {
  const { price } = z.object({ price: z.number().finite().positive().max(1e7).nullable() }).parse(req.body);
  const dish = await prisma.menuItem.findUnique({ where: { id: param(req, 'id') } });
  if (!dish) throw notFoundError('Dish not found');
  if (price !== null && price >= Number(dish.price)) throw badRequest('Offer price must be lower than the normal price');
  const ends = new Date((await startOfToday()).getTime() + 24 * 60 * 60 * 1000);
  const data = await prisma.menuItem.update({ where: { id: dish.id }, data: price === null
    ? { offerPrice: null, offerEndsAt: null }
    : { offerPrice: price, offerEndsAt: ends } });
  req.app.get('io')?.emit('menu:updated');
  res.json({ success: true, data });
});

router.post('/returns/:id', async (req, res) => {
  const id = param(req, 'id');
  z.literal(true).parse(req.body.confirmed);
  const line = await prisma.orderItem.findUnique({ where: { id }, select: {
    orderId: true, order: { select: { tableId: true } },
  } });
  if (!line) throw notFoundError('Order line not found');
  const data = await prisma.$transaction(async tx => {
    const key = line.order.tableId ? `table:${line.order.tableId}` : `order:${line.orderId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    await lockInventory(tx);
    const item = await tx.orderItem.findUnique({ where: { id }, include: { order: true } });
    if (!item) throw notFoundError('Order line not found');
    if (item.restockedAt) return item;
    if (!item.trackedPortions || item.isPaid ||
      (item.status !== 'CANCELLED' && !['CANCELLED', 'VOIDED'].includes(item.order.status))) {
      throw badRequest('Only cancelled, unpaid tracked portions can be returned');
    }
    await tx.menuItem.update({ where: { id: item.menuItemId }, data: { portions: { increment: item.quantity } } });
    return tx.orderItem.update({ where: { id }, data: { restockedAt: new Date() } });
  });
  req.app.get('io')?.emit('menu:updated');
  res.json({ success: true, data });
});

router.patch('/schedule', async (req, res) => {
  const input = z.object({
    timezone: z.string().trim().min(1).max(80).refine(value => {
      try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; }
    }, 'Enter a valid IANA timezone'),
    starts: z.array(z.number().int().min(0).max(1439)).length(4)
      .refine(values => values.every((value, index) => index === 0 || value > values[index - 1]), 'Start times must be in order'),
  }).parse(req.body);
  const data = await prisma.mealSchedule.upsert({ where: { id: 'restaurant' }, create: { id: 'restaurant', ...input }, update: input });
  req.app.get('io')?.emit('menu:updated');
  res.json({ success: true, data });
});

export default router;
