export function getServerUrl(): string {
  return (localStorage.getItem('pos_server_url') || import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
}

export function validateServerUrl(value: string): string {
  const server = new URL(value.trim());
  if (!['http:', 'https:'].includes(server.protocol) || server.username || server.password || server.pathname !== '/' || server.search || server.hash) {
    throw new Error('Enter a server address such as http://192.168.1.10:4000');
  }
  return server.origin;
}

export function resolveImageUrl(value: string): string {
  if (!value) return value;
  const base = getServerUrl() || window.location.origin;
  const normalized = value.trim().replace(/\\/g, '/');
  if (/^\/?uploads\//.test(normalized)) return new URL(`/${normalized.replace(/^\//, '')}`, base).href;
  try {
    const url = new URL(normalized);
    const localHost = ['localhost', '127.0.0.1', 'tauri.localhost', '0.0.0.0', '[::1]'].includes(url.hostname)
      || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname);
    if (url.pathname.startsWith('/uploads/') && localHost) {
      return new URL(url.pathname + url.search, base).href;
    }
  } catch { /* Keep external URLs unchanged. */ }
  return value;
}

export function resolveResponseImages(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(resolveResponseImages);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, k === 'imageUrl' && typeof v === 'string' ? resolveImageUrl(v) : resolveResponseImages(v)]));
  return value;
}
