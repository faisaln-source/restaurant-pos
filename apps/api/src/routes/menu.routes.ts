import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as ctrl from '../modules/menu/menu.controller';
import { mealSchedule, mealStatus } from '../modules/menu/stock.service';

const router = Router();

router.use(authenticate);

// ── Categories ─────────────────────────────────────────────────────────────
router.get('/categories', ctrl.listCategories);
router.get('/categories/:id', ctrl.getCategoryById);
router.post('/categories', authorize('ADMIN', 'MANAGER'), ctrl.createCategory);
router.patch('/categories/:id', authorize('ADMIN', 'MANAGER'), ctrl.updateCategory);
router.delete('/categories/:id', authorize('ADMIN', 'MANAGER'), ctrl.deleteCategory);

// ── Daily Price Board ──────────────────────────────────────────────────────
router.get('/daily-board', ctrl.getDailyPriceBoard);
router.post('/daily-board', authorize('ADMIN', 'MANAGER'), ctrl.bulkUpdateDailyPrices);

// ── Meal now (for the Orders screen meal bar) ──────────────────────────────
router.get('/meal-now', async (_req, res) => {
  res.json({ success: true, data: mealStatus(await mealSchedule()) });
});

// ── Menu Items ─────────────────────────────────────────────────────────────
router.get('/items', ctrl.listMenuItems);
router.get('/items/:id', ctrl.getMenuItemById);
router.post('/items', authorize('ADMIN', 'MANAGER'), ctrl.createMenuItem);
router.patch('/items/:id', authorize('ADMIN', 'MANAGER'), ctrl.updateMenuItem);
router.delete('/items/:id', authorize('ADMIN', 'MANAGER'), ctrl.deleteMenuItem);
router.patch('/items/:id/availability', authorize('ADMIN', 'MANAGER'), ctrl.toggleAvailability);
router.post('/upload', authorize('ADMIN', 'MANAGER'), ctrl.uploadImage);

// ── Bulk import & reset (ADMIN only in production) ─────────────────────────
router.post('/import', authorize('ADMIN', 'MANAGER'), ctrl.bulkImportMenu);
router.delete('/reset', authorize('ADMIN', 'MANAGER'), ctrl.resetMenuData);

export default router;
