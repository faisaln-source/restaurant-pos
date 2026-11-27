import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { getRestaurantSettings } from '../lib/restaurant-settings';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();
router.get('/', async (_req, res) => {
  res.json({ success: true, data: await getRestaurantSettings() });
});
router.patch('/', authenticate, authorize('ADMIN'), async (req, res) => {
  const data = z.object({
    restaurantName: z.string().trim().min(1).max(100).optional(),
    taxRate: z.number().min(0).max(100).optional(),
    autoConfirmOrders: z.boolean().optional(),
  }).strict().parse(req.body);
  await prisma.restaurantSetting.upsert({
    where: { id: 'restaurant' },
    create: { id: 'restaurant', ...data },
    update: data,
  });
  res.json({ success: true, data: await getRestaurantSettings() });
});
export default router;
