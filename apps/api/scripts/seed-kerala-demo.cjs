/**
 * Adds a Kerala hotel demo menu for testing stock, cooking batches, offers and
 * meal-time menus. Safe to run more than once: existing dishes, groups and
 * ingredients (matched by name) are left as they are.
 *
 *   node scripts/seed-kerala-demo.cjs
 */
require('dotenv').config();
const { PrismaClient, Prisma } = require('@prisma/client');
const db = new PrismaClient();

const B = 'Breakfast', L = 'Lunch', T = 'Tea & Snacks', D = 'Dinner';

// name, unit, opening stock, low-stock alert
const ingredients = [
  ['Matta rice', 'kg', 25, 5],
  ['Raw rice', 'kg', 20, 4],
  ['Puttu podi (rice flour)', 'kg', 10, 2],
  ['Kaima rice', 'kg', 15, 3],
  ['Urad dal', 'kg', 8, 2],
  ['Toor dal', 'kg', 6, 1],
  ['Kadala (black chana)', 'kg', 5, 1],
  ['Maida', 'kg', 20, 4],
  ['Wheat flour (atta)', 'kg', 10, 2],
  ['Tapioca (kappa)', 'kg', 12, 3],
  ['Chicken', 'kg', 15, 3],
  ['Beef', 'kg', 10, 2],
  ['Fish (ayala / mackerel)', 'kg', 8, 2],
  ['Egg', 'pcs', 120, 24],
  ['Coconut', 'pcs', 60, 10],
  ['Coconut oil', 'L', 15, 3],
  ['Onion', 'kg', 20, 4],
  ['Potato', 'kg', 10, 2],
  ['Mixed vegetables', 'kg', 12, 3],
  ['Nendran banana', 'pcs', 40, 10],
  ['Milk', 'L', 20, 4],
  ['Tea powder', 'kg', 2, 0.5],
  ['Coffee powder', 'kg', 1, 0.25],
  ['Sugar', 'kg', 15, 3],
  ['Jaggery', 'kg', 4, 1],
  ['Lime', 'pcs', 50, 10],
];

const groups = ['Tiffin', 'Rice & Meals', 'Curries & Fry', 'Breads', 'Snacks', 'Drinks', 'Desserts'];

