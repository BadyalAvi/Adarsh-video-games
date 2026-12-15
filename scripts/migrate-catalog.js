'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadEnvFile } = require('../lib/env');
const { createMongoManager } = require('../lib/db');
const { createCloudinaryStore } = require('../lib/cloudinary');
const { validateUploadedImageData } = require('../lib/security');
const {
  DEFAULT_PRODUCTS,
  validateProductPayload,
  withDefaultProductMetadata
} = require('../catalog-store');

const ROOT_DIR = path.resolve(__dirname, '..');
loadEnvFile(path.join(ROOT_DIR, '.env'));

async function main() {
  const args = new Set(process.argv.slice(2));
  const overwriteExisting = args.has('--overwrite-existing');
  const seedDefaults = args.has('--seed-defaults');
  const uploadCustomImages = args.has('--upload-custom-images');
  const fileFlagIdx = process.argv.indexOf('--file');
  const sourcePath = fileFlagIdx > -1 && process.argv[fileFlagIdx + 1]
    ? path.resolve(process.argv[fileFlagIdx + 1])
    : path.join(ROOT_DIR, 'data', 'catalog.json');

  const mongo = createMongoManager();
  if (!mongo.isConfigured()) {
    console.error('Error: MONGODB_URI must be set in .env or environment before migrating.');
    process.exit(1);
  }

  const cloudinaryStore = createCloudinaryStore();
  const backupsDir = path.join(ROOT_DIR, 'data', 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  let sourceProducts = [];
  if (fs.existsSync(sourcePath)) {
    const raw = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
    if (!raw || !Array.isArray(raw.products) || raw.products.length === 0) {
      console.error(`Error: ${sourcePath} does not contain a valid non-empty products array.`);
      process.exit(1);
    }
    const backupFile = path.join(backupsDir, `catalog.source.${stamp}.json`);
    fs.copyFileSync(sourcePath, backupFile);
    console.log(`Backed up source catalogue to ${path.relative(ROOT_DIR, backupFile)}`);
    sourceProducts = raw.products;
  } else if (seedDefaults) {
    sourceProducts = DEFAULT_PRODUCTS.map((p, i) => withDefaultProductMetadata(p, i));
    console.log(`Using DEFAULT_PRODUCTS (${sourceProducts.length} items) because --seed-defaults was passed.`);
  } else {
    console.error(`Error: Source catalogue file not found at ${sourcePath}. Pass --seed-defaults to initialize defaults explicitly.`);
    process.exit(1);
  }

  const db = await mongo.connect();
  try {
    const col = db.collection('products');
    const existingDocs = await col.find({}).toArray();
    if (existingDocs.length > 0) {
      const preFile = path.join(backupsDir, `catalog.mongo-pre-migrate.${stamp}.json`);
      fs.writeFileSync(
        preFile,
        JSON.stringify({ backedUpAt: new Date().toISOString(), products: existingDocs.map(({ _id, ...rest }) => rest) }, null, 2) + '\n',
        'utf8'
      );
      console.log(`Backed up ${existingDocs.length} existing MongoDB products to ${path.relative(ROOT_DIR, preFile)}`);
    }

    const existingMap = new Map(existingDocs.map((d) => [d.id, d]));
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const seen = new Set();

    for (let i = 0; i < sourceProducts.length; i++) {
      const rawItem = { ...sourceProducts[i] };

      if (
        uploadCustomImages &&
        typeof rawItem.image === 'string' &&
        rawItem.image.startsWith('assets/custom-') &&
        cloudinaryStore.isConfigured()
      ) {
        const localImgPath = path.join(ROOT_DIR, rawItem.image);
        if (fs.existsSync(localImgPath)) {
          const buf = fs.readFileSync(localImgPath);
          const check = validateUploadedImageData(
            `data:image/${path.extname(localImgPath).slice(1).replace('jpg', 'jpeg')};base64,${buf.toString('base64')}`
          );
          if (!check.error) {
            const uploaded = await cloudinaryStore.uploadProductImage({ buffer: check.buffer, ext: check.ext });
            rawItem.image = uploaded.url;
            rawItem.imagePublicId = uploaded.publicId;
            console.log(`Migrated custom image for "${rawItem.id}" to Cloudinary.`);
          }
        }
      }

      const checked = validateProductPayload(
        withDefaultProductMetadata(rawItem, i),
        {
          isNew: false,
          existingIds: seen,
          rootDir: ROOT_DIR,
          trustedImageValidator: (url) => cloudinaryStore.isTrustedProductImageUrl(url),
          existingRecord: existingMap.get(String(rawItem.id || '').toLowerCase()) || null
        }
      );

      if (checked.error) {
        console.error(`Validation failed for "${rawItem.id || rawItem.name}": ${checked.error}`);
        process.exit(1);
      }

      const prod = checked.product;
      seen.add(prod.id);

      if (existingMap.has(prod.id)) {
        if (overwriteExisting) {
          await col.replaceOne({ id: prod.id }, prod);
          updated += 1;
        } else {
          skipped += 1;
        }
      } else {
        await col.insertOne(prod);
        inserted += 1;
      }
    }

    const finalDocs = await col.find({}).sort({ sortOrder: 1 }).toArray();
    const visibleCount = finalDocs.filter((p) => p.visible).length;
    const inStockCount = finalDocs.filter((p) => p.inStock && p.visible).length;

    console.log('Migration complete:');
    console.log(`  Inserted: ${inserted}, Updated: ${updated}, Preserved existing: ${skipped}`);
    console.log(`  Verified MongoDB products: total=${finalDocs.length}, visible=${visibleCount}, inStock=${inStockCount}`);
  } finally {
    await mongo.close();
  }
}

main().catch((err) => {
  console.error('Catalog migration failed:', err.message);
  process.exit(1);
});
