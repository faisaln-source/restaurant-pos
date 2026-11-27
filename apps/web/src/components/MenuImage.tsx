import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { getServerUrl, resolveImageUrl } from '../lib/server';

function isRestaurantUpload(value: string) {
  try {
    const server = getServerUrl();
    const url = new URL(value);
    return Boolean(server && url.origin === new URL(server).origin && url.pathname.startsWith('/uploads/'));
  } catch { return false; }
}

async function nativeImage(value: string): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      CapacitorHttp.get({ url: value, responseType: 'arraybuffer', connectTimeout: 10000, readTimeout: 10000 }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Image connection timed out')), 12000); }),
    ]);
    const mime = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1]?.split(';')[0].trim().toLowerCase();
    if (response.status !== 200 || !mime || !/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(mime)) throw new Error('Image unavailable');
    let base64: string;
    if (typeof response.data === 'string') base64 = response.data.replace(/\s/g, '');
    else if (response.data instanceof ArrayBuffer) {
      const bytes = new Uint8Array(response.data);
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      base64 = btoa(binary);
    } else throw new Error('Invalid image response');
    if (!base64 || base64.length > 10 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new Error('Invalid image data');
    return `data:${mime};base64,${base64}`;
  } finally { clearTimeout(timer); }
}

interface Props {
  src?: string | null;
  alt: string;
  className?: string;
  fallback: ReactNode;
  loading?: 'eager' | 'lazy';
}

function ResolvedMenuImage({ src, alt, className, fallback, loading = 'lazy' }: Props) {
  const [source, setSource] = useState(src || '');
  const [failed, setFailed] = useState(false);
  const attempted = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (!source || failed) return <>{fallback}</>;
  return <img src={source} alt={alt} className={className} loading={loading} onError={() => {
    if (!attempted.current && Capacitor.isNativePlatform() && isRestaurantUpload(source)) {
      attempted.current = true;
      void nativeImage(source).then(value => { if (mounted.current) setSource(value); }).catch(() => { if (mounted.current) setFailed(true); });
    } else setFailed(true);
  }} />;
}

/** Resolve against the connected server; native HTTP recovers failed LAN image loads. */
export default function MenuImage(props: Props) {
  const resolved = resolveImageUrl(props.src || '');
  return <ResolvedMenuImage key={resolved} {...props} src={resolved} />;
}