// group, name, price, veg, minutes, meals, description, recipe per plate [ingredient, amount]
const dishes = [
  ['Tiffin', 'Puttu & Kadala Curry', 70, true, 10, [B], 'Steamed rice puttu with black chana curry', [['Puttu podi (rice flour)', 0.15], ['Coconut', 0.25], ['Kadala (black chana)', 0.06], ['Onion', 0.03], ['Coconut oil', 0.01]]],
  ['Tiffin', 'Appam & Egg Curry', 80, false, 10, [B, D], 'Two appams with Kerala egg curry', [['Raw rice', 0.12], ['Coconut', 0.25], ['Egg', 2], ['Onion', 0.05], ['Coconut oil', 0.015]]],
  ['Tiffin', 'Appam & Veg Stew', 75, true, 10, [B, D], 'Two appams with coconut milk vegetable stew', [['Raw rice', 0.12], ['Coconut', 0.4], ['Mixed vegetables', 0.1], ['Potato', 0.05], ['Coconut oil', 0.01]]],
  ['Tiffin', 'Idiyappam & Egg Curry', 75, false, 10, [B], 'String hoppers with egg curry', [['Raw rice', 0.12], ['Egg', 2], ['Onion', 0.05], ['Coconut', 0.15], ['Coconut oil', 0.015]]],
  ['Tiffin', 'Idli & Sambar (3)', 45, true, 5, [B], 'Three idlis with sambar and coconut chutney', [['Raw rice', 0.08], ['Urad dal', 0.03], ['Toor dal', 0.03], ['Mixed vegetables', 0.05], ['Coconut', 0.1]]],
  ['Tiffin', 'Masala Dosa', 65, true, 10, [B, D], 'Crisp dosa with potato masala, sambar and chutney', [['Raw rice', 0.08], ['Urad dal', 0.025], ['Potato', 0.1], ['Onion', 0.04], ['Coconut oil', 0.02]]],
  ['Tiffin', 'Ghee Roast Dosa', 80, true, 10, [B, D], 'Thin dosa roasted in ghee', [['Raw rice', 0.09], ['Urad dal', 0.03], ['Coconut', 0.1]]],
  ['Tiffin', 'Poori Masala', 60, true, 10, [B], 'Three pooris with potato masala', [['Wheat flour (atta)', 0.1], ['Potato', 0.12], ['Onion', 0.04], ['Coconut oil', 0.04]]],
  ['Tiffin', 'Uzhunnu Vada', 15, true, 5, [B, T], 'Crisp urad dal vada', [['Urad dal', 0.04], ['Onion', 0.01], ['Coconut oil', 0.02]]],

  ['Rice & Meals', 'Kerala Veg Meals', 120, true, 5, [L], 'Matta rice, sambar, pulissery, thoran, avial, pappadam, pickle and payasam', [['Matta rice', 0.2], ['Toor dal', 0.03], ['Mixed vegetables', 0.2], ['Coconut', 0.3], ['Coconut oil', 0.02]]],
  ['Rice & Meals', 'Fish Curry Meals', 160, false, 10, [L], 'Kerala meals with red fish curry', [['Matta rice', 0.2], ['Fish (ayala / mackerel)', 0.12], ['Mixed vegetables', 0.12], ['Coconut', 0.2], ['Coconut oil', 0.025]]],
  ['Rice & Meals', 'Malabar Chicken Biryani', 190, false, 15, [L, D], 'Kaima rice biryani with raita and pickle', [['Kaima rice', 0.18], ['Chicken', 0.2], ['Onion', 0.1], ['Coconut oil', 0.02]]],
  ['Rice & Meals', 'Beef Biryani', 200, false, 15, [L, D], 'Thalassery style beef biryani', [['Kaima rice', 0.18], ['Beef', 0.2], ['Onion', 0.1], ['Coconut oil', 0.02]]],
  ['Rice & Meals', 'Kappa & Meen Curry', 130, false, 10, [L, D], 'Mashed tapioca with spicy fish curry', [['Tapioca (kappa)', 0.3], ['Fish (ayala / mackerel)', 0.12], ['Coconut', 0.2], ['Coconut oil', 0.02]]],
  ['Rice & Meals', 'Chicken Fried Rice', 160, false, 15, [D], 'Indo-Chinese fried rice', [['Kaima rice', 0.15], ['Chicken', 0.1], ['Egg', 1], ['Mixed vegetables', 0.08], ['Coconut oil', 0.02]]],

  ['Curries & Fry', 'Kerala Chicken Curry', 150, false, 15, [L, D], 'Nadan chicken curry in roasted coconut', [['Chicken', 0.2], ['Onion', 0.08], ['Coconut', 0.25], ['Coconut oil', 0.02]]],
  ['Curries & Fry', 'Beef Roast', 170, false, 15, [L, D], 'Slow roasted Kerala beef fry', [['Beef', 0.2], ['Onion', 0.1], ['Coconut', 0.1], ['Coconut oil', 0.03]]],
  ['Curries & Fry', 'Fish Fry (Ayala)', 90, false, 10, [L, D], 'Masala fried mackerel', [['Fish (ayala / mackerel)', 0.15], ['Coconut oil', 0.03]]],
  ['Curries & Fry', 'Egg Roast', 70, false, 10, [B, L, D], 'Two eggs in onion masala', [['Egg', 2], ['Onion', 0.1], ['Coconut oil', 0.02]]],
  ['Curries & Fry', 'Vegetable Kurma', 80, true, 10, [D], 'Mixed vegetables in coconut gravy', [['Mixed vegetables', 0.15], ['Coconut', 0.2], ['Onion', 0.04]]],

  ['Breads', 'Kerala Parotta', 15, true, 5, [B, D], 'Flaky layered parotta', [['Maida', 0.08], ['Coconut oil', 0.015], ['Egg', 0.1]]],
  ['Breads', 'Chapati', 12, true, 5, [D], 'Soft wheat chapati', [['Wheat flour (atta)', 0.06]]],

  ['Snacks', 'Pazham Pori', 15, true, 5, [T], 'Ripe banana fritter', [['Nendran banana', 0.5], ['Maida', 0.03], ['Sugar', 0.01], ['Coconut oil', 0.02]]],
  ['Snacks', 'Parippu Vada', 12, true, 5, [T], 'Crunchy dal vada', [['Toor dal', 0.04], ['Onion', 0.015], ['Coconut oil', 0.02]]],
  ['Snacks', 'Ulli Vada', 12, true, 5, [T], 'Onion fritter', [['Onion', 0.05], ['Maida', 0.02], ['Coconut oil', 0.02]]],
  ['Snacks', 'Sukhiyan', 15, true, 5, [T], 'Sweet green gram dumpling', [['Jaggery', 0.03], ['Maida', 0.03], ['Coconut', 0.05], ['Coconut oil', 0.02]]],
  ['Snacks', 'Egg Puffs', 25, false, 5, [T], 'Bakery style egg puffs', [['Maida', 0.05], ['Egg', 0.5], ['Onion', 0.03]]],

  ['Drinks', 'Chaya (Tea)', 15, true, 3, [], 'Kerala milk tea', [['Milk', 0.1], ['Tea powder', 0.005], ['Sugar', 0.01]]],
  ['Drinks', 'Kattan Chaya', 10, true, 3, [], 'Black tea', [['Tea powder', 0.004], ['Sugar', 0.01]]],
  ['Drinks', 'Filter Coffee', 20, true, 3, [], 'Strong milk coffee', [['Milk', 0.1], ['Coffee powder', 0.008], ['Sugar', 0.01]]],
  ['Drinks', 'Fresh Lime Soda', 35, true, 3, [], 'Sweet or salt', [['Lime', 1], ['Sugar', 0.02]]],

  ['Desserts', 'Palada Payasam', 40, true, 5, [L], 'Rice ada in sweet milk', [['Raw rice', 0.02], ['Milk', 0.15], ['Sugar', 0.03]]],
  ['Desserts', 'Pazham & Jaggery Payasam', 40, true, 5, [L], 'Banana and jaggery payasam', [['Nendran banana', 0.5], ['Jaggery', 0.04], ['Coconut', 0.15]]],
];

