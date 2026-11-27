import { Router } from 'express';
import { spawn } from 'child_process';
import { z } from 'zod';
import { authenticate, authorize } from '../middleware/auth';
import fs from 'fs/promises';
import path from 'path';
import { kitchenPrinterConfigurationIssue, KitchenPrinterConfigurationError } from '../lib/kitchen-print-error';

const configPath = path.join(process.env.UPLOADS_DIR || path.join(process.cwd(), 'uploads'), 'printer-settings.json');
export async function getPrinterSettings(): Promise<{ kitchen: string; receipt: string }> {
  try { return JSON.parse(await fs.readFile(configPath, 'utf8')); }
  catch (error: any) { if (error.code === 'ENOENT') return { kitchen: '', receipt: '' }; throw error; }
}

export async function printKitchenOrder(order: any, items = order.items) {
  const settings = await getPrinterSettings();
  const problem = kitchenPrinterConfigurationIssue(settings.kitchen);
  if (problem) throw new KitchenPrinterConfigurationError(problem);
  const lines = items.filter((item: any) => item.status !== 'CANCELLED').map((item: any) => `${item.quantity} x ${item.menuItem?.name || item.menuItemName || 'Item'}${item.seatNumber ? ` (Seat ${item.seatNumber})` : ''}${item.note ? `\n  ${item.note}` : ''}`);
  await printerCommand({ printer: settings.kitchen, text: ['KITCHEN ORDER', `Order #${order.orderNumber}`, `Table: ${order.table?.name || order.tableName || order.type}`, new Date().toLocaleString('en-IN'), ...lines, order.note || '', '----------------------'].join('\n') });
}

const router = Router();
router.use(authenticate, authorize('ADMIN', 'MANAGER', 'CASHIER', 'KITCHEN'));

// Pass customer text as JSON over stdin, never as executable PowerShell source.
function printerCommand(input: { printer?: string; text?: string }): Promise<unknown> {
  if (process.platform !== 'win32') return Promise.reject(new Error('Printer service requires a Windows POS server.'));
  const script = `
    $ErrorActionPreference = 'Stop'
    [Console]::InputEncoding = New-Object System.Text.UTF8Encoding
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding
    Add-Type -AssemblyName System.Drawing
    $inputData = [Console]::In.ReadToEnd() | ConvertFrom-Json
    if (!$inputData.text) {
      $names = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)
      ConvertTo-Json -InputObject $names -Compress
      exit
    }
    $document = New-Object System.Drawing.Printing.PrintDocument
    $document.PrinterSettings.PrinterName = $inputData.printer
    if (!$document.PrinterSettings.IsValid) { throw 'Selected printer is unavailable. Select an installed printer again.' }
    $document.PrintController = New-Object System.Drawing.Printing.StandardPrintController
    $document.DocumentName = 'Restaurant POS receipt'
    $font = New-Object System.Drawing.Font('Consolas', 9)
    $script:remaining = [string]$inputData.text
    $document.add_PrintPage({
      param($sender, $event)
      $characters = 0
      $lines = 0
      $bounds = $event.MarginBounds
      $size = New-Object System.Drawing.SizeF($bounds.Width, $bounds.Height)
      $format = [System.Drawing.StringFormat]::GenericTypographic
      $event.Graphics.MeasureString($script:remaining, $font, $size, $format, [ref]$characters, [ref]$lines) | Out-Null
      if ($characters -le 0) { throw 'Printer paper size is too small for receipt text.' }
      $rectangle = New-Object System.Drawing.RectangleF($bounds.X, $bounds.Y, $bounds.Width, $bounds.Height)
      $event.Graphics.DrawString($script:remaining.Substring(0, $characters), $font, [System.Drawing.Brushes]::Black, $rectangle, $format)
      $script:remaining = $script:remaining.Substring($characters)
      $event.HasMorePages = $script:remaining.Length -gt 0
    })
    $document.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(10,10,10,10)
    try { $document.Print() } finally { $font.Dispose(); $document.Dispose() }
    '{"queued":true}'
  `;
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
    let output = '';
    let errors = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Printer service timed out. Check the printer queue before retrying.')); }, 30000);
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { errors += data; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(errors || 'Printer service failed'));
      try { resolve(JSON.parse(output.trim())); } catch { reject(new Error('Invalid printer service response')); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}

router.get('/', async (_req, res) => {
  res.json({ success: true, data: await printerCommand({}) });
});
router.get('/settings', async (_req, res) => {
  res.json({ success: true, data: await getPrinterSettings() });
});
router.put('/settings', authorize('ADMIN', 'MANAGER'), async (req, res) => {
  const settings = z.object({ kitchen: z.string().max(256), receipt: z.string().max(256) }).parse(req.body);
  const names = await printerCommand({}) as string[];
  if ([settings.kitchen, settings.receipt].some(name => name && !names.includes(name))) return res.status(400).json({ success: false, message: 'Choose an installed printer.' });
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath + '.tmp', JSON.stringify(settings), 'utf8');
  await fs.rename(configPath + '.tmp', configPath);
  res.json({ success: true, data: settings });
});
router.post('/print', async (req, res) => {
  const input = z.object({ printer: z.string().min(1).max(256), text: z.string().min(1).max(100000) }).parse(req.body);
  res.json({ success: true, data: await printerCommand(input) });
});
export default router;
