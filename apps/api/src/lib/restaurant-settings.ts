import prisma from './prisma';

export async function getRestaurantSettings() {
  const saved = await prisma.restaurantSetting.findUnique({ where: { id: 'restaurant' } });
  return {
    restaurantName: saved?.restaurantName ?? 'RestoPOS',
    taxRate: Number(saved?.taxRate ?? 5),
    autoConfirmOrders: saved?.autoConfirmOrders ?? false,
  };
}
