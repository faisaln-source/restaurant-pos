import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { conflict } from './errors';

export async function reserveStaffPin(tx: Prisma.TransactionClient, pin: string, excludeId?: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(734202)`;
  const users = await tx.user.findMany({ where: { pin: { not: null }, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { pin: true } });
  for (const user of users) {
    if (user.pin && await bcrypt.compare(pin, user.pin)) throw conflict('This PIN is already assigned to another staff member. Choose a different PIN.');
  }
  return bcrypt.hash(pin, 12);
}
