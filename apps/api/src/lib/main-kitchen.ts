import type { Prisma } from '@prisma/client';
import prisma from './prisma';
import { badRequest } from './errors';

export const MAIN_KITCHEN_NAME = 'Main Kitchen';
export const isMainKitchenName = (name: string) => name.trim().toLowerCase() === 'main kitchen';

export async function getMainKitchen(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('main-kitchen-default'))`;
  const existing = await tx.kitchenStation.findFirst({
    where: { name: { equals: MAIN_KITCHEN_NAME, mode: 'insensitive' } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  if (existing) {
    if (!existing.isActive) return tx.kitchenStation.update({ where: { id: existing.id }, data: { isActive: true } });
    return existing;
  }
  return tx.kitchenStation.create({ data: { name: MAIN_KITCHEN_NAME, description: 'Default kitchen for menu items', color: '#f97316', displayOrder: 0 } });
}

export async function resolveKitchenStation(tx: Prisma.TransactionClient, id?: string | null) {
  if (!id?.trim()) return (await getMainKitchen(tx)).id;
  const station = await tx.kitchenStation.findUnique({ where: { id } });
  if (!station) throw badRequest('Choose an existing kitchen station.');
  return station.id;
}

export async function ensureMainKitchenRouting() {
  return prisma.$transaction(async tx => {
    const main = await getMainKitchen(tx);
    await tx.menuItem.updateMany({ where: { kitchenStationId: null }, data: { kitchenStationId: main.id } });
    return main;
  });
}
