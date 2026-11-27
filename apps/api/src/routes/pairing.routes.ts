import { Router } from 'express';
import { randomBytes, createHash } from 'crypto';
import { networkInterfaces } from 'os';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { authenticate, authorize } from '../middleware/auth';
import { conflict, unauthorized } from '../lib/errors';
import { issueTokens } from '../modules/auth/auth.service';
import { reserveStaffPin } from '../lib/staff-pin';

const router = Router();
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const secret = () => randomBytes(32).toString('hex');
router.post('/request', async (req, res) => {
  const input = z.object({ invite: z.string().length(64), claim: z.string().length(64), name: z.string().trim().min(2).max(80) }).parse(req.body);
  const result = await prisma.devicePairing.updateMany({ where: { inviteHash: hash(input.invite), status: 'INVITED', expiresAt: { gt: new Date() } }, data: { status: 'PENDING', claimHash: hash(input.claim), deviceName: input.name } });
  if (result.count !== 1) {
    // A response may be lost after acceptance. Only the same secret claim can retry.
    const existing = await prisma.devicePairing.findFirst({ where: { inviteHash: hash(input.invite), claimHash: hash(input.claim), status: { in: ['PENDING', 'APPROVED'] }, expiresAt: { gt: new Date() } } });
    if (!existing) throw conflict('Pairing QR expired or already used. Ask the administrator for a new QR.');
  }
  res.json({ success: true, data: { status: 'PENDING' } });
});
router.post('/claim', async (req, res) => {
  const { claim } = z.object({ claim: z.string().length(64) }).parse(req.body);
  const result = await prisma.$transaction(async tx => {
    const record = await tx.devicePairing.findUnique({ where: { claimHash: hash(claim) } });
    if (!record || record.expiresAt < new Date()) throw unauthorized('Pairing expired');
    if (record.status !== 'APPROVED') return { status: record.status };
    const used = await tx.devicePairing.updateMany({ where: { id: record.id, status: 'APPROVED' }, data: { status: 'CLAIMED' } });
    if (used.count !== 1) throw conflict('Pairing already claimed');
    const user = await tx.user.findUnique({ where: { id: record.userId! } });
    if (!user?.isActive) throw unauthorized();
    return { status: 'APPROVED', user };
  });
  if ('user' in result && result.user) {
    res.json({ success: true, data: { status: 'APPROVED', ...(await issueTokens(result.user)) } });
  } else res.json({ success: true, data: result });
});
router.use(authenticate, authorize('ADMIN'));
router.get('/', async (_req, res) => {
  const records = await prisma.devicePairing.findMany({ where: { status: 'PENDING', expiresAt: { gt: new Date() } }, select: { id: true, deviceName: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
  const addresses = Object.values(networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => `http://${a!.address}:${process.env.PORT || 4000}`);
  res.json({ success: true, data: { records, addresses } });
});
router.post('/invite', async (_req, res) => {
  const invite = secret();
  await prisma.devicePairing.create({ data: { inviteHash: hash(invite), expiresAt: new Date(Date.now() + 10 * 60_000) } });
  res.json({ success: true, data: { invite } });
});
router.post('/:id/approve', async (req, res) => {
  const { role, pin } = z.object({ role: z.enum(['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN']), pin: z.string().regex(/^\d{4}$/, 'Set a unique 4-digit staff PIN') }).parse(req.body);
  const passwordHash = await bcrypt.hash(secret(), 12);
  const user = await prisma.$transaction(async tx => {
    const record = await tx.devicePairing.findUnique({ where: { id: req.params.id } });
    if (!record || record.status !== 'PENDING' || record.expiresAt < new Date()) throw conflict('Request expired or already handled');
    const changed = await tx.devicePairing.updateMany({ where: { id: record.id, status: 'PENDING' }, data: { status: 'APPROVED' } });
    if (changed.count !== 1) throw conflict('Request already handled');
    const pinHash = await reserveStaffPin(tx, pin);
    const user = await tx.user.create({ data: { name: record.deviceName!, email: `device-${record.id}@paired.invalid`, passwordHash, pin: pinHash, role } });
    await tx.devicePairing.update({ where: { id: record.id }, data: { userId: user.id } });
    return { id: user.id, role: user.role };
  });
  res.json({ success: true, data: user });
});
router.post('/:id/reject', async (req, res) => {
  await prisma.devicePairing.updateMany({ where: { id: req.params.id, status: 'PENDING' }, data: { status: 'REJECTED' } });
  res.json({ success: true, data: { rejected: true } });
});
export default router;
