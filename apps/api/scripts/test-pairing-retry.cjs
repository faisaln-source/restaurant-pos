require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const schema = `pairing_retry_test_${Date.now()}`;
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('schema', schema);
process.env.DATABASE_URL = url.toString();
process.env.NODE_ENV = 'test';
delete process.env.LICENSE_FILE;
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
let serviceDb, io, httpServer;
(async () => {
  try {
    const migration = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, encoding: 'utf8' });
    assert.equal(migration.status, 0, migration.stderr);
    require('tsx/cjs');
    const server = require('../src/index.ts');
    io = server.io; httpServer = server.httpServer;
    serviceDb = require('../src/lib/prisma.ts').default;
    const request = require('supertest');
    const hash = value => createHash('sha256').update(value).digest('hex');
    const invite = randomBytes(32).toString('hex'), claim = randomBytes(32).toString('hex');
    const record = await db.devicePairing.create({ data: { inviteHash: hash(invite), expiresAt: new Date(Date.now() + 60000) } });
    const body = { invite, claim, name: 'Retry test device' };
    assert.equal((await request(server.app).post('/api/pairing/request').send(body)).status, 200);
    assert.equal((await request(server.app).post('/api/pairing/request').send(body)).status, 200);
    assert.equal(await db.devicePairing.count(), 1);
    assert.equal((await request(server.app).post('/api/pairing/request').send({ ...body, claim: randomBytes(32).toString('hex') })).status, 409);
    await db.devicePairing.update({ where: { id: record.id }, data: { status: 'APPROVED' } });
    assert.equal((await request(server.app).post('/api/pairing/request').send(body)).status, 200);
    await db.devicePairing.update({ where: { id: record.id }, data: { status: 'CLAIMED' } });
    assert.equal((await request(server.app).post('/api/pairing/request').send(body)).status, 409);
    await db.devicePairing.update({ where: { id: record.id }, data: { status: 'PENDING', expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await request(server.app).post('/api/pairing/request').send(body)).status, 409);
    console.log('PASS: lost-response request retry is idempotent; other claims, claimed invites and expired invites rejected');
  } finally {
    if (io) io.close();
    if (httpServer) httpServer.close();
    if (serviceDb) await serviceDb.$disconnect();
    if (!/^pairing_retry_test_\d+$/.test(schema)) throw new Error('Unsafe schema name');
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.$disconnect();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
