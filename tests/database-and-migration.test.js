'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createApp } = require('../server');
const { createMongoCatalogStore, DEFAULT_PRODUCTS, withDefaultProductMetadata } = require('../catalog-store');
const { createMongoOrderStore } = require('../lib/orders');
const { ensureDatabaseIndexes } = require('../lib/db');

function createFakeMongoDb() {
  const collections = new Map();
  const createdIndexes = new Map();
  let available = true;

  function ensureNotDown() {
    if (!available) {
      const err = new Error('Server selection timed out after 10000 ms');
      err.name = 'MongoServerSelectionError';
      throw err;
    }
  }

  function getStore(name) {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  }

  function matchDoc(doc, query = {}) {
    for (const [k, v] of Object.entries(query)) {
      if (k === '$or') {
        if (!v.some((q) => matchDoc(doc, q))) return false;
        continue;
      }
      const cur = k.includes('.') ? k.split('.').reduce((acc, part) => acc?.[part], doc) : doc[k];
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        if ('$in' in v && !v.$in.includes(cur)) return false;
        if ('$nin' in v && v.$nin.includes(cur)) return false;
        if ('$ne' in v && cur === v.$ne) return false;
      } else if (cur !== v) {
        return false;
      }
    }
    return true;
  }

  return {
    setAvailable(flag) { available = flag; },
    createdIndexes,
    collections,
    collection(name) {
      return {
        async createIndexes(specs) {
          ensureNotDown();
          createdIndexes.set(name, specs);
        },
        async countDocuments() {
          ensureNotDown();
          return getStore(name).size;
        },
        async findOne(query = {}) {
          ensureNotDown();
          for (const doc of getStore(name).values()) {
            if (matchDoc(doc, query)) return structuredClone(doc);
          }
          return null;
        },
        find(query = {}) {
          let sortSpec = null;
          let limitNum = Infinity;
          return {
            sort(spec) { sortSpec = spec; return this; },
            limit(n) { limitNum = n; return this; },
            async toArray() {
              ensureNotDown();
              let items = Array.from(getStore(name).values())
                .filter((d) => matchDoc(d, query))
                .map((d) => structuredClone(d));
              if (sortSpec) {
                const entries = Object.entries(sortSpec);
                items.sort((a, b) => {
                  for (const [f, dir] of entries) {
                    if (a[f] !== b[f]) return a[f] < b[f] ? -dir : dir;
                  }
                  return 0;
                });
              }
              if (Number.isFinite(limitNum)) items = items.slice(0, limitNum);
              return items;
            }
          };
        },
        async insertOne(doc) {
          ensureNotDown();
          const store = getStore(name);
          const key = doc.id || doc.orderId || doc.eventId || doc.jti;
          if (store.has(key)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
          store.set(key, structuredClone(doc));
          return { insertedId: key };
        },
        async replaceOne(filter, doc, opts = {}) {
          ensureNotDown();
          const store = getStore(name);
          const key = filter.id || doc.id;
          if (!store.has(key) && !opts.upsert) return { modifiedCount: 0 };
          store.set(key, structuredClone(doc));
          return { modifiedCount: 1 };
        },
        async findOneAndDelete(filter) {
          ensureNotDown();
          const store = getStore(name);
          for (const [k, doc] of store.entries()) {
            if (matchDoc(doc, filter)) {
              store.delete(k);
              return { value: structuredClone(doc) };
            }
          }
          return { value: null };
        },
        async bulkWrite(ops) {
          ensureNotDown();
          for (const op of ops) {
            if (op.replaceOne) {
              await this.replaceOne(op.replaceOne.filter, op.replaceOne.replacement, { upsert: op.replaceOne.upsert });
            }
          }
        },
        async deleteMany(filter) {
          ensureNotDown();
          const store = getStore(name);
          for (const [k, doc] of store.entries()) {
            if (matchDoc(doc, filter)) store.delete(k);
          }
        },
        async updateOne(filter, update) {
          ensureNotDown();
          const store = getStore(name);
          for (const [k, doc] of store.entries()) {
            if (matchDoc(doc, filter)) {
              if (update.$set) Object.assign(doc, update.$set);
              if (update.$push) {
                for (const [pk, pv] of Object.entries(update.$push)) {
                  doc[pk] = Array.isArray(doc[pk]) ? doc[pk] : [];
                  doc[pk].push(pv);
                }
              }
              store.set(k, doc);
              return { modifiedCount: 1 };
            }
          }
          return { modifiedCount: 0 };
        }
      };
    }
  };
}

