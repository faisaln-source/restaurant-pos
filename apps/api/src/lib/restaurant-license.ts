import fs from 'fs';
import path from 'path';
import { createHmac, timingSafeEqual, createPublicKey, verify, randomBytes } from 'crypto';
import { z } from 'zod';

const payloadSchema = z.object({ restaurantName: z.string().min(1), email: z.string(), issuedAt: z.string(), expiresAt: z.string(), maxDevices: z.number().int().positive(), licenseId: z.string().min(1), features: z.array(z.string()) });
function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function validDate(s: string) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s; }
function signature(s: string) {
  const dir = path.dirname(process.env.LICENSE_FILE!);
  const keyPath = path.join(dir, 'license_clock_secret');
  if (!fs.existsSync(keyPath)) {
    if (fs.existsSync(path.join(dir, 'license_server_check.json'))) throw Error('Missing clock integrity key');
    fs.writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 });
  }
  return createHmac('sha256', fs.readFileSync(keyPath)).update(s).digest();
}
function matches(s: string, hex: string) {
  if (!/^[a-fA-F0-9]{64}$/.test(hex)) return false;
  return timingSafeEqual(signature(s), Buffer.from(hex, 'hex'));
}
export function restaurantLicenseStatus(): { valid: boolean; reason?: string; expiresAt?: string; restaurantName?: string } {
  if (process.env.NODE_ENV !== 'production' && !process.env.LICENSE_FILE) return { valid: true };
  try {
    if (!process.env.LICENSE_PUBLIC_KEY || !process.env.LICENSE_FILE) throw Error('Restaurant license is not configured. Activate it on the main computer.');
    const key = fs.readFileSync(process.env.LICENSE_FILE, 'utf8').trim();
    const [prefix, encoded, sig, extra] = key.split('.');
    const publicKey = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(process.env.LICENSE_PUBLIC_KEY, 'hex')]), format: 'der', type: 'spki' });
    if (prefix !== 'RPOS2' || !encoded || !sig || !/^[a-fA-F0-9]{128}$/.test(sig) || extra !== undefined || !verify(null, Buffer.from(encoded), publicKey, Buffer.from(sig, 'hex'))) throw Error('Restaurant license signature is invalid.');
    const payload = payloadSchema.parse(JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')));
    const today = localDate();
    if (!validDate(payload.issuedAt) || !validDate(payload.expiresAt) || payload.issuedAt > today || payload.expiresAt < payload.issuedAt) throw Error('Restaurant license dates or system clock are invalid.');
    if (payload.expiresAt < today) return { valid: false, reason: 'Restaurant license expired. Ask the administrator to renew it on the main computer.', expiresAt: payload.expiresAt };
    const statePath = path.join(path.dirname(process.env.LICENSE_FILE), 'license_server_check.json');
    if (fs.existsSync(statePath)) {
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (typeof state.date !== 'string' || typeof state.sig !== 'string' || !validDate(state.date) || !matches(`server-clock|${state.date}`, state.sig) || state.date > today) throw Error('Restaurant license clock record is invalid. Check the main computer time.');
      if (state.date === today) return { valid: true, expiresAt: payload.expiresAt, restaurantName: payload.restaurantName };
    }
    fs.writeFileSync(statePath, JSON.stringify({ date: today, sig: signature(`server-clock|${today}`).toString('hex') }));
    return { valid: true, expiresAt: payload.expiresAt, restaurantName: payload.restaurantName };
  } catch {
    return { valid: false, reason: 'Restaurant license is missing, invalid, or its clock record cannot be verified. Contact the administrator on the main computer.' };
  }
}
