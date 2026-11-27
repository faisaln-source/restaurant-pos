const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');
const { randomBytes } = require('node:crypto');
const { Prisma, PrismaClient } = require('@prisma/client');

process.chdir(path.resolve(__dirname, '..'));
require('dotenv').config();

const schema = 'copper_leaf_demo';
const db = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(db.hostname)) {
  throw new Error('Use a local PostgreSQL server for the demo.');
}
db.searchParams.set('schema', schema);
process.env.DATABASE_URL = db.toString();

const output = path.resolve('../../output/demo');
const archive = path.join(output, 'copper-leaf-demo.dump');
const bin = 'D:/POSTGRE/bin';
const pgEnv = {
  ...process.env,
  PGHOST: db.hostname,
  PGPORT: db.port || '5432',
  PGUSER: decodeURIComponent(db.username),
  PGPASSWORD: decodeURIComponent(db.password),
  PGDATABASE: decodeURIComponent(db.pathname.slice(1)),
};

function run(executable, args, env = process.env) {
  const result = spawnSync(executable, args, { env, stdio: 'inherit' });
  if (result.status !== 0) throw result.error || new Error(path.basename(executable) + ' failed');
}

const menu = [
  ['Starters', 'Main Kitchen', [
    ['Paneer Tikka', 245, true], ['Crispy Corn', 175, true], ['Chicken 65', 265, false],
  ]],
  ['Mains', 'Main Kitchen', [
    ['Butter Chicken', 365, false], ['Dal Makhani', 245, true], ['Kadai Paneer', 295, true],
    ['Chicken Dum Biryani', 325, false], ['Veg Pulao', 195, true],
  ]],
  ['Breads', 'Main Kitchen', [
    ['Garlic Naan', 65, true], ['Tandoori Roti', 35, true],
  ]],
  ['Drinks', 'Beverage Counter', [
    ['Mango Lassi', 125, true], ['Fresh Lime Soda', 95, true], ['Masala Chai', 65, true],
  ]],
  ['Desserts', 'Beverage Counter', [
    ['Gulab Jamun', 115, true], ['Kesar Kulfi', 135, true],
  ]],
];

function menuPhoto(name) {
  return '/uploads/menu/' + name.toLowerCase().replaceAll(' ', '-') + '.jpg';
}

async function attachPhotos(prisma) {
  await prisma.$transaction(async tx => {
    for (const [category, , dishes] of menu) {
      for (const [name] of dishes) {
        const imageUrl = menuPhoto(name);
        if (!fs.existsSync(path.join(output, '.' + imageUrl))) {
          throw new Error('Missing demo photo for ' + name);
        }
        const updated = await tx.menuItem.updateMany({
          where: { name, category: { name: category } },
          data: { imageUrl },
        });
        if (updated.count !== 1) throw new Error('Expected one demo menu item for ' + name);
      }
    }
  });
}

