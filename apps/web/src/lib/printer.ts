import api from './api';

export function savedPrinter(): string {
  return localStorage.getItem('pos_printer_name') || '';
}

export async function printSavedHtml(html: string, kind: 'kitchen' | 'receipt' = 'receipt'): Promise<void> {
  const settings = await api.get<{ kitchen: string; receipt: string }>('/api/printers/settings');
  const printer = settings[kind];
  if (!printer) throw new Error('Choose a printer on the Printers page first.');
  const document = new DOMParser().parseFromString(html, 'text/html');
  document.querySelectorAll('style,script').forEach(element => element.remove());
  document.querySelectorAll('td,th').forEach(element => element.append('  '));
  document.querySelectorAll('tr,div,p,h1,h2,h3,br,hr').forEach(element => element.append('\n'));
  const text = (document.body.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim();
  await api.post('/api/printers/print', { printer, text });
}