async function main() {
  const report = { ingredients: 0, groups: 0, dishes: 0 };
  const station = await db.kitchenStation.findFirst({ where: { name: { equals: 'Main Kitchen', mode: 'insensitive' } } });

  const ingredientIds = new Map();
  for (const [name, unit, quantity, lowStockAt] of ingredients) {
    let row = await db.ingredient.findUnique({ where: { name } });
    if (!row) {
      row = await db.ingredient.create({ data: { name, unit, quantity, lowStockAt } });
      await db.stockMovement.create({ data: { ingredientId: row.id, change: quantity, balance: quantity, reason: 'PURCHASE', note: 'Demo opening stock' } });
      report.ingredients++;
    }
    ingredientIds.set(name, row.id);
  }

  const groupIds = new Map();
  const lastOrder = (await db.category.aggregate({ _max: { displayOrder: true } }))._max.displayOrder ?? 0;
  for (const [index, name] of groups.entries()) {
    let row = await db.category.findFirst({ where: { name } });
    if (!row) {
      row = await db.category.create({ data: { name, displayOrder: lastOrder + index + 1 } });
      report.groups++;
    }
    groupIds.set(name, row.id);
  }

  for (const [index, [group, name, price, isVeg, preparationTime, mealPeriods, description, recipe]] of dishes.entries()) {
    if (await db.menuItem.findFirst({ where: { name } })) continue;
    await db.menuItem.create({ data: {
      name, description, price, isVeg, preparationTime, mealPeriods, displayOrder: index,
      categoryId: groupIds.get(group),
      kitchenStationId: station?.id ?? null,
      recipe: { create: recipe.map(([ingredient, perPortion]) => {
        if (!ingredientIds.has(ingredient)) throw new Error(`Unknown ingredient ${ingredient} in ${name}`);
        return { ingredientId: ingredientIds.get(ingredient), perPortion: new Prisma.Decimal(perPortion) };
      }) },
    } });
    report.dishes++;
  }

  // Kerala hotel timings: breakfast 7:00, lunch 12:00, tea 15:30, dinner 19:00.
  const schedule = await db.mealSchedule.findUnique({ where: { id: 'restaurant' } });
  if (!schedule) await db.mealSchedule.create({ data: { id: 'restaurant', timezone: 'Asia/Kolkata', starts: [420, 720, 930, 1140] } });

  console.log(`Added ${report.dishes} dishes, ${report.groups} dish groups, ${report.ingredients} ingredients.`
    + (schedule ? ' Meal times were already set, left unchanged.' : ' Meal times set: 7:00, 12:00, 15:30, 19:00.'));
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
