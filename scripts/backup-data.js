'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadEnvFile } = require('../lib/env');
const { createMongoManager } = require('../lib/db');

const ROOT_DIR = path.resolve(__dirname, '..');
loadEnvFile(path.join(ROOT_DIR, '.env'));

async function main() {
  const mongo = createMongoManager();
  if (!mongo.isConfigured()) {
    console.error('Error: MONGODB_URI must be set in .env or environment.');
    process.exit(1);
  }

  const backupsDir = path.join(ROOT_DIR, 'data', 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  const db = await mongo.connect();
  try {
    const [products, orders, paymentEvents] = await Promise.all([
      db.collection('products').find({}).sort({ sortOrder: 1 }).toArray(),
      db.collection('orders').find({}).sort({ createdAt: -1 }).toArray(),
      db.collection('payment_events').find({}).sort({ receivedAt: -1 }).toArray()
    ]);

    const stripId = ({ _id, ...rest }) => rest;
    const payload = {
      exportedAt: new Date().toISOString(),
      dbName: mongo.dbName,
      counts: {
        products: products.length,
        orders: orders.length,
        paymentEvents: paymentEvents.length
      },
      products: products.map(stripId),
      orders: orders.map(({ _id, clientAccessTokenHash, ...rest }) => rest),
      paymentEvents: paymentEvents.map(stripId)
    };

    const json = JSON.stringify(payload, null, 2) + '\n';
    const sha256 = crypto.createHash('sha256').update(json, 'utf8').digest('hex');
    const outFile = path.join(backupsDir, `store-backup-${stamp}.json`);
    fs.writeFileSync(outFile, json, 'utf8');

    console.log(`Backup written to ${path.relative(ROOT_DIR, outFile)}`);
    console.log(`Counts: products=${products.length}, orders=${orders.length}, payment_events=${paymentEvents.length}`);
    console.log(`SHA-256: ${sha256}`);
  } finally {
    await mongo.close();
  }
}

main().catch((err) => {
  console.error('Backup failed:', err.message);
  process.exit(1);
});
