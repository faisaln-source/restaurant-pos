// Real Chrome + HTTP + PostgreSQL regression checks. Requires the web dev server.
// Install the browser driver with:
// npm install --prefix .build-tools/e2e --no-save --package-lock=false playwright
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const apiDir = path.resolve(__dirname, '..');
const root = path.resolve(apiDir, '../..');
process.chdir(apiDir);
require('dotenv').config();
const schema = `browser_test_${Date.now()}`;
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('schema', schema);
process.env.DATABASE_URL = url.toString();
process.env.NODE_ENV = 'test';
const output = path.join(root, '.build-tools', schema);
fs.mkdirSync(output, { recursive: true });
process.env.UPLOADS_DIR = path.join(output, 'uploads');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(root, '.build-tools/e2e/node_modules/playwright'));
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
const web = process.env.E2E_WEB_URL || 'http://localhost:5173';
let browser, server, page, base;
const passed = [];
const pageErrors = [];
async function check(name, run) {
  await run();
  passed.push(name);
  console.log(`PASS: ${name}`);
}
async function go(route) {
  const link = page.locator(`aside a[href="/${route}"]`);
  if (await link.count()) await link.first().click();
  else await page.goto(`${web}/${route}`, { waitUntil: 'commit' });
  await page.waitForURL(`${web}/${route}`, { waitUntil: 'commit' });
  await page.locator('.page-content').waitFor();
}
async function closeSettlementReceipt() {
  const receipt = page.getByRole('dialog').filter({ has: page.locator('#receipt-print-area') });
  await receipt.waitFor();
  await receipt.getByRole('button', { name: 'Close', exact: true }).click();
  await receipt.waitFor({ state: 'hidden' });
}
async function contextForRole() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(({ serverUrl, origin }) => {
    if (location.origin === origin) localStorage.setItem('pos_server_url', serverUrl);
  }, { serverUrl: base, origin: new URL(web).origin });
  context.on('page', p => p.on('pageerror', err => pageErrors.push(`${p.url()}: ${err.stack || err.message}`)));
  return context;
}
async function pinLogin(p, pin, home) {
  await p.goto(`${web}/login`, { waitUntil: 'commit' });
  for (const digit of pin) await p.getByRole('button', { name: new RegExp(`^${digit}(?:\\s*[A-Z]+|\\+)?$`) }).click();
  await p.waitForURL(`${web}/${home}`, { waitUntil: 'commit' });
}
async function main() {
  const migration = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, encoding: 'utf8' });
  assert.equal(migration.status, 0, migration.stderr);
  server = require('../dist/index').httpServer;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await contextForRole();
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  await check('first-time administrator setup through Chrome', async () => {
    await page.goto(web, { waitUntil: 'commit' });
    await page.getByLabel('Your name', { exact: true }).fill('Browser Admin');
    await page.getByLabel('Email', { exact: true }).fill('admin@browser.example');
    await page.getByLabel('Password (at least 6 characters)', { exact: true }).fill('BrowserTest123!');
    await page.getByLabel('Confirm password', { exact: true }).fill('BrowserTest123!');
    await page.getByLabel('4-digit PIN', { exact: true }).fill('4826');
    await page.getByRole('button', { name: 'Create administrator', exact: true }).click();
    await page.waitForURL(`${web}/dashboard`, { waitUntil: 'commit' });
  });
  await check('all administrator pages survive full reload and display data', async () => {
    for (const route of ['dashboard', 'orders', 'tables', 'menu', 'kds', 'staff', 'reports', 'settings']) {
      await page.goto(`${web}/${route}`, { waitUntil: 'commit' });
      await page.locator('.page-content').waitFor();
      assert.equal(new URL(page.url()).pathname, `/${route}`);
    }
  });
  await check('profile changes persist and update the signed-in name', async () => {
    await page.getByPlaceholder('Enter your name').fill('Browser Admin Updated');
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await page.getByText('Profile updated', { exact: true }).waitFor();
    await page.reload({ waitUntil: 'commit' });
    await page.getByPlaceholder('Enter your name').waitFor();
    assert.equal(await page.getByPlaceholder('Enter your name').inputValue(), 'Browser Admin Updated');
  });
  await check('sample menu loads and can be reset before order history exists', async () => {
    await go('menu');
    await page.getByRole('button', { name: 'Load Sample Menu', exact: true }).click();
    await page.getByText('Tiramisu', { exact: true }).waitFor({ timeout: 60000 });
    assert.ok(await db.menuItem.count() > 0);
    await go('settings');
    await page.getByRole('button', { name: 'Reset All Demo Menu Data', exact: true }).click();
    await page.getByRole('button', { name: /Confirm — Delete All Menu Data/ }).click();
    await page.getByText('All demo menu data cleared. Ready for your real menu!', { exact: true }).waitFor();
    assert.equal(await db.menuItem.count(), 0);
    assert.equal(await db.category.count(), 0);
  });
  await check('menu category and dish creation, search, price editing, and stock control', async () => {
    await go('menu');
    await page.getByTitle('Add Category', { exact: true }).click();
    await page.getByPlaceholder('e.g. Starters, Main Course').fill('Browser Meals');
    await page.getByRole('button', { name: 'Save Category' }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Add dish', exact: true }).click();
    await page.getByPlaceholder('e.g. Truffle Mushroom Risotto').fill('Browser Curry');
    await page.getByPlaceholder('0.00', { exact: true }).fill('100');
    await page.getByRole('button', { name: /Made fresh for each order/ }).click();
    await page.getByRole('button', { name: 'Save Dish', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal((await db.menuItem.findFirstOrThrow({ where: { name: 'Browser Curry' } })).madeToOrder, true);
    await page.getByPlaceholder('Search dishes').fill('Browser Curry');
    await page.getByText('Browser Curry', { exact: true }).waitFor();
    await page.getByTitle('Tap to stop selling').click();
    await page.getByTitle('Tap to start selling').waitFor();
    await go('orders');
    await page.getByText('Sold Out', { exact: true }).first().waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add', exact: true }).count(), 0);
    await go('menu');
    await page.getByTitle('Tap to start selling').click();
    await page.getByTitle('Edit dish', { exact: true }).click();
    await page.getByPlaceholder('0.00', { exact: true }).fill('120');
    await page.getByRole('button', { name: 'Save Dish', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByText('₹120.00', { exact: true }).waitFor();
  });
  await check('daily pricing override reaches POS and public kiosk', async () => {
    await page.getByRole('button', { name: /Today's prices/ }).click();
    await page.getByRole('button', { name: 'Manage Variable Items', exact: true }).click();
    await page.getByRole('button', { name: 'Add to Board', exact: true }).click();
    await page.getByRole('button', { name: 'Go to Set Prices', exact: true }).click();
    await page.getByRole('dialog').locator('input[type=number]').fill('130');
    await page.getByRole('button', { name: "Save & Apply Today's Rates", exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await go('orders');
    await page.getByText('₹130.00', { exact: true }).first().waitFor();
  });
  await check('table creation, capacity, floor section, and floor-plan view', async () => {
    await go('tables');
    await page.getByRole('button', { name: 'Add table', exact: true }).click();
    await page.getByPlaceholder('e.g. T-1, Bar-2').fill('Browser T1');
    await page.getByRole('dialog').locator('input[type=number]').fill('4');
    await page.getByRole('dialog').locator('select').selectOption('Bar');
    await page.getByRole('button', { name: 'Save table', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByRole('tab', { name: 'Floor map', exact: true }).click();
    await page.getByText('Browser T1', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'List', exact: true }).click();
  });
  await check('category editing/deletion and table editing, statuses, floor-plan drag persistence and deletion', async () => {
    await go('menu');
    await page.getByTitle('Add Category', { exact: true }).click();
    await page.getByPlaceholder('e.g. Starters, Main Course').fill('Browser Temporary Category');
    await page.getByRole('button', { name: 'Save Category', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const category = name => page.getByText(name, { exact: true }).locator('xpath=ancestor::div[contains(@class,"group")]').first();
    await category('Browser Temporary Category').hover();
    await category('Browser Temporary Category').locator('button').last().click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await page.getByPlaceholder('e.g. Starters, Main Course').fill('Browser Renamed Category');
    await page.getByRole('button', { name: 'Save Category', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await category('Browser Renamed Category').hover();
    await category('Browser Renamed Category').locator('button').last().click();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await page.getByText('Browser Renamed Category', { exact: true }).waitFor({ state: 'hidden' });
    await go('tables');
    await page.getByRole('button', { name: 'Add table', exact: true }).click();
    await page.getByPlaceholder('e.g. T-1, Bar-2').fill('Browser Temporary');
    await page.getByRole('dialog').locator('select').selectOption('Ground Floor');
    await page.getByRole('button', { name: 'Save table', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const table = name => page.getByText(name, { exact: true }).locator('xpath=ancestor::div[contains(@class,"group")]').first();
    await table('Browser Temporary').getByTitle('Change status', { exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit table' }).click();
    await page.getByPlaceholder('e.g. T-1, Bar-2').fill('Browser Renamed Table');
    await page.getByRole('dialog').locator('input[type=number]').fill('2');
    await page.getByRole('button', { name: 'Save table', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    for (const status of ['Booked', 'Cleaning', 'Free']) {
      await table('Browser Renamed Table').getByTitle('Change status', { exact: true }).click();
      await page.getByRole('menuitem', { name: new RegExp(status) }).click();
      await table('Browser Renamed Table').getByText(status, { exact: true }).waitFor();
    }
    const record = await db.table.findFirst({ where: { name: 'Browser Renamed Table' } });
    assert.equal(record.capacity, 2);
    await page.getByRole('tab', { name: 'Floor map', exact: true }).click();
    const target = page.getByTitle('Click to view served orders for Browser Renamed Table', { exact: true });
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    const original = await db.table.findUnique({ where: { id: record.id } });
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 102, box.y + 30, { steps: 12 });
    await Promise.all([page.waitForResponse(r => r.url().endsWith(`/api/tables/${record.id}`) && r.request().method() === 'PATCH'), page.mouse.up()]);
    const moved = await db.table.findUnique({ where: { id: record.id } });
    assert.notEqual(moved.posX, original.posX);
    await page.reload({ waitUntil: 'commit' });
    await page.getByRole('tab', { name: 'Floor map', exact: true }).click();
    await page.getByTitle('Click to view served orders for Browser Renamed Table', { exact: true }).waitFor();
    assert.equal((await db.table.findUnique({ where: { id: record.id } })).posX, moved.posX);
    await page.getByTitle('Click to view served orders for Browser Renamed Table', { exact: true }).locator('xpath=../..').getByRole('button', { name: 'Tidy up', exact: true }).click();
    await page.getByRole('tab', { name: 'List', exact: true }).click();
    page.once('dialog', dialog => dialog.accept());
    await table('Browser Renamed Table').getByTitle('Delete table', { exact: true }).click();
    await page.getByText('Browser Renamed Table', { exact: true }).waitFor({ state: 'hidden' });
  });
  await check('restaurant tax, branding, automatic confirmation, kitchen station and section charge', async () => {
    await go('settings');
    await page.getByRole('textbox', { name: 'Restaurant name', exact: true }).fill('Browser Bistro');
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/settings') && r.request().method() === 'PATCH'), page.getByRole('textbox', { name: 'Restaurant name' }).press('Tab')]);
    await page.getByRole('spinbutton', { name: 'Default tax rate' }).fill('8');
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/settings') && r.request().method() === 'PATCH'), page.getByRole('spinbutton', { name: 'Default tax rate' }).press('Tab')]);
    await page.getByText('Send orders straight to the kitchen', { exact: true }).locator('xpath=../..').getByRole('switch').click();
    await page.getByPlaceholder('e.g. Juice Bar').fill('Browser Kitchen');
    await page.getByRole('button', { name: 'Add Station', exact: true }).click();
    await page.getByText('Browser Kitchen', { exact: true }).first().waitFor();
    await page.getByPlaceholder('e.g. Cover Charge').fill('Browser Service');
    await page.getByPlaceholder('50', { exact: true }).fill('10');
    await page.getByRole('button', { name: 'Add Charge', exact: true }).click();
    await page.getByText('Charge added', { exact: true }).waitFor();
    const settings = await (await fetch(`${base}/api/settings`)).json();
    assert.equal(settings.data.taxRate, 8);
    assert.equal(settings.data.autoConfirmOrders, true);
    assert.equal(settings.data.restaurantName, 'Browser Bistro');
  });
  await check('dine-in order, selected seats, tax and section-charge preview', async () => {
    await go('orders');
    await page.getByRole('button', { name: 'Add', exact: true }).first().click();
    await page.getByRole('button', { name: /Choose a table/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Browser T1/ }).click();
    await page.getByTitle('Seat 1 — click to assign to this customer', { exact: true }).click();
    await page.getByPlaceholder('Customer name (optional)').fill('Browser Family');
    await page.getByText('₹150.40', { exact: true }).first().waitFor();
    // One line of a dine-in bill can be packed as a parcel.
    await page.getByRole('button', { name: /^Pack .* as parcel$/ }).click();
    await page.getByRole('button', { name: /^Pack .* as parcel$/, pressed: true }).waitFor();
    const [response] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/orders') && r.request().method() === 'POST'), page.getByRole('button', { name: 'Send to kitchen', exact: true }).click()]);
    const order = (await response.json()).data;
    assert.equal(order.items[0].isParcel, true);
    assert.equal(order.type, 'DINE_IN');
    assert.equal(order.status, 'CONFIRMED');
    assert.equal(Number(order.totalAmount), 150.4);
    assert.deepEqual(order.seatNumbers, [1]);
  });
  await check('kitchen preparation and ready actions, then POS service handoff', async () => {
    await go('kds');
    await page.getByRole('button', { name: 'Start Browser Curry on order 1001', exact: true }).click();
    await page.getByRole('button', { name: 'Ready Browser Curry on order 1001', exact: true }).click();
    await page.getByRole('button', { name: 'Ready Browser Curry on order 1001', exact: true }).waitFor({ state: 'hidden' });
    // The Orders screen's Bills button opens the single Bills page.
    await go('orders');
    await page.locator('.page-content').getByRole('button', { name: /^Bills/ }).click();
    await page.waitForURL(web + '/bills', { waitUntil: 'commit' });
    const served = page.getByRole('article', { name: 'Bill 1001' });
    await served.getByRole('button', { name: 'Mark served', exact: true }).click();
    await served.getByText('Served', { exact: true }).waitFor();
    await served.getByRole('button', { name: 'Take payment', exact: true }).waitFor();
  });
  await check('payment requires explicit confirmation, table released, kitchen cleared, reports populated', async () => {
    await go('tables');
    await page.getByRole('button', { name: 'Open bill', exact: true }).click();
    await page.getByRole('button', { name: /Settle Browser Family/ }).click();
    assert.equal(await page.getByRole('button', { name: 'Confirm & settle', exact: true }).isEnabled(), false);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirm & settle', exact: true }).click();
    await page.getByText('Confirm payment received', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal((await db.table.findFirst({ where: { name: 'Browser T1' } })).status, 'AVAILABLE');
    await closeSettlementReceipt();
    await go('kds');
    await page.getByText('Nothing to cook right now', { exact: true }).waitFor();
    await go('reports');
    await page.getByText('Payments confirmed in the app, by method', { exact: true }).waitFor();
    assert.equal(await db.payment.count({ where: { status: 'COMPLETED' } }), 1);
    const methods = (await page.locator('.page-content').innerText()).match(/Payments received\s+Payments confirmed in the app, by method\s+Cash\s+(\d+)\s+UPI\s+(\d+)\s+Card\s+(\d+)/);
    assert.ok(methods, 'payment breakdown is shown');
    assert.equal(Number(methods[1]) + Number(methods[2]) + Number(methods[3]), 1);
  });
  await check('CSV import and reset protection for historical menu items', async () => {
    await go('settings');
    await page.locator('input[type=file]').setInputFiles({ name: 'browser.csv', mimeType: 'text/csv', buffer: Buffer.from('category,name,price,description,isveg,preparationtime\nBrowser Drinks,Browser Juice,50,"Fresh, cold",true,5\n') });
    await page.getByText(/1 dishes added/).waitFor();
    // Imported juice is made fresh, so it can be sold without recording cooking.
    await db.menuItem.updateMany({ where: { name: 'Browser Juice' }, data: { madeToOrder: true } });
    assert.equal(await db.menuItem.count(), 2);
    await page.getByRole('button', { name: 'Reset All Demo Menu Data', exact: true }).click();
    await page.getByRole('button', { name: /Confirm — Delete All Menu Data/ }).click();
    await page.getByText('Menu items have order history. Mark them unavailable instead.', { exact: true }).waitFor();
    assert.equal(await db.menuItem.count(), 2);
  });
  await check('historical receipt includes restaurant branding, correct tax, charges and print content', async () => {
    await go('tables');
    await page.getByRole('button', { name: 'Open bill', exact: true }).click();
    await page.getByRole('button', { name: /^Past/ }).click();
    await page.getByRole('button', { name: 'View Receipt', exact: true }).click();
    const receipt = page.getByRole('dialog');
    await receipt.getByText('Browser Bistro', { exact: true }).waitFor();
    await receipt.getByText('Tax (8%)', { exact: true }).waitFor();
    await receipt.getByText('Extra Charges', { exact: true }).waitFor();
    // Inspect the receipt queue payload without sending a physical print job.
    await page.route('**/api/printers/settings', route => route.fulfill({ json: { success: true, data: { receipt: 'Test receipt queue', kitchen: '' } } }));
    let printBody;
    await page.route('**/api/printers/print', route => { printBody = route.request().postDataJSON(); return route.fulfill({ json: { success: true, data: { queued: true } } }); });
    await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/printers/print')), receipt.getByRole('button', { name: 'Print', exact: true }).click()]);
    assert.equal(printBody.printer, 'Test receipt queue');
    assert.match(printBody.text, /Browser Bistro/);
    assert.match(printBody.text, /150\.40/);
    await page.unroute('**/api/printers/settings');
    await page.unroute('**/api/printers/print');
    await receipt.getByRole('button', { name: 'Close', exact: true }).click();
  });
  await check('staff creation, immediate refresh, and each role navigation', async () => {
    await go('staff');
    const roles = [['WAITER', '7392', 'orders', ['orders', 'bills', 'tables']], ['KITCHEN', '7393', 'kds', ['kds']], ['CASHIER', '7394', 'orders', ['orders', 'bills', 'tables']], ['MANAGER', '7395', 'dashboard', ['dashboard', 'orders', 'bills', 'tables', 'menu', 'inventory', 'customers', 'kds', 'staff', 'reports']]];
    for (const [role, pin, home, links] of roles) {
      await page.getByRole('button', { name: 'Add staff', exact: true }).click();
      await page.getByPlaceholder('e.g. John Doe').fill(`Browser ${role}`);
      await page.getByPlaceholder('john@restaurant.com').fill(`${role.toLowerCase()}@browser.example`);
      await page.getByRole('dialog').locator('select').selectOption(role);
      await page.getByPlaceholder('4-digit PIN').fill(pin);
      await page.getByRole('button', { name: 'Create Staff', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await page.getByText(`Browser ${role}`, { exact: true }).waitFor();
      const roleContext = await contextForRole();
      const rolePage = await roleContext.newPage();
      await pinLogin(rolePage, pin, home);
      assert.deepEqual(await rolePage.locator('aside a').evaluateAll(ns => ns.map(n => n.getAttribute('href').slice(1))), links);
      for (const route of ['settings', 'menu', 'reports', 'staff', 'dashboard', 'orders', 'tables', 'kds']) {
        await rolePage.goto(`${web}/${route}`, { waitUntil: 'commit' });
        await rolePage.waitForURL(`${web}/${links.includes(route) ? route : home}`, { waitUntil: 'commit' });
        await rolePage.locator('.page-content').waitFor();
      }
      await roleContext.close();
    }
  });
  await check('public kiosk uses daily prices, tax and section charges in real checkout', async () => {
    const adminPage = page;
    const publicContext = await contextForRole();
    page = await publicContext.newPage();
    try {
    await page.goto(`${web}/kiosk`, { waitUntil: 'commit' });
    const curry = page.getByText('Browser Curry', { exact: true }).locator('xpath=ancestor::div[contains(@class,"group")]').first();
    await curry.getByRole('button', { name: 'ADD', exact: true }).click();
    await page.getByRole('button', { name: 'View Tray & Checkout', exact: true }).click();
    await page.getByRole('button', { name: 'Table Browser T1', exact: true }).click();
    await page.getByPlaceholder('e.g. Alex').fill('Browser Kiosk Guest');
    await page.getByText('Section charges', { exact: true }).waitFor();
    const [response] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/kiosk/order') && r.request().method() === 'POST'), page.getByRole('button', { name: /Confirm & Send to Kitchen/ }).click()]);
    const order = (await response.json()).data;
    assert.equal(Number(order.totalAmount), 150.4);
    await page.getByText('Order Placed Successfully!', { exact: true }).waitFor();
    assert.match(await page.locator('body').innerText(), /150\.40/);
    } finally { await publicContext.close(); page = adminPage; }
  });
  await check('split-seat billing preserves balances and releases the table after mixed settlement', async () => {
    await page.goto(`${web}/tables`, { waitUntil: 'commit' });
    await page.getByRole('button', { name: 'Add table', exact: true }).click();
    await page.getByPlaceholder('e.g. T-1, Bar-2').fill('Browser T2');
    await page.getByRole('dialog').locator('input[type=number]').fill('4');
    await page.getByRole('dialog').locator('select').selectOption('Ground Floor');
    await page.getByRole('button', { name: 'Save table', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await go('orders');
    await page.getByRole('button', { name: 'Add', exact: true }).nth(0).click();
    await page.getByRole('button', { name: 'Add', exact: true }).last().click();
    await page.getByRole('button', { name: /Choose a table/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Browser T2/ }).click();
    await page.getByTitle('Seat 1 — click to assign to this customer', { exact: true }).click();
    await page.getByTitle('Seat 3 — click to assign to this customer', { exact: true }).click();
    await page.getByPlaceholder('Customer name (optional)').fill('Browser Split');
    await page.getByRole('button', { name: 'Send to kitchen', exact: true }).click();
    await page.getByText(/sent to the kitchen/).waitFor();
    // Adding to the same customer's bill survives switching order type and back.
    await page.getByRole('button', { name: 'Add', exact: true }).first().click();
    await page.getByRole('button', { name: /Choose a table/ }).click();
    await page.getByRole('dialog').getByRole('tab', { name: /^Busy tables/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Browser T2/ }).click();
    const bills = page.getByLabel('Customer bill');
    await bills.selectOption({ label: (await bills.locator('option', { hasText: 'Browser Split' }).textContent()).trim() });
    await page.getByText(/New items will join bill #/).waitFor();
    await page.getByRole('button', { name: 'Parcel', exact: true }).click();
    await page.getByRole('button', { name: 'Dine in', exact: true }).click();
    await page.getByText(/New items will join bill #/).waitFor();
    assert.match(await bills.locator('option:checked').textContent(), /Browser Split/);
    await page.getByTitle('Remove all dishes', { exact: true }).click();
    await go('tables');
    const openTable = async () => {
      await page.getByText('Browser T2', { exact: true }).locator('xpath=ancestor::div[contains(@class,"group")]').first().getByRole('button', { name: 'Open bill', exact: true }).click();
    };
    await openTable();
    await page.getByRole('checkbox', { name: 'Select seat 1 for payment', exact: true }).check();
    await page.getByRole('button', { name: /^Take payment for seats/ }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirm & settle', exact: true }).click();
    await page.getByText('Confirm payment received', { exact: true }).waitFor({ state: 'hidden' });
    const order = await db.order.findFirst({ where: { customerName: 'Browser Split' } });
    assert.deepEqual(order.seatNumbers, [3]);
    assert.equal((await db.table.findFirst({ where: { name: 'Browser T2' } })).status, 'OCCUPIED');
    await closeSettlementReceipt();
    await openTable();
    await page.getByRole('button', { name: /Settle Browser Split/ }).click();
    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Card', exact: true }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirm & settle', exact: true }).click();
    await page.getByText('Confirm payment received', { exact: true }).waitFor({ state: 'hidden' });
    const payment = await db.payment.findUnique({ where: { orderId: order.id } });
    assert.equal(Number(payment.amount), 194.4);
    assert.equal(payment.method, 'SPLIT');
    assert.equal((await db.table.findFirst({ where: { name: 'Browser T2' } })).status, 'AVAILABLE');
    await closeSettlementReceipt();
  });
  await check('dish photo upload and retrieval, unused dish deletion, historical dish guard', async () => {
    await page.goto(`${web}/menu`, { waitUntil: 'commit' });
    await page.getByPlaceholder('Search dishes').fill('Browser Juice');
    await page.getByTitle('Edit dish', { exact: true }).click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles({
      name: 'dish.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
    });
    await page.getByRole('dialog').getByAltText('preview').waitFor();
    await page.getByRole('button', { name: 'Save Dish', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByAltText('Browser Juice', { exact: true }).waitFor();
    assert.ok(await page.getByAltText('Browser Juice', { exact: true }).evaluate(img => img.complete && img.naturalWidth > 0));
    await page.getByRole('button', { name: 'Add dish', exact: true }).click();
    await page.getByPlaceholder('e.g. Truffle Mushroom Risotto').fill('Browser Unused');
    await page.getByPlaceholder('0.00', { exact: true }).fill('20');
    await page.getByRole('button', { name: 'Save Dish', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByPlaceholder('Search dishes').fill('Browser Unused');
    page.once('dialog', dialog => dialog.accept());
    await page.getByTitle('Delete dish', { exact: true }).click();
    await page.getByText('No items match your search', { exact: true }).waitFor();
    await page.getByPlaceholder('Search dishes').fill('Browser Curry');
    page.once('dialog', dialog => dialog.accept());
    await page.getByTitle('Delete dish', { exact: true }).click();
    await page.getByText(/Mark it unavailable/).waitFor();
    assert.equal(await db.menuItem.count(), 2);
  });
  await check('staff editing, PIN reset, deactivation and reactivation persist immediately', async () => {
    await go('staff');
    const card = () => page.getByText('Browser WAITER', { exact: true }).locator('xpath=ancestor::div[contains(@class,"group")]').first();
    await card().locator('button').last().click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await page.getByPlaceholder('Leave blank to keep current').fill('7396');
    await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const roleContext = await contextForRole();
    const rolePage = await roleContext.newPage();
    await pinLogin(rolePage, '7396', 'orders');
    await roleContext.close();
    await card().locator('button').last().click();
    await page.getByRole('menuitem', { name: 'Stop login', exact: true }).click();
    await card().getByText('Login stopped', { exact: true }).waitFor();
    await card().locator('button').last().click();
    await page.getByRole('menuitem', { name: 'Allow login', exact: true }).click();
    await card().getByText('Can log in', { exact: true }).waitFor();
  });
  await check('kitchen station editing, assignment, and deletion; section charge toggle and deletion', async () => {
    await go('settings');
    await page.getByRole('button', { name: 'Edit station Browser Kitchen', exact: true }).click();
    await page.getByPlaceholder('Station name', { exact: true }).fill('Browser Grill');
    await page.getByRole('button', { name: /^Save station / }).click();
    await page.getByText('Browser Grill', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'Edit station Browser Grill', exact: true }).locator('..').getByRole('button', { name: 'Items', exact: true }).click();
    const assignment = page.getByRole('checkbox', { name: 'Assign Browser Curry to Browser Grill', exact: true });
    await Promise.all([page.waitForResponse(r => r.url().includes('/api/menu/items/') && r.request().method() === 'PATCH'), assignment.click()]);
    await page.waitForFunction(() => document.querySelector('[aria-label="Assign Browser Curry to Browser Grill"]')?.getAttribute('aria-checked') === 'true');
    assert.equal((await db.menuItem.findFirst({ where: { name: 'Browser Curry' } })).kitchenStationId, (await db.kitchenStation.findFirst({ where: { name: 'Browser Grill' } })).id);
    const charge = page.getByText('Browser Service', { exact: true }).locator('xpath=../..');
    await charge.getByRole('button', { name: 'Active', exact: true }).click();
    await charge.getByRole('button', { name: 'Disabled', exact: true }).waitFor();
    await charge.getByRole('button', { name: 'Disabled', exact: true }).click();
    await charge.getByRole('button', { name: 'Active', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Delete charge Browser Service', exact: true }).click();
    await page.getByText('Browser Service', { exact: true }).waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Delete station Browser Grill', exact: true }).click();
    await page.getByRole('button', { name: 'Delete station Browser Grill', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(await db.kitchenStation.count({ where: { name: 'Browser Grill' } }), 0);
    assert.equal((await db.menuItem.findFirst({ where: { name: 'Browser Curry' } })).kitchenStationId, (await db.kitchenStation.findFirst({ where: { name: 'Main Kitchen' } })).id);
  });
  await check('report date filters, empty ranges and recorded payments', async () => {
    await go('reports');
    await page.locator('input[type=date]').first().fill('2020-01-01');
    await page.locator('input[type=date]').last().fill('2020-01-01');
    await page.waitForFunction(() => /Bills\s+0\s+Sales\s+₹0/.test(document.querySelector('.page-content').innerText));
    const paymentTotal = async () => {
      const found = (await page.locator('.page-content').innerText()).match(/Payments received\s+Payments confirmed in the app, by method\s+Cash\s+(\d+)\s+UPI\s+(\d+)\s+Card\s+(\d+)/);
      assert.ok(found, 'payment breakdown is shown');
      return Number(found[1]) + Number(found[2]) + Number(found[3]);
    };
    assert.equal(await paymentTotal(), 0);
    await page.reload({ waitUntil: 'commit' });
    await page.getByText('Payments confirmed in the app, by method', { exact: true }).waitFor();
    // Mixed-method legacy records are preserved but hidden from this breakdown.
    assert.equal(await paymentTotal(), 1);
  });
  await check('paired-device QR dialog generates a scannable invitation', async () => {
    await page.getByRole('button', { name: 'Manage paired devices', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Computer address', { exact: true }).fill('http://192.168.1.10:4010');
    await dialog.getByRole('button', { name: 'Generate pairing QR', exact: true }).click();
    await dialog.getByAltText('Scan to request device access').waitFor();
    assert.equal(await db.devicePairing.count(), 1);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  });
  await check('settings reject invalid server addresses and preserve the working connection', async () => {
    await go('settings');
    const input = page.getByPlaceholder('http://192.168.1.100:4000');
    await input.fill('javascript:bad');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Enter a server address such as http://192.168.1.10:4000', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('pos_server_url')), base);
    await input.fill(base);
  });
  await check('preparation-time preference and theme toggles update across navigation', async () => {
    const row = page.getByText('Show cooking time', { exact: true }).locator('xpath=../..');
    await row.getByRole('switch').click();
    await go('orders');
    await page.getByText('Browser Curry', { exact: true }).first().waitFor();
    assert.equal(await page.getByText(/Wait time:/).count(), 0);
    const before = await page.locator('html').getAttribute('data-theme');
    await page.locator('header').getByRole('button', { name: /Switch to .* mode/ }).click();
    assert.notEqual(await page.locator('html').getAttribute('data-theme'), before);
    await page.locator('aside').getByRole('button', { name: /Browser Admin Updated/ }).click();
    await page.getByRole('menuitem', { name: /mode/i }).click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), before);
  });
  await check('voiding an unpaid order updates the kitchen live, releases the table and removes its revenue', async () => {
    const observer = await context.newPage();
    await observer.goto(`${web}/kds`, { waitUntil: 'commit' });
    await observer.getByRole('button', { name: 'Start Browser Curry on order 1002', exact: true }).waitFor();
    await go('bills');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('article', { name: 'Bill 1002' }).getByTitle('Void order', { exact: true }).click();
    await page.getByRole('article', { name: 'Bill 1002' }).waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: 'Closed today' }).click();
    await page.getByRole('listitem').filter({ hasText: 'Bill #1002' }).getByText('Cancelled', { exact: true }).waitFor();
    await observer.getByText('Nothing to cook right now', { exact: true }).waitFor();
    await observer.close();
    assert.equal((await db.table.findFirst({ where: { name: 'Browser T1' } })).status, 'AVAILABLE');
    await go('dashboard');
    await page.getByText('₹345', { exact: true }).waitFor();
  });
  await check('repeat orders reject unavailable dishes and keep concurrent additions in the bill', async () => {
    const { createOrder, addItemsToOrder } = require('../dist/modules/order/order.service');
    const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@browser.example' } });
    const dish = await db.menuItem.findFirstOrThrow({ where: { name: 'Browser Curry' } });
    const item = { menuItemId: dish.id, quantity: 1 };
    const order = await createOrder({ type: 'TAKEAWAY', items: [item] }, admin.id);
    try {
      await db.menuItem.update({ where: { id: dish.id }, data: { isAvailable: false } });
      await assert.rejects(addItemsToOrder(order.id, [item]), /unavailable/i);
      assert.equal(await db.orderItem.count({ where: { orderId: order.id } }), 1);
      await db.menuItem.update({ where: { id: dish.id }, data: { isAvailable: true } });
      await Promise.all([addItemsToOrder(order.id, [item]), addItemsToOrder(order.id, [item])]);
      const updated = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
      assert.equal(updated.items.length, 3);
      assert.ok(updated.subtotal.equals(order.subtotal.mul(3)));
      assert.ok(updated.totalAmount.equals(updated.subtotal.add(updated.taxAmount).add(updated.extraCharges)));
    } finally {
      await db.menuItem.update({ where: { id: dish.id }, data: { isAvailable: dish.isAvailable } });
      await db.orderItem.deleteMany({ where: { orderId: order.id } });
      await db.order.delete({ where: { id: order.id } });
    }
  });
  await check('a dine-in bill with every dish packed goes out as a parcel without a table', async () => {
    await go('orders');
    await page.getByRole('button', { name: 'Dine in', exact: true }).click();
    await page.getByRole('button', { name: 'Add', exact: true }).first().click();
    await page.getByRole('button', { name: /^Pack .* as parcel$/ }).click();
    await page.getByText('All dishes are parcel, so no table is needed', { exact: true }).waitFor();
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/orders') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Send to kitchen', exact: true }).click(),
    ]);
    assert.equal(await page.getByRole('dialog', { name: 'Choose a table' }).count(), 0);
    const parcel = (await response.json()).data;
    assert.equal(parcel.type, 'TAKEAWAY');
    assert.equal(parcel.tableId, null);
  });
  await check('a dine-in customer can add a later parcel to the same bill from Bills', async () => {
    const { createOrder } = require('../dist/modules/order/order.service');
    const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@browser.example' } });
    const juice = await db.menuItem.findFirstOrThrow({ where: { name: 'Browser Juice' } });
    const table = await db.table.create({ data: { name: 'Browser Later Table', capacity: 2, floorSection: 'Ground Floor' } });
    const dineIn = await createOrder({ type: 'DINE_IN', tableId: table.id, customerName: 'Browser Later Parcel', items: [{ menuItemId: juice.id, quantity: 1 }] }, admin.id);
    await go('bills');
    await page.getByRole('article', { name: 'Bill ' + dineIn.orderNumber }).getByRole('button', { name: 'Add parcel items', exact: true }).click();
    await page.waitForURL(web + '/orders', { waitUntil: 'commit' });
    await page.getByText('New items will join bill #' + dineIn.orderNumber, { exact: false }).waitFor();
    assert.equal(await page.getByLabel('Pack the new dishes as parcel').isChecked(), true);
    await page.getByRole('button', { name: 'Add', exact: true }).first().click();
    await page.getByRole('button', { name: /^Pack .* as parcel$/, pressed: true }).waitFor();
    await page.getByRole('button', { name: 'Send to kitchen', exact: true }).click();
    await page.getByText(/joined bill|New items sent to kitchen on bill/).waitFor();
    const items = await db.orderItem.findMany({ where: { orderId: dineIn.id }, orderBy: { createdAt: 'asc' } });
    assert.equal(items.length, 2);
    assert.deepEqual(items.map(item => item.isParcel), [false, true]);
    assert.equal(await db.order.count({ where: { customerName: 'Browser Later Parcel' } }), 1);
  });
  await check('bills page lists open bills and settles them outside the table screen', async () => {
    const { createOrder } = require('../dist/modules/order/order.service');
    const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@browser.example' } });
    const juice = await db.menuItem.findFirstOrThrow({ where: { name: 'Browser Juice' } });
    const order = await createOrder({ type: 'TAKEAWAY', customerName: 'Browser Parcel', items: [{ menuItemId: juice.id, quantity: 2 }] }, admin.id);
    await go('bills');
    const bill = page.getByRole('article', { name: 'Bill ' + order.orderNumber });
    await bill.getByText('Browser Parcel', { exact: false }).waitFor();
    await page.getByLabel('Search bills').fill('Browser Parcel');
    assert.equal(await page.getByRole('article').count(), 1);
    await bill.getByRole('button', { name: 'Take payment', exact: true }).click();
    await page.getByLabel('Customer phone').fill('98765');
    await page.getByRole('checkbox').check();
    assert.equal(await page.getByRole('button', { name: 'Confirm & settle', exact: true }).isEnabled(), false);
    await page.getByLabel('Customer name').fill('Browser Walk-in');
    await page.getByLabel('Customer phone').fill('98765 00042');
    await page.getByLabel('Customer area').fill('Kochi');
    await page.getByRole('button', { name: 'Confirm & settle', exact: true }).click();
    await closeSettlementReceipt();
    const settled = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    assert.equal(settled.status, 'COMPLETED');
    assert.equal(settled.customerPhone, '9876500042');
    const walkIn = await db.customer.findUniqueOrThrow({ where: { phone: '9876500042' } });
    assert.equal(walkIn.name, 'Browser Walk-in');
    assert.equal(walkIn.location, 'Kochi');
    await bill.waitFor({ state: 'detached' });
    await page.getByLabel('Search bills').fill('Walk-in');
    await page.getByRole('tab', { name: 'Closed today' }).click();
    await page.getByText('Parcel · Bill #' + order.orderNumber, { exact: true }).waitFor();
  });
  await check('desktop and mobile page layouts avoid horizontal document overflow', async () => {
    for (const width of [390, 698, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ['dashboard', 'orders', 'tables', 'menu', 'kds', 'staff', 'reports', 'settings', 'inventory', 'customers', 'bills']) {
        await page.goto(`${web}/${route}`, { waitUntil: 'commit' });
        await page.locator('.page-content').waitFor();
        if (route === 'menu') {
          const categories = page.getByRole('heading', { name: 'Dish groups', exact: true }).locator('../..');
          await categories.waitFor();
          assert.equal(await categories.evaluate(el => getComputedStyle(el).position), width >= 1024 ? 'sticky' : 'static');
        }
        const dimensions = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
        assert.ok(dimensions.document <= dimensions.viewport + 1, `${route} overflows at ${width}px`);
        if (route === 'dashboard' && width >= 1024) {
          await page.getByRole('heading', { name: 'Today', exact: true }).waitFor();
          const fits = await page.locator('.page-content').evaluate(el => el.scrollHeight <= el.clientHeight + 1);
          assert.ok(fits, `dashboard needs page scrolling at ${width}px`);
        }
        await page.screenshot({ path: path.join(output, `${route}-${width}.png`) });
      }
    }
  });
  await check('ingredient usage, prepared stock, confirmed returns, and the live meal menu', async () => {
    const { randomUUID } = require('node:crypto');
    const { activeMeal } = require('../dist/modules/menu/stock.service');
    const { signAccessToken } = require('../dist/lib/jwt');
    const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@browser.example' } });
    const dish = await db.menuItem.findFirstOrThrow({ where: { name: 'Browser Curry' } });
    const juice = await db.menuItem.findFirstOrThrow({ where: { name: 'Browser Juice' } });
    const token = signAccessToken({ userId: admin.id, email: admin.email, role: admin.role });
    const call = (url, method, data) => page.request.fetch(base + url, {
      method, data, headers: { Authorization: 'Bearer ' + token },
    });

    await go('inventory');
    const inventory = page.locator('main');
    const riceRow = inventory.getByRole('listitem', { name: 'Browser Rice' });
    await inventory.getByRole('button', { name: 'Add ingredient', exact: true }).click();
    await inventory.getByLabel('Ingredient name').fill('Browser Rice');
    await inventory.getByLabel('Stock unit').fill('kg');
    await inventory.getByLabel('Opening quantity').fill('10');
    await inventory.getByRole('button', { name: 'Save', exact: true }).click();
    await riceRow.getByText('10 kg').first().waitFor();
    await inventory.getByLabel('Search ingredients').fill('nothing like this');
    await inventory.getByText('Nothing matches. Try another search or filter.').waitFor();
    await inventory.getByLabel('Search ingredients').fill('');
    await inventory.getByRole('tab', { name: 'Food cooked' }).click();
    // Pick the dish from searchable tiles, set its unit, save a usual batch, record it.
    await inventory.getByRole('button', { name: 'Record what was cooked' }).click();
    await inventory.getByRole('group', { name: 'Cooked for' }).getByRole('button', { name: 'All dishes' }).click();
    await inventory.getByLabel('Find dish').fill('Browser Curry');
    await inventory.getByRole('button', { name: /^Browser Curry/ }).click();
    await inventory.getByRole('button', { name: 'Pieces', exact: true }).click();
    await page.getByText('Browser Curry counted in pieces').waitFor();
    await inventory.getByLabel('Portions made').fill('3');
    await inventory.getByLabel('Add ingredient used').fill('rice');
    await inventory.getByRole('button', { name: /^Browser Rice 10 kg/ }).click();
    await inventory.getByLabel('Browser Rice used').fill('6');
    await inventory.getByRole('button', { name: 'Save as usual batch' }).click();
    await page.getByText('Usual batch saved for Browser Curry').waitFor();
    await inventory.getByRole('button', { name: 'Change dish' }).click();
    await inventory.getByLabel('Find dish').fill('Browser Curry');
    await inventory.getByRole('button', { name: /^Browser Curry.*Usually 3 pieces/ }).click();
    assert.equal(await inventory.getByLabel('Portions made').inputValue(), '3');
    assert.equal(await inventory.getByLabel('Browser Rice used').inputValue(), '6');
    await inventory.getByRole('button', { name: 'Record cooking', exact: true }).click();
    await inventory.getByText('Used 6 kg Browser Rice', { exact: true }).waitFor();
    await inventory.getByRole('row', { name: /Browser Curry pieces 3 0 3/ }).waitFor();
    await inventory.getByRole('tab', { name: /Kitchen stock/ }).click();
    await riceRow.getByText('4 kg').first().waitFor();
    // Tapping an ingredient shows where it went and lets you update it.
    await riceRow.getByRole('button', { name: 'Open Browser Rice' }).click();
    const riceDialog = page.getByRole('dialog', { name: 'Browser Rice' });
    await riceDialog.getByText('Used in (last 30 days)', { exact: true }).waitFor();
    await riceDialog.getByText('Browser Curry', { exact: true }).waitFor();
    await riceDialog.getByText('Cooked 3 × Browser Curry', { exact: true }).waitFor();
    await riceDialog.getByLabel('Browser Rice quantity in kg').fill('1');
    await riceDialog.getByRole('button', { name: 'Save', exact: true }).first().click();
    await riceDialog.getByText('+1 kg', { exact: true }).waitFor();
    await riceDialog.getByRole('button', { name: 'Wasted', exact: true }).click();
    await riceDialog.getByLabel('Browser Rice quantity in kg').fill('1');
    await riceDialog.getByRole('button', { name: 'Save', exact: true }).first().click();
    await riceDialog.getByText('-1 kg', { exact: true }).waitFor();
    await riceDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await riceRow.getByText('4 kg').first().waitFor();
    await inventory.getByRole('button', { name: /^Used today/ }).click();
    await riceRow.waitFor();
    await inventory.getByRole('button', { name: /^All/ }).click();

    const batches = '/api/inventory/dishes/' + dish.id + '/batches';
    const batch = { id: randomUUID(), portions: 1 };
    assert.equal((await call(batches, 'POST', { id: randomUUID(), portions: 3 })).status(), 400);
    assert.equal((await call(batches, 'POST', batch)).status(), 201);
    assert.equal((await call(batches, 'POST', batch)).status(), 201);
    const rice = await db.ingredient.findUniqueOrThrow({ where: { name: 'Browser Rice' } });
    assert.equal(Number(rice.quantity), 2);
    const stock = '/api/inventory/ingredients/' + rice.id + '/stock';
    assert.equal((await call(stock, 'POST', { reason: 'WASTE', quantity: 5 })).status(), 400);
    assert.equal((await call(stock, 'POST', { reason: 'WASTE', quantity: 0.5, note: 'spilled' })).status(), 200);
    assert.equal((await call(stock, 'POST', { reason: 'CORRECTION', quantity: 2 })).status(), 200);
    assert.equal(Number((await db.ingredient.findUniqueOrThrow({ where: { id: rice.id } })).quantity), 2);
    const moves = await db.stockMovement.findMany({ where: { ingredientId: rice.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(moves.map(move => [move.reason, Number(move.change), Number(move.balance)]),
      [['PURCHASE', 10, 10], ['COOKED', -6, 4], ['PURCHASE', 1, 5], ['WASTE', -1, 4], ['COOKED', -2, 2], ['WASTE', -0.5, 1.5], ['CORRECTION', 0.5, 2]]);
    const payload = { type: 'TAKEAWAY', items: [{ menuItemId: dish.id, quantity: 4 }] };
    const sales = await Promise.all([call('/api/orders', 'POST', payload), call('/api/orders', 'POST', payload)]);
    assert.deepEqual(sales.map(response => response.status()).sort(), [201, 400]);
    const sold = (await sales.find(response => response.status() === 201).json()).data;
    const orderLine = sold.items[0].id;
    assert.equal((await call('/api/inventory/returns/' + orderLine, 'POST', { confirmed: true })).status(), 400);
    const getPortions = async () => (await db.menuItem.findUniqueOrThrow({ where: { id: dish.id } })).portions;
    assert.equal(await getPortions(), 0);
    assert.equal((await call('/api/orders/' + sold.id + '/void', 'POST', {})).status(), 200);
    assert.equal(await getPortions(), 0);
    assert.equal((await call('/api/inventory/returns/' + orderLine, 'POST', { confirmed: false })).status(), 400);
    await page.reload();
    await inventory.getByRole('tab', { name: 'Food cooked' }).click();
    const cancelled = inventory.getByText('Bill #' + sold.orderNumber, { exact: false }).locator('..');
    await cancelled.getByRole('button', { name: 'Return to stock' }).click();
    await cancelled.getByRole('button', { name: 'Confirm all portions are sellable' }).click();
    await cancelled.waitFor({ state: 'detached' });
    assert.equal((await call('/api/inventory/returns/' + orderLine, 'POST', { confirmed: true })).status(), 200);
    assert.equal(await getPortions(), 4);

    const schedule = { timezone: 'Asia/Kolkata', starts: [360, 690, 960, 1140] };
    assert.equal(activeMeal(schedule, new Date('2026-11-26T00:29:59Z')), 'Dinner');
    assert.equal(activeMeal(schedule, new Date('2026-11-26T00:30:00Z')), 'Breakfast');
    assert.equal(activeMeal(schedule, new Date('2026-11-26T06:00:00Z')), 'Lunch');
    assert.equal(activeMeal(schedule, new Date('2026-11-26T10:30:00Z')), 'Tea & Snacks');
    assert.equal(activeMeal(schedule, new Date('2026-11-26T13:30:00Z')), 'Dinner');
    const meal = activeMeal(schedule);
    assert.equal((await call('/api/inventory/schedule', 'PATCH', schedule)).status(), 200);
    const otherMeal = meal === 'Breakfast' ? 'Dinner' : 'Breakfast';
    assert.equal((await call('/api/inventory/dishes/' + juice.id, 'PATCH', { mealPeriods: [otherMeal] })).status(), 200);
    assert.equal((await call('/api/orders', 'POST', {
      type: 'TAKEAWAY', items: [{ menuItemId: juice.id, quantity: 1 }],
    })).status(), 400);
    await go('menu');
    await page.getByRole('link', { name: 'Current menu', exact: true }).click();
    await page.getByRole('heading', { name: meal + ' menu' }).waitFor();
    await page.getByRole('heading', { name: 'Browser Curry', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Browser Juice', exact: true }).count(), 0);

    // A dish cooked in batches is hidden and refused until cooking is recorded.
    const thali = await db.menuItem.create({ data: { name: 'Browser Thali', price: 90, categoryId: dish.categoryId, madeToOrder: false } });
    const orderable = async () => (await (await call('/api/menu/items?current=true', 'GET')).json()).data.map(item => item.name);
    assert.ok(!(await orderable()).includes('Browser Thali'));
    const uncooked = await call('/api/orders', 'POST', { type: 'TAKEAWAY', items: [{ menuItemId: thali.id, quantity: 1 }] });
    assert.equal(uncooked.status(), 400);
    assert.match((await uncooked.json()).message, /not cooked yet/);
    assert.equal((await call('/api/inventory/dishes/' + thali.id + '/batches', 'POST', { id: randomUUID(), portions: 2 })).status(), 201);
    assert.ok((await orderable()).includes('Browser Thali'));
    await go('orders');
    await page.getByText('Only 2 plates left', { exact: true }).waitFor();
    await page.getByRole('status', { name: 'Meal now' }).getByText(/running low/).waitFor();
    await page.getByRole('status', { name: 'Meal now' }).getByRole('button', { name: 'See food left', exact: true }).click();
    const foodLeft = page.getByRole('dialog', { name: 'Food left now' });
    await foodLeft.getByRole('listitem').filter({ hasText: 'Browser Thali' }).getByText('2 plates left', { exact: true }).waitFor();
    await foodLeft.getByRole('button', { name: 'Close', exact: true }).click();
    const mealNow = (await (await call('/api/menu/meal-now', 'GET')).json()).data;
    assert.equal(mealNow.meal, activeMeal(schedule));
    assert.ok(mealNow.minutesLeft > 0 && mealNow.minutesLeft <= 1440);
    assert.equal((await call('/api/orders', 'POST', { type: 'TAKEAWAY', items: [{ menuItemId: thali.id, quantity: 2 }] })).status(), 201);
    assert.equal((await call('/api/orders', 'POST', { type: 'TAKEAWAY', items: [{ menuItemId: thali.id, quantity: 1 }] })).status(), 400);

    // Food cooked for another meal is offered as "left from earlier" until it is too old.
    const idli = await db.menuItem.create({ data: { name: 'Browser Idli', price: 40, categoryId: dish.categoryId, mealPeriods: [otherMeal] } });
    assert.equal((await call('/api/inventory/dishes/' + idli.id + '/batches', 'POST', { id: randomUUID(), portions: 3 })).status(), 201);
    const sectionOf = async name => (await (await call('/api/menu/items?current=true', 'GET')).json()).data.find(item => item.name === name)?.section;
    assert.equal(await sectionOf('Browser Idli'), 'LEFTOVER');
    assert.equal(await sectionOf('Browser Thali'), 'READY');
    await go('orders');
    await page.getByRole('region', { name: 'Left from earlier' }).getByText('Browser Idli', { exact: true }).waitFor();
    await db.productionBatch.updateMany({ where: { menuItemId: idli.id }, data: { createdAt: new Date(Date.now() - 7 * 3600000) } });
    assert.equal(await sectionOf('Browser Idli'), undefined);
    const stale = await call('/api/orders', 'POST', { type: 'TAKEAWAY', items: [{ menuItemId: idli.id, quantity: 1 }] });
    assert.equal(stale.status(), 400);
    assert.match((await stale.json()).message, /more than 6 hours ago/);

    // Leftover offers, saved customers and insights.
    const leftovers = (await (await call('/api/inventory/leftovers', 'GET')).json()).data;
    assert.ok(leftovers.dishes.some(item => item.id === dish.id && item.portions === 4));
    const offer = '/api/inventory/dishes/' + dish.id + '/offer';
    assert.equal((await call(offer, 'POST', { price: 500 })).status(), 400);
    assert.equal((await call(offer, 'POST', { price: 100 })).status(), 200);
    await page.goto(web + '/inventory?tab=offers', { waitUntil: 'commit' });
    await page.getByRole('button', { name: 'End offer', exact: true }).waitFor();
    assert.match(await page.getByLabel('Offer message').inputValue(), /\*Browser Curry\* now just \*₹100\* ~₹120~/);
    assert.doesNotMatch(await page.getByLabel('Offer message').inputValue(), /left/);
    await page.getByRole('button', { name: 'Flash deal', exact: true }).click();
    assert.match(await page.getByLabel('Offer message').inputValue(), /Browser Curry @ \*₹100\* \(save ₹20\)/);
    // WhatsApp sending only opens within the hour before the next meal.
    assert.equal(await page.getByRole('button', { name: 'Send on WhatsApp' }).isDisabled(), leftovers.minutesLeft > 60);
    const regular = { type: 'TAKEAWAY', customerName: 'Browser Regular', customerPhone: '9876500001', items: [{ menuItemId: dish.id, quantity: 1 }] };
    assert.equal((await call('/api/orders', 'POST', { ...regular, customerPhone: '12' })).status(), 400);
    const first = await call('/api/orders', 'POST', regular);
    assert.equal(first.status(), 201);
    assert.equal(Number((await first.json()).data.items[0].unitPrice), 100);
    assert.equal((await call('/api/orders', 'POST', regular)).status(), 201);
    const customers = (await (await call('/api/customers', 'GET')).json()).data.customers;
    assert.equal(customers.find(person => person.phone === '9876500001').visits, 2);
    const insights = (await (await call('/api/customers/insights?days=7', 'GET')).json()).data;
    assert.equal(insights.topCustomers[0].phone, '9876500001');
    assert.ok(insights.repeatCustomers >= 1);
    assert.ok(insights.topDishes.some(item => item.name === 'Browser Curry'));
    assert.ok(insights.meals.length >= 1);
    await go('customers');
    await page.getByRole('cell', { name: 'Browser Regular', exact: true }).waitFor();
    const firstRow = page.getByRole('row').nth(1);
    await firstRow.getByRole('cell', { name: 'Browser Regular', exact: true }).waitFor();
    await firstRow.getByRole('cell', { name: '2', exact: true }).waitFor();
    await go('reports');
    await page.getByText('Bills by meal', { exact: true }).waitFor();
    await page.getByText(/\d+ bills · ₹/).first().waitFor();
    assert.equal((await call(offer, 'POST', { price: null })).status(), 200);
    assert.equal((await db.menuItem.findUniqueOrThrow({ where: { id: dish.id } })).offerPrice, null);
  });
  await check('password validation, password change, logout, mobile keypad, and email re-login', async () => {
    await go('settings');
    await page.locator('input[type=password]').first().fill('BrowserTest123!');
    await page.getByPlaceholder('Min 6 characters', { exact: true }).fill('BrowserChanged123!');
    await page.getByPlaceholder('Re-type password', { exact: true }).fill('Mismatch123!');
    await page.getByRole('button', { name: 'Change Password', exact: true }).click();
    await page.getByText('Passwords do not match', { exact: true }).waitFor();
    await page.getByPlaceholder('Re-type password', { exact: true }).fill('BrowserChanged123!');
    await page.getByRole('button', { name: 'Change Password', exact: true }).click();
    await page.getByText('Password changed successfully', { exact: true }).waitFor();
    await page.locator('aside').getByRole('button', { name: /Browser Admin Updated/ }).click();
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click();
    await page.waitForURL(`${web}/login`, { waitUntil: 'commit' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Authorize Terminal', exact: true }).waitFor();
    const keypad = await page.getByRole('button', { name: 'Authorize Terminal', exact: true }).boundingBox();
    assert.ok(keypad.y + keypad.height <= 844, 'PIN keypad is clipped');
    await page.screenshot({ path: path.join(output, 'login-390.png') });
    await page.getByRole('button', { name: 'Connect to restaurant', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const input = await dialog.locator('input').first().boundingBox();
    const scan = await dialog.getByRole('button', { name: 'Scan restaurant QR', exact: true }).boundingBox();
    assert.ok(scan.y >= input.y + input.height + 12, 'Pairing button touches input');
    await page.screenshot({ path: path.join(output, 'connection-390.png') });
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('tab', { name: 'Email & Password', exact: true }).click();
    await page.getByPlaceholder('admin@restaurant.com').fill('admin@browser.example');
    await page.locator('input[type=password]').fill('BrowserChanged123!');
    await page.getByRole('button', { name: 'Sign In to Terminal', exact: true }).click();
    await page.waitForURL(`${web}/dashboard`, { waitUntil: 'commit' });
  });
  assert.deepEqual(pageErrors, [], 'Browser runtime errors');
}
main().catch(async err => {
  console.error(err);
  process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
}).finally(async () => {
  await browser?.close();
  if (server) server.close();
  if (!/^browser_test_\d+$/.test(schema)) throw Error('Invalid test schema');
  await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db.$disconnect();
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ passed, pageErrors, exitCode: process.exitCode || 0 }, null, 2));
  console.log(`${passed.length} browser test groups passed. Artifacts: ${output}`);
  process.exit(process.exitCode || 0);
});
