/**
 * Downloads freely licensed photos from Wikimedia Commons for the Kerala demo
 * dishes, saves them in uploads/ and links them to dishes without a photo.
 * Writes uploads/kerala-demo-credits.json with author, licence and source.
 *
 *   node scripts/fetch-kerala-photos.cjs          (search and download)
 *   node scripts/fetch-kerala-photos.cjs --dry    (only show what it would pick)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
const dry = process.argv.includes('--dry');
const uploads = process.env.UPLOADS_DIR || path.join(process.cwd(), 'uploads');
const UA = 'restaurant-pos-demo-seeder/1.0 (demo photo download)';

// Dish name -> Commons search words (first match that is a photo is used).
const searches = {
  'Puttu & Kadala Curry': ['puttu kadala curry', 'puttu kerala'],
  'Appam & Egg Curry': ['appam egg curry', 'appam'],
  'Appam & Veg Stew': ['appam stew', 'appam'],
  'Idiyappam & Egg Curry': ['idiyappam curry', 'idiyappam'],
  'Idli & Sambar (3)': ['idli sambar', 'idli'],
  'Masala Dosa': ['masala dosa'],
  'Ghee Roast Dosa': ['ghee roast dosa', 'dosa'],
  'Poori Masala': ['poori masala', 'poori', 'puri bhaji'],
  'Uzhunnu Vada': ['medu vada', 'uzhunnu vada'],
  'Kerala Veg Meals': ['sadhya', 'kerala meals'],
  'Fish Curry Meals': ['kerala fish curry meals', 'kerala fish curry'],
  'Malabar Chicken Biryani': ['malabar biryani', 'thalassery biryani'],
  'Beef Biryani': ['beef biryani'],
  'Kappa & Meen Curry': ['kappa meen curry', 'kappa tapioca kerala'],
  'Chicken Fried Rice': ['chicken fried rice'],
  'Kerala Chicken Curry': ['kerala chicken curry', 'nadan chicken curry'],
  'Beef Roast': ['kerala beef fry', 'beef ularthiyathu'],
  'Fish Fry (Ayala)': ['mackerel fry kerala', 'fish fry kerala'],
  'Egg Roast': ['egg roast kerala', 'egg roast'],
  'Vegetable Kurma': ['vegetable kurma', 'vegetable korma'],
  'Kerala Parotta': ['kerala parotta', 'parotta'],
  'Chapati': ['chapati curry', 'chapati plate', 'chapati'],
  'Pazham Pori': ['pazhampori', 'pazham pori', 'banana fritter'],
  'Parippu Vada': ['parippu vada', 'dal vada'],
  'Ulli Vada': ['ulli vada', 'onion pakora'],
  'Sukhiyan': ['sukhiyan', 'susiyam'],
  'Chaya (Tea)': ['kerala chaya tea glass', 'masala chai glass'],
  'Kattan Chaya': ['sulaimani tea', 'lemon tea glass', 'black tea glass'],
  'Filter Coffee': ['filter coffee davara', 'filter coffee tumbler', 'filter coffee'],
  'Fresh Lime Soda': ['lime soda', 'fresh lime soda'],
  'Palada Payasam': ['palada payasam', 'payasam'],
  'Pazham & Jaggery Payasam': ['pazham pradhaman', 'payasam'],
};

const strip = html => String(html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function find(query) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '8',
    gsrsearch: `${query} filetype:bitmap`, prop: 'imageinfo', iiprop: 'url|extmetadata|mime|size', iiurlwidth: '800',
  }).forEach(([key, value]) => url.searchParams.set(key, value));
  let response;
  for (let attempt = 0; attempt < 5; attempt++) {
    response = await fetch(url, { headers: { 'User-Agent': UA } });
    if (response.status !== 429) break;
    await sleep(5000 * (attempt + 1));
  }
  if (!response.ok) throw new Error(`Search failed ${response.status}`);
  const key = query.split(' ')[0].toLowerCase();
  const pages = Object.values((await response.json()).query?.pages ?? {}).sort((a, b) => a.index - b.index);
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const meta = info?.extmetadata ?? {};
    if (!info || info.mime !== 'image/jpeg' || info.width < 400) continue;
    if (!page.title.toLowerCase().includes(key)) continue;
    if (/making|frying|disassembled|empty/i.test(page.title)) continue;
    const licence = strip(meta.LicenseShortName?.value);
    if (!/^(CC0|CC BY|CC-BY|Public domain|PD)/i.test(licence) || /NC|ND/.test(licence)) continue;
    return {
      title: page.title, download: info.thumburl, source: info.descriptionurl,
      author: strip(meta.Artist?.value) || 'Unknown', licence, licenceUrl: meta.LicenseUrl?.value ?? null,
    };
  }
  return null;
}

async function main() {
  fs.mkdirSync(uploads, { recursive: true });
  const creditsFile = path.join(uploads, 'kerala-demo-credits.json');
  const credits = fs.existsSync(creditsFile) ? JSON.parse(fs.readFileSync(creditsFile, 'utf8')) : {};
  const missing = [];
  for (const [dish, queries] of Object.entries(searches)) {
    const item = await db.menuItem.findFirst({ where: { name: dish } });
    if (!item) { missing.push(`${dish} (dish not in menu)`); continue; }
    if (item.imageUrl) { console.log(`skip  ${dish}: already has a photo`); continue; }
    let pick = null;
    for (const query of queries) { pick = await find(query); await sleep(1500); if (pick) break; }
    if (!pick) { missing.push(dish); console.log(`none  ${dish}`); continue; }
    console.log(`found ${dish}: ${pick.title} (${pick.licence}, ${pick.author})`);
    if (dry) continue;
    const file = `kerala-${slug(dish)}.jpg`;
    const response = await fetch(pick.download, { headers: { 'User-Agent': UA } });
    if (!response.ok) { missing.push(`${dish} (download ${response.status})`); continue; }
    fs.writeFileSync(path.join(uploads, file), Buffer.from(await response.arrayBuffer()));
    await db.menuItem.update({ where: { id: item.id }, data: { imageUrl: `/uploads/${file}` } });
    credits[dish] = { file, ...pick };
    await sleep(1500);
  }
  if (!dry) fs.writeFileSync(creditsFile, JSON.stringify(credits, null, 2));
  console.log(`\n${Object.keys(credits).length} photos credited in ${creditsFile}`);
  if (missing.length) console.log(`No photo: ${missing.join(', ')}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
