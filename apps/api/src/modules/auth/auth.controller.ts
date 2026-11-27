import { Request, Response } from 'express';
import prisma from '../../lib/prisma';
import bcrypt from 'bcryptjs';
import { conflict } from '../../lib/errors';
import { z } from 'zod';

export async function setupStatus(_req: Request, res: Response) {
  res.json({ success: true, data: { required: (await prisma.user.count()) === 0 } });
}

export async function setupAdmin(req: Request, res: Response) {
  const input = registerSchema.extend({ pin: z.string().regex(/^\d{4}$/) }).parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  const pin = await bcrypt.hash(input.pin, 12);
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(734201)`;
    if (await tx.user.count() !== 0) throw conflict('Initial setup is already complete. Sign in with your admin account.');
    await tx.user.create({ data: { name: input.name, email: input.email, passwordHash, pin, role: 'ADMIN' } });
  });
  res.status(201).json({ success: true, data: { created: true } });
}
import * as authService from './auth.service';
import {
  registerSchema,
  loginSchema,
  pinLoginSchema,
  refreshSchema,
  changePasswordSchema,
} from './auth.schema';

export async function register(req: Request, res: Response) {
  const input = registerSchema.parse(req.body);
  // Public registration must never be able to mint privileged accounts.
  // Administrators create staff (including elevated roles) through /api/staff.
  const user = await authService.register({ ...input, role: 'WAITER' });
  res.status(201).json({ success: true, data: user });
}

export async function login(req: Request, res: Response) {
  const input = loginSchema.parse(req.body);
  const result = await authService.login(input);
  res.json({ success: true, data: result });
}

export async function pinLogin(req: Request, res: Response) {
  const input = pinLoginSchema.parse(req.body);
  const result = await authService.pinLogin(input);
  res.json({ success: true, data: result });
}

export async function refresh(req: Request, res: Response) {
  const { refreshToken } = refreshSchema.parse(req.body);
  const result = await authService.refreshTokens(refreshToken);
  res.json({ success: true, data: result });
}

export async function logout(req: Request, res: Response) {
  const { refreshToken } = refreshSchema.parse(req.body);
  await authService.logout(refreshToken);
  res.json({ success: true, message: 'Logged out successfully' });
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
  await authService.changePassword(req.user!.userId, currentPassword, newPassword);
  res.json({ success: true, message: 'Password changed successfully' });
}

export async function me(req: Request, res: Response) {
  res.json({ success: true, data: req.user });
}
