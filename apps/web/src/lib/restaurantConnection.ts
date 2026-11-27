import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { validateServerUrl } from './server';

export class RestaurantRequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Native HTTP avoids WebView cross-origin restrictions for local restaurant servers. */
export async function restaurantJson<T>(server: string, path: string, options: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  if (!server && Capacitor.isNativePlatform()) throw new Error('Enter the restaurant computer address or scan its pairing QR first.');
  const origin = server ? validateServerUrl(server) : window.location.origin;
  const url = `${origin}${path}`;
  const timeout = options.timeoutMs ?? 12000;
  let status: number;
  let body: any;
  try {
    if (Capacitor.isNativePlatform()) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const response = await Promise.race([
          CapacitorHttp.request({ url, method: options.method ?? 'GET', headers: { Accept: 'application/json', ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }) }, data: options.body, connectTimeout: timeout, readTimeout: timeout, responseType: 'json' }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Connection timed out')), timeout); }),
        ]);
        status = response.status;
        body = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
      } finally { clearTimeout(timer); }
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const response = await fetch(url, { method: options.method ?? 'GET', headers: { Accept: 'application/json', ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: controller.signal });
        status = response.status;
        body = await response.json();
      } finally { clearTimeout(timer); }
    }
  } catch {
    throw new Error(`Cannot reach the restaurant computer at ${origin}. Keep POS open, use the same Wi-Fi and check the computer address and firewall. Then retry.`);
  }
  if (!body || typeof body !== 'object') throw new Error('This address did not return a restaurant server response. Check the address and port.');
  if (status < 200 || status >= 300) throw new RestaurantRequestError(status, body.message || body.error?.message || 'Restaurant request failed.');
  return (body.data ?? body) as T;
}

export async function checkRestaurantConnection(server: string) {
  const health = await restaurantJson<{ status: string }>(server, '/health');
  if (health.status !== 'ok') throw new Error('The restaurant computer is still starting. Wait a moment and retry.');
}