test('ensureDatabaseIndexes defines all unique and partial unique indexes', async () => {
  const fakeDb = createFakeMongoDb();
  await ensureDatabaseIndexes(fakeDb);
  assert.ok(fakeDb.createdIndexes.has('products'));
  assert.ok(fakeDb.createdIndexes.has('orders'));
  assert.ok(fakeDb.createdIndexes.has('payment_events'));
  assert.ok(fakeDb.createdIndexes.has('admin_sessions'));

  const orderIdxNames = fakeDb.createdIndexes.get('orders').map((i) => i.name);
  for (const expected of ['uniq_order_id', 'uniq_order_idempotency', 'uniq_rzp_order_id', 'uniq_rzp_payment_id', 'uniq_manual_upi_ref']) {
    assert.ok(orderIdxNames.includes(expected), `Missing index ${expected}`);
  }
});

test('MongoCatalogStore persists updates across restart and never falls back silently when DB fails', async () => {
  const fakeDb = createFakeMongoDb();
  const rootDir = path.resolve(__dirname, '..');
  const savedJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'data', 'catalog.json'), 'utf8'));

  // Seed products into fakeDb simulating migration
  const col = fakeDb.collection('products');
  for (let i = 0; i < savedJson.products.length; i++) {
    await col.insertOne(withDefaultProductMetadata(savedJson.products[i], i));
  }

  const fakeMongoManager = {
    dbName: 'adarsh_video_games',
    isConfigured: () => true,
    async connect() { return fakeDb; },
    async getDb() {
      if (!fakeDb) throw new Error('DB down');
      return fakeDb;
    },
    async ping() {
      try {
        await fakeDb.collection('products').countDocuments();
        return { ok: true, configured: true };
      } catch (e) {
        return { ok: false, configured: true, reason: e.message };
      }
    },
    async close() {}
  };

  const mongoCatalog = createMongoCatalogStore({ getDb: () => fakeMongoManager.getDb(), rootDir });
  const mongoOrders = createMongoOrderStore({ getDb: () => fakeMongoManager.getDb() });

  const app1 = createApp({
    env: {
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://u:p@cluster.example.net/db',
      ADMIN_PASSWORD: 'StrongProdPassword123',
      ADMIN_SESSION_SECRET: 'z'.repeat(64),
      PAYMENT_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_ProdTest1234',
      RAZORPAY_KEY_SECRET: 'sec_test_ProdTest1234'
    },
    useMongo: true,
    mongo: fakeMongoManager,
    catalogStore: mongoCatalog,
    orderStore: mongoOrders
  });

  await new Promise((r) => app1.server.listen(0, '127.0.0.1', r));
  const base1 = `http://127.0.0.1:${app1.server.address().port}`;

  // Login and update PS5 price in MongoDB
  const loginRes = await fetch(base1 + '/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'StrongProdPassword123' })
  });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];

  const updateRes = await fetch(base1 + '/api/admin/product', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ id: 'ps5', priceINR: 51990 })
  });
  assert.equal(updateRes.status, 200);
  await new Promise((r) => app1.server.close(r));

  // Restart with a fresh server instance against same MongoDB -> edited price survives (no default overwrite!)
  const mongoCatalog2 = createMongoCatalogStore({ getDb: () => fakeMongoManager.getDb(), rootDir });
  const app2 = createApp({
    env: {
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://u:p@cluster.example.net/db',
      ADMIN_PASSWORD: 'StrongProdPassword123',
      ADMIN_SESSION_SECRET: 'z'.repeat(64),
      PAYMENT_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_ProdTest1234',
      RAZORPAY_KEY_SECRET: 'sec_test_ProdTest1234'
    },
    useMongo: true,
    mongo: fakeMongoManager,
    catalogStore: mongoCatalog2,
    orderStore: mongoOrders
  });

  await new Promise((r) => app2.server.listen(0, '127.0.0.1', r));
  const base2 = `http://127.0.0.1:${app2.server.address().port}`;
  try {
    const sfRes = await fetch(base2 + '/api/storefront');
    assert.equal(sfRes.status, 200);
    const sfJson = await sfRes.json();
    const ps5 = sfJson.products.find((p) => p.id === 'ps5');
    assert.equal(ps5.priceINR, 51990, 'Updated price must persist across restart without overwriting defaults');
    assert.equal(sfJson.products.length, DEFAULT_PRODUCTS.length);

    // Simulate MongoDB failure -> /health and /api/storefront MUST return 503 (never silent local fallback!)
    fakeDb.setAvailable(false);
    const downHealth = await fetch(base2 + '/health');
    assert.equal(downHealth.status, 503);
    const downSf = await fetch(base2 + '/api/storefront');
    assert.equal(downSf.status, 503);

    // Simulate MongoDB reconnection -> /health and /api/storefront recover cleanly!
    fakeDb.setAvailable(true);
    const upHealth = await fetch(base2 + '/health');
    assert.equal(upHealth.status, 200);
    const upSf = await fetch(base2 + '/api/storefront');
    assert.equal(upSf.status, 200);
    assert.equal((await upSf.json()).products.find((p) => p.id === 'ps5').priceINR, 51990);
  } finally {
    await new Promise((r) => app2.server.close(r));
  }
});
