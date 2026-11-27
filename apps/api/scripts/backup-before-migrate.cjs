require('dotenv').config();
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const url = new URL(process.env.DATABASE_URL);
const dir = path.resolve('../../.build-tools/db-backups');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `before-migrate-${Date.now()}.dump`);
const result = spawnSync('D:/POSTGRE/bin/pg_dump.exe', ['--format=custom', '--file', file], {
  env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)) }, encoding: 'utf8'
});
if (result.status !== 0) { console.error(result.stderr || result.error?.message); process.exit(1); }
console.log(`Backup saved: ${file} (${fs.statSync(file).size} bytes)`);
