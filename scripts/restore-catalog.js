'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadEnvFile } = require('../lib/env');
const { createMongoManager } = require('../lib/db');
const { createCloudinaryStore } = require('../lib/cloudinary');
const { createMongoCatalogStore } = require('../catalog-store');

const ROOT_DIR = path.resolve(__dirname, '..');
loadEnvFile(path.join(ROOT_DIR, '.env'));

async function main() {
  const fileIdx = process.argv.indexOf('--file');
  if (fileIdx === -1 || !process.argv[fileIdx + 1]) {
    console.error('Usage: node scripts/restore-catalog.js --file <path-to-backup.json>');
    process.exit(1);
  }
  const sourcePath = path.resolve(process.argv[fileIdx + 1]);
  if (!fs.existsSync(sourcePath)) {
    console.error(`Backup file not found: ${sourcePath}`);
    process.exit(1);
  }

  const parsed = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  const list = Array.isArray(parsed) ? parsed : parsed?.products;
  if (!Array.isArray(list) || list.length === 0) {
    console.error('Invalid backup file: expected non-empty products array.');
    process.exit(1);
  }

  const mongo = createMongoManager();
  if (!mongo.isConfigured()) {
    console.error('Error: MONGODB_URI must be set.');
    process.exit(1);
  }

  const cloudinaryStore = createCloudinaryStore();
  const db = await mongo.connect();
  try {
    const store = createMongoCatalogStore({
      getDb: async () => db,
      rootDir: ROOT_DIR,
      trustedImageValidator: (url) => cloudinaryStore.isTrustedProductImageUrl(url)
    });

    const existing = await store.getAllProducts();
    if (existing.length > 0) {
      const backupsDir = path.join(ROOT_DIR, 'data', 'backups');
      fs.mkdirSync(backupsDir, { recursive: true });
      const snap = path.join(backupsDir, `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(snap, JSON.stringify({ products: existing }, null, 2) + '\n', 'utf8');
      console.log(`Saved pre-restore snapshot to ${path.relative(ROOT_DIR, snap)}`);
    }

    const result = await store.importProducts(list);
    if (result.error) {
      console.error('Restore failed validation:', result.error);
      process.exit(1);
    }
    console.log(`Restored ${result.count} products into MongoDB.`);
  } finally {
    await mongo.close();
  }
}

main().catch((err) => {
  console.error('Catalog restore failed:', err.message);
  process.exit(1);
});
