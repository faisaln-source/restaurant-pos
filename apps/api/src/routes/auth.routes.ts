import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as ctrl from '../modules/auth/auth.controller';

const router = Router();
router.get('/setup', ctrl.setupStatus);
router.post('/setup', ctrl.setupAdmin);

// Public routes
router.post('/register', authenticate, authorize('ADMIN', 'MANAGER'), ctrl.register);
router.post('/login', ctrl.login);
router.post('/pin-login', ctrl.pinLogin);
router.post('/refresh', ctrl.refresh);
router.post('/logout', ctrl.logout);

// Protected routes
router.get('/me', authenticate, ctrl.me);
router.patch('/change-password', authenticate, ctrl.changePassword);

export default router;