async function seed(prisma) {
  if (await prisma.restaurantSetting.findUnique({ where: { id: 'restaurant' } })) {
    throw new Error('Demo already exists. Use export to preserve its current records.');
  }

  const passwordHash = await bcrypt.hash('CopperLeafDemo2026!', 12);
  await prisma.$transaction(async tx => {
    await tx.restaurantSetting.create({ data: { restaurantName: 'Copper Leaf Bistro (Demo)', taxRate: 5 } });
    const staff = [];
    for (const [name, role, pin] of [
      ['Demo Admin', 'ADMIN', '7401'], ['Demo Cashier', 'CASHIER', '7402'],
      ['Demo Waiter', 'WAITER', '7403'], ['Demo Cook', 'KITCHEN', '7404'],
    ]) {
      staff.push(await tx.user.create({ data: {
        name, role, email: role.toLowerCase() + '@copper-leaf.example',
        passwordHash, pin: await bcrypt.hash(pin, 12),
      } }));
    }

    const stations = {};
    for (const [displayOrder, name] of ['Main Kitchen', 'Beverage Counter'].entries()) {
      const existing = await tx.kitchenStation.findFirst({ where: { name } });
      stations[name] = existing || await tx.kitchenStation.create({ data: { name, displayOrder } });
    }
    const groups = [];
    for (const [displayOrder, [name, station, dishes]] of menu.entries()) {
      const category = await tx.category.create({ data: { name, displayOrder: displayOrder + 1 } });
      groups.push(await Promise.all(dishes.map(([dish, price, isVeg], index) =>
        tx.menuItem.create({ data: {
          name: dish, price, isVeg, categoryId: category.id, imageUrl: menuPhoto(dish),
          kitchenStationId: stations[station].id, displayOrder: index,
        } })
      )));
    }
    const tables = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      tx.table.create({ data: {
        name: (i < 6 ? 'Dining ' : 'Patio ') + (i < 6 ? i + 1 : i - 5),
        floorSection: i < 6 ? 'Dining Room' : 'Patio',
        capacity: [2, 4, 4, 6, 4, 8, 2, 4, 4, 6][i],
        posX: 48 + (i % 3) * 176, posY: 48 + (i < 3 || (i >= 6 && i < 9) ? 0 : 120),
        status: i < 3 ? 'OCCUPIED' : 'AVAILABLE',
      } })
    ));

    async function order(number, createdAt, table, status, lines, method, guest) {
      const settled = Boolean(method);
      const items = lines.map(([dish, quantity, seatNumber]) => ({
        menuItemId: dish.id, quantity, unitPrice: dish.price,
        totalPrice: dish.price.mul(quantity), seatNumber,
        status: settled ? 'SERVED' : status === 'CONFIRMED' ? 'PENDING' : status,
        isPaid: settled, paidAt: settled ? createdAt : null, createdAt,
      }));
      const subtotal = items.reduce((sum, item) => sum.add(item.totalPrice), new Prisma.Decimal(0));
      const taxAmount = subtotal.mul(0.05).toDecimalPlaces(2);
      const totalAmount = subtotal.add(taxAmount);
      await tx.order.create({ data: {
        orderNumber: number, userId: staff[table ? 2 : 1].id, tableId: table?.id,
        type: table ? 'DINE_IN' : 'TAKEAWAY', status, customerName: guest, createdAt,
        seatNumbers: lines.map(line => line[2]).filter(Boolean),
        subtotal, taxAmount, totalAmount, items: { create: items },
        payment: settled ? { create: { method, amount: totalAmount, status: 'COMPLETED', createdAt } } : undefined,
      } });
    }

    const now = Date.now();
    let number = 1001;
    for (let day = 13; day >= 0; day--) {
      for (let i = 0; i < 4; i++) {
        const variant = day + i;
        const date = new Date(now - (day * 1440 + 8 + 8 * (3 - i)) * 60000);
        await order(number++, date, i === 3 ? undefined : tables[variant % tables.length],
          'COMPLETED', [
            [groups[0][variant % 3], 1], [groups[1][(day * 2 + i) % 5], 1 + (variant % 2)],
            [groups[2][i % 2], 2], [groups[3][(day + i * 2) % 3], 1],
          ], ['UPI', 'CASH', 'CARD', 'UPI'][i]);
      }
    }
    await order(number++, new Date(now - 3 * 60000), tables[0], 'CONFIRMED', [
      [groups[0][0], 1, 1], [groups[3][0], 1, 2],
    ], undefined, 'Window Party');
    await order(number++, new Date(now - 8 * 60000), tables[1], 'PREPARING', [
      [groups[1][0], 2], [groups[2][0], 3],
    ], undefined, 'Dining Party');
    await order(number, new Date(now - 15 * 60000), tables[2], 'READY', [
      [groups[1][3], 2], [groups[4][1], 2],
    ], undefined, 'Lunch Party');
  }, { timeout: 30000 });
}

async function main() {
  const action = process.argv[2];
  if (!['seed', 'export', 'photos', 'api'].includes(action)) {
    throw new Error('Choose seed, export, photos, or api.');
  }
  if (action === 'api') {
    run(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      ...process.env, PORT: '4100', CORS_ORIGIN: 'http://127.0.0.1:5174',
      JWT_SECRET: randomBytes(32).toString('hex'),
      JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
      RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '',
      UPLOADS_DIR: path.join(output, 'uploads'),
    });
    return;
  }

  const prisma = new PrismaClient();
  try {
    if (action === 'seed') {
      run(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
      await seed(prisma);
    }
    if (action === 'photos') await attachPhotos(prisma);
    const [menuItems, tables, orders, settlements] = await Promise.all([
      prisma.menuItem.count(), prisma.table.count(), prisma.order.count(), prisma.payment.count(),
    ]);
    console.log({ menuItems, tables, orders, settlements });
    fs.mkdirSync(output, { recursive: true });
    run(path.join(bin, 'pg_dump.exe'), [
      '--format=custom', '--no-owner', '--no-privileges', '--schema', schema, '--file', archive,
      '--exclude-table-data', schema + '.refresh_tokens',
      '--exclude-table-data', schema + '.device_pairings',
    ], pgEnv);
    console.log(archive);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
