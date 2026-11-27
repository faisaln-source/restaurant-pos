// Real service + PostgreSQL regression checks, isolated from restaurant data.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const schema = `main_kitchen_test_${Date.now()}`;
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('schema', schema);
process.env.DATABASE_URL = url.toString();
process.env.NODE_ENV = 'test';
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
let serviceDb;
(async () => {
  try {
    const migration = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, encoding: 'utf8' });
    assert.equal(migration.status, 0, migration.stderr);
    require('tsx/cjs');
    const menu = require('../src/modules/menu/menu.service.ts');
    const stations = require('../src/modules/kitchen-station/kitchen-station.service.ts');
    const { createMenuItemSchema } = require('../src/modules/menu/menu.schema.ts');
    serviceDb = require('../src/lib/prisma.ts').default;
    // Also exercise recovery when an old installation has no default station.
    await db.kitchenStation.deleteMany();
    const category = await db.category.create({ data: { name: 'Regression menu' } });
    const input = extra => createMenuItemSchema.parse({ name: 'Regression dish', price: 100, categoryId: category.id, ...extra });
    const defaults = await Promise.all([{}, { kitchenStationId: null }, { kitchenStationId: '' }].map(extra => menu.createMenuItem(input(extra))));
    const main = await db.kitchenStation.findFirst({ where: { name: 'Main Kitchen' } });
    assert.ok(main?.isActive);
    assert.equal(await db.kitchenStation.count({ where: { name: 'Main Kitchen' } }), 1);
    assert.ok(defaults.every(item => item.kitchenStationId === main.id));
    const grill = await stations.createKitchenStation({ name: 'Grill', color: '#ff0000', displayOrder: 1, isActive: true });
    const custom = await menu.createMenuItem(input({ kitchenStationId: grill.id }));
    assert.equal(custom.kitchenStationId, grill.id);
    assert.equal((await menu.updateMenuItem(custom.id, { name: 'Renamed dish' })).kitchenStationId, grill.id);
    assert.equal((await menu.updateMenuItem(custom.id, { kitchenStationId: null })).kitchenStationId, main.id);
    await menu.updateMenuItem(custom.id, { kitchenStationId: grill.id });
    const legacy = await db.menuItem.create({ data: { categoryId: category.id, name: 'Previously unassigned', price: 50 } });
    const sql = fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261116000000_default_main_kitchen/migration.sql'), 'utf8');
    await db.$executeRawUnsafe(sql);
    assert.equal((await db.menuItem.findUnique({ where: { id: legacy.id } })).kitchenStationId, main.id);
    assert.equal((await db.menuItem.findUnique({ where: { id: custom.id } })).kitchenStationId, grill.id);
    await menu.bulkImportMenu([{ category: category.name, name: 'Imported dish', price: 75 }]);
    assert.equal((await db.menuItem.findFirst({ where: { name: 'Imported dish' } })).kitchenStationId, main.id);
    await assert.rejects(() => stations.deleteKitchenStation(main.id));
    await assert.rejects(() => stations.updateKitchenStation(main.id, { isActive: false }));
    await assert.rejects(() => stations.updateKitchenStation(main.id, { name: 'Something else' }));
    await assert.rejects(() => menu.createMenuItem(input({ kitchenStationId: 'missing-station' })));
    const user = await db.user.create({ data: { name: 'Test staff', email: 'main-kitchen-test@example.test', passwordHash: 'not-a-login', role: 'WAITER' } });
    await db.order.create({ data: { orderNumber: 1, userId: user.id, status: 'CONFIRMED', items: { create: [{ menuItemId: defaults[0].id, quantity: 1, unitPrice: 100, totalPrice: 100 }, { menuItemId: custom.id, quantity: 1, unitPrice: 100, totalPrice: 100 }] } } });
    const mainOrders = await stations.getOrdersForStation(main.id);
    assert.equal(mainOrders.length, 1);
    assert.equal(mainOrders[0].items.length, 1);
    assert.equal(mainOrders[0].items[0].menuItemId, defaults[0].id);
    assert.equal((await stations.getOrdersForStation(grill.id))[0].items[0].menuItemId, custom.id);
    await stations.deleteKitchenStation(grill.id);
    assert.equal((await db.menuItem.findUnique({ where: { id: custom.id } })).kitchenStationId, main.id);
    assert.equal(await db.menuItem.count({ where: { kitchenStationId: null } }), 0);
    console.log('PASS: concurrent defaults, explicit station override/preservation, null update fallback, legacy migration, CSV import, protected default, station deletion reassignment and real station order routing');
  } finally {
    if (serviceDb) await serviceDb.$disconnect();
    if (!/^main_kitchen_test_\d+$/.test(schema)) throw new Error('Unsafe test schema name');
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.$disconnect();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
