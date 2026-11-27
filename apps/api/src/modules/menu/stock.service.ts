import { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma';
import { badRequest } from '../../lib/errors';

export const mealNames = ['Breakfast', 'Lunch', 'Tea & Snacks', 'Dinner'] as const;

/** Minutes since local midnight in the given timezone. */
export function localMinutes(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  return Number(parts.find(part => part.type === 'hour')!.value) * 60
    + Number(parts.find(part => part.type === 'minute')!.value);
}

export function activeMeal(schedule: { timezone: string; starts: number[] } | null, now = new Date()) {
  if (!schedule) return null;
  const minutes = localMinutes(schedule.timezone, now);
  return mealNames[schedule.starts.filter(start => start <= minutes).length - 1] ?? mealNames[3];
}

/** Current meal, the next meal and minutes until it starts; null fields without a schedule. */
export function mealStatus(schedule: { timezone: string; starts: number[] } | null, now = new Date()) {
  if (!schedule) return { meal: null, nextMeal: null, minutesLeft: null };
  const minutes = localMinutes(schedule.timezone, now);
  const nextIndex = schedule.starts.findIndex(start => start > minutes);
  return {
    meal: activeMeal(schedule, now),
    nextMeal: mealNames[nextIndex === -1 ? 0 : nextIndex] as string,
    minutesLeft: (nextIndex === -1 ? schedule.starts[0] + 1440 : schedule.starts[nextIndex]) - minutes,
  };
}

export const mealSchedule =(db: Prisma.TransactionClient = prisma) =>
  db.mealSchedule.findUnique({ where: { id: 'restaurant' } });

/** Start of the current day in the restaurant's timezone. */
export async function startOfToday(db: Prisma.TransactionClient = prisma) {
  const timezone = (await mealSchedule(db))?.timezone ?? 'Asia/Kolkata';
  const [row] = await db.$queryRaw<{ start: Date }[]>`
    SELECT (date_trunc('day', now() AT TIME ZONE ${timezone}) AT TIME ZONE ${timezone}) AS start`;
  return row.start;
}

/** Changes ingredient stock and logs it. Rejects a decrease below zero. */
export async function moveStock(tx: Prisma.TransactionClient, ingredientId: string, change: Prisma.Decimal,
  reason: 'PURCHASE' | 'COOKED' | 'WASTE' | 'CORRECTION', note?: string | null, batchId?: string) {
  const updated = await tx.ingredient.updateMany({
    where: { id: ingredientId, ...(change.isNegative() ? { quantity: { gte: change.abs() } } : {}) },
    data: { quantity: { increment: change } },
  });
  const ingredient = await tx.ingredient.findUnique({ where: { id: ingredientId } });
  if (!ingredient) throw badRequest('Ingredient not found');
  if (!updated.count) throw badRequest(`Not enough ${ingredient.name}: ${ingredient.quantity} ${ingredient.unit} in stock`);
  await tx.stockMovement.create({ data: { ingredientId, change, balance: ingredient.quantity, reason, note, batchId } });
  return ingredient;
}

/** Cooked food can be sold for this many hours after its latest batch. */
export const FRESH_HOURS = 6;

export type MenuSection = 'READY' | 'MADE_TO_ORDER' | 'LEFTOVER';
type Sellable = { portions: number | null; madeToOrder: boolean; mealPeriods: string[] };

/**
 * Where a dish appears on the order screen right now, or null when it cannot be sold:
 * READY = cooked for this meal, MADE_TO_ORDER = made fresh for this meal,
 * LEFTOVER = cooked for another meal, still fresh and not sold out.
 */
export function menuSection(dish: Sellable, meal: string | null, lastCookedAt: Date | undefined, now = new Date()): MenuSection | null {
  const inMeal = !meal || !dish.mealPeriods.length || dish.mealPeriods.includes(meal);
  const fresh = !!lastCookedAt && now.getTime() - lastCookedAt.getTime() <= FRESH_HOURS * 3600000;
  if (dish.portions !== null && fresh) return inMeal ? 'READY' : dish.portions > 0 ? 'LEFTOVER' : null;
  if (dish.madeToOrder && inMeal) return 'MADE_TO_ORDER';
  return null;
}

/** Time of the latest cooking batch for each dish. */
export async function lastCooked(db: Prisma.TransactionClient, menuItemIds?: string[]) {
  const rows = await db.productionBatch.groupBy({
    by: ['menuItemId'], _max: { createdAt: true },
    where: menuItemIds ? { menuItemId: { in: menuItemIds } } : undefined,
  });
  return new Map(rows.map(row => [row.menuItemId, row._max.createdAt ?? undefined]));
}

export async function lockInventory(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(734204)`;
}

export async function takePortions(tx: Prisma.TransactionClient, items: { menuItemId: string; quantity: number }[]) {
  await lockInventory(tx);
  const meal = activeMeal(await mealSchedule(tx));
  const dishes = await tx.menuItem.findMany({ where: { id: { in: items.map(item => item.menuItemId) } } });
  const cooked = await lastCooked(tx, dishes.map(dish => dish.id));
  const tracked = new Set<string>();
  for (const [id, quantity] of items.reduce((totals, item) =>
    totals.set(item.menuItemId, (totals.get(item.menuItemId) ?? 0) + item.quantity), new Map<string, number>())) {
    const dish = dishes.find(candidate => candidate.id === id);
    if (!dish?.isAvailable) throw badRequest(`${dish?.name ?? 'Menu item'} is unavailable`);
    const section = menuSection(dish, meal, cooked.get(id));
    if (!section) {
      if (dish.portions === null && !dish.madeToOrder) throw badRequest(`${dish.name} is not cooked yet. Record cooking in Stock first`);
      if (dish.portions !== null && !(dish.madeToOrder) && cooked.get(id)) throw badRequest(`${dish.name} was cooked more than ${FRESH_HOURS} hours ago. Record a fresh batch in Stock`);
      throw badRequest(`${dish.name} is unavailable during ${meal}`);
    }
    if (section === 'MADE_TO_ORDER') continue;
    const updated = await tx.menuItem.updateMany({
      where: { id, portions: { gte: quantity }, isAvailable: true },
      data: { portions: { decrement: quantity } },
    });
    if (!updated.count) throw badRequest(`Insufficient prepared portions of ${dish.name}`);
    tracked.add(id);
  }
  return tracked;
}
