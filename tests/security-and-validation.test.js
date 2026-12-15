'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { createApp } = require('../server');
const { redactSecrets, validateUploadedImageData } = require('../lib/security');
const { createAdminSessionManager } = require('../lib/admin-sessions');

// 64x64 valid PNG generated purely in Node (IHDR + empty minimal IDAT isn't needed for header dim check,
// wait: let's construct a valid 32x32 PNG header buffer with IHDR + IEND for testing image validation).
function makeValidPngBuffer(width = 64, height = 64) {
  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; // bit depth
  ihdr[17] = 2; // RGB
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82]);
  return Buffer.concat([sig, ihdr, iend]);
}

function makeTempDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'avg-sec-test-'));
}

async function withServer(appOpts, fn) {
  const app = createApp(appOpts);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl, app);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
  }
}

test('Production config refuses missing MONGODB_URI, weak session secret, or mismatched Razorpay mode', () => {
  assert.throws(
    () => createApp({ env: { NODE_ENV: 'production', ADMIN_SESSION_SECRET: 'a'.repeat(40) } }),
    /MONGODB_URI/i
  );

  assert.throws(
    () => createApp({
      env: {
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
        ADMIN_SESSION_SECRET: 'short'
      }
    }),
    /ADMIN_SESSION_SECRET/i
  );

  assert.throws(
    () => createApp({
      env: {
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
        ADMIN_SESSION_SECRET: 'b'.repeat(48),
        PAYMENT_MODE: 'live',
        RAZORPAY_KEY_ID: 'rzp_test_1234567890',
        RAZORPAY_KEY_SECRET: 'secret_1234567890',
        RAZORPAY_WEBHOOK_SECRET: 'whsec_123456'
      }
    }),
    /mismatched payment credentials/i
  );

  assert.throws(
    () => createApp({
      env: {
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
        ADMIN_SESSION_SECRET: 'b'.repeat(48),
        PAYMENT_MODE: 'live',
        RAZORPAY_KEY_ID: 'rzp_live_1234567890',
        RAZORPAY_KEY_SECRET: 'secret_1234567890'
      }
    }),
    /RAZORPAY_WEBHOOK_SECRET/i
  );

  // Live mode without Razorpay keys must still refuse production startup
  assert.throws(
    () => createApp({
      env: {
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
        ADMIN_SESSION_SECRET: 'b'.repeat(48),
        PAYMENT_MODE: 'live'
      }
    }),
    /RAZORPAY_KEY_ID/i
  );

  // Test mode without Razorpay keys starts cleanly so Direct UPI & COD still work while awaiting keys
  const unconfiguredRzpProd = createApp({
    env: {
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
      ADMIN_SESSION_SECRET: 'b'.repeat(48),
      PAYMENT_MODE: 'test'
    }
  });
  assert.equal(unconfiguredRzpProd.razorpay.getConfigState().configured, false);
  assert.equal(unconfiguredRzpProd.razorpay.getConfigState().valid, true);
  unconfiguredRzpProd.server.close();
});

test('Public static routes strictly block private files and path traversal', async () => {
  const dataDir = makeTempDataDir();
  process.env.DATA_DIR = dataDir;
  await withServer({
    env: {
      NODE_ENV: 'development',
      ADMIN_PASSWORD: 'StrongTestPassword123',
      ADMIN_SESSION_SECRET: 'c'.repeat(48)
    },
    useMongo: false
  }, async (baseUrl) => {
    const forbiddenPaths = [
      '/.env',
      '/.env.example',
      '/server.js',
      '/package.json',
      '/package-lock.json',
      '/catalog-store.js',
      '/data/catalog.json',
      '/lib/db.js',
      '/scripts/migrate-catalog.js',
      '/assets/../.env',
      '/assets/%2e%2e/.env',
      '/assets/evil.exe'
    ];
    for (const p of forbiddenPaths) {
      const res = await fetch(baseUrl + p);
      assert.ok(res.status === 400 || res.status === 404, `Expected 400/404 for ${p}, got ${res.status}`);
    }
  });
  delete process.env.DATA_DIR;
});

test('Security controls: CSRF, NoSQL keys, unauthorized admin/order access, session revocation across restarts, upload validation', async () => {
  const dataDir = makeTempDataDir();
  process.env.DATA_DIR = dataDir;

  // Shared fake Mongo session store so we verify logout survives server restart!
  const sessionDocs = new Map();
  const fakeSessionDb = async () => ({
    collection: () => ({
      async insertOne(doc) { sessionDocs.set(doc.jti, { ...doc }); },
      async findOne({ jti }) { return sessionDocs.get(jti) || null; },
      async updateOne({ jti }, { $set }) {
        const cur = sessionDocs.get(jti);
        if (cur) Object.assign(cur, $set);
      }
    })
  });

  const secret = 'd'.repeat(64);
  const env = {
    NODE_ENV: 'development',
    ADMIN_PASSWORD: 'AdminTestPassword99',
    ADMIN_SESSION_SECRET: secret,
    CLOUDINARY_CLOUD_NAME: 'adarshstore',
    CLOUDINARY_API_KEY: 'key123',
    CLOUDINARY_API_SECRET: 'sec123'
  };

  const mockCloudinary = {
    cloudName: 'adarshstore',
    isConfigured: () => true,
    isTrustedProductImageUrl: (u) => typeof u === 'string' && u.startsWith('https://res.cloudinary.com/adarshstore/image/upload/'),
    async uploadProductImage() {
      return {
        url: 'https://res.cloudinary.com/adarshstore/image/upload/c_limit,f_auto,q_auto,w_1200/v1/adarsh-video-games/products/prod-test.png',
        publicId: 'adarsh-video-games/products/prod-test',
        width: 64,
        height: 64,
        bytes: 60
      };
    }
  };

  let savedCookie = '';

  await withServer({
    env,
    useMongo: false,
    cloudinaryStore: mockCloudinary,
    adminSessions: createAdminSessionManager({ sessionSecret: secret, getDb: fakeSessionDb })
  }, async (baseUrl) => {
    // Verify CSP scopes Cloudinary strictly to account name and Permissions-Policy allows self geolocation
    const homeRes = await fetch(baseUrl + '/');
    assert.equal(homeRes.status, 200);
    const csp = homeRes.headers.get('content-security-policy');
    assert.match(csp, /https:\/\/res\.cloudinary\.com\/adarshstore\//);
    assert.match(homeRes.headers.get('permissions-policy'), /geolocation=\(self\)/);

    // Unauthorized admin endpoints blocked
    for (const url of [
      '/api/admin/catalog',
      '/api/admin/orders',
      '/api/admin/orders/AVG-123',
      '/api/admin/orders/AVG-123/receipt',
      '/api/admin/orders/export'
    ]) {
      const r = await fetch(baseUrl + url);
      assert.equal(r.status, 401, `Expected 401 for ${url}`);
    }

    // Cross-origin CSRF attempt rejected
    const csrfRes = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://attacker.example',
        'Sec-Fetch-Site': 'cross-site'
      },
      body: JSON.stringify({ password: 'AdminTestPassword99' })
    });
    assert.equal(csrfRes.status, 403);

    // NoSQL operator injection rejected
    const nosqlRes = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: { $ne: '' } })
    });
    assert.equal(nosqlRes.status, 400);

    // Valid login
    const loginRes = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'AdminTestPassword99' })
    });
    assert.equal(loginRes.status, 200);
    savedCookie = loginRes.headers.get('set-cookie').split(';')[0];
    assert.match(savedCookie, /^avg_admin_session=/);
    assert.match(loginRes.headers.get('set-cookie'), /HttpOnly/i);
    assert.match(loginRes.headers.get('set-cookie'), /SameSite=Strict/i);

    // Reject arbitrary external URL in product image
    const evilImgProd = await fetch(baseUrl + '/api/admin/product', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: savedCookie },
      body: JSON.stringify({
        id: 'ps5',
        name: 'PS5 Standard Edition',
        section: 'consoles',
        category: 'current',
        priceType: 'fixed',
        priceINR: 49990,
        image: 'https://evil.example.com/payload.jpg'
      })
    });
    assert.equal(evilImgProd.status, 400);

    // Reject malicious/fake image uploads (SVG, EXE, 1x1 tiny PNG)
    const exeUpload = await fetch(baseUrl + '/api/admin/upload-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: savedCookie },
      body: JSON.stringify({
        filename: 'hack.png',
        data: 'data:image/png;base64,' + Buffer.from('MZ\x90\x00executable').toString('base64')
      })
    });
    assert.equal(exeUpload.status, 400);

    const tinyPng = await fetch(baseUrl + '/api/admin/upload-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: savedCookie },
      body: JSON.stringify({
        filename: 'tiny.png',
        data: 'data:image/png;base64,' + makeValidPngBuffer(1, 1).toString('base64')
      })
    });
    assert.equal(tinyPng.status, 400);

    // Valid 64x64 PNG upload succeeds through Cloudinary mock
    const validUpload = await fetch(baseUrl + '/api/admin/upload-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: savedCookie },
      body: JSON.stringify({
        filename: '../../etc/passwd.png',
        data: 'data:image/png;base64,' + makeValidPngBuffer(64, 64).toString('base64')
      })
    });
    assert.equal(validUpload.status, 200);
    const upJson = await validUpload.json();
    assert.equal(upJson.storage, 'cloudinary');
    assert.match(upJson.path, /^https:\/\/res\.cloudinary\.com\/adarshstore\/image\/upload\//);

    // Logout revokes session
    const logoutRes = await fetch(baseUrl + '/api/admin/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: savedCookie },
      body: '{}'
    });
    assert.equal(logoutRes.status, 200);
  });

  // Simulate full server restart with a brand new server instance sharing fakeSessionDb:
  // revoked cookie MUST STILL be rejected!
  await withServer({
    env,
    useMongo: false,
    cloudinaryStore: mockCloudinary,
    adminSessions: createAdminSessionManager({ sessionSecret: secret, getDb: fakeSessionDb })
  }, async (baseUrl) => {
    const afterRestart = await fetch(baseUrl + '/api/admin/catalog', {
      headers: { Cookie: savedCookie }
    });
    assert.equal(afterRestart.status, 401);
  });

  delete process.env.DATA_DIR;
});

test('Secret redaction masks MongoDB credentials, Razorpay keys, and Gemini keys', () => {
  const sample = 'Error connecting mongodb+srv://adminUser:superSecretPass@cluster0.xyz.mongodb.net/db with rzp_live_AbCdEf1234 and AIzaSyDummyKeyValue123456789012';
  const cleaned = redactSecrets(sample);
  assert.ok(!cleaned.includes('superSecretPass'));
  assert.ok(!cleaned.includes('rzp_live_AbCdEf1234'));
  assert.ok(!cleaned.includes('AIzaSyDummyKeyValue'));
});

test('validateUploadedImageData checks MIME, magic bytes, size, and dimensions', () => {
  const valid = validateUploadedImageData('data:image/png;base64,' + makeValidPngBuffer(128, 128).toString('base64'));
  assert.equal(valid.error, undefined);
  assert.equal(valid.ext, 'png');
  assert.equal(valid.width, 128);
  assert.equal(valid.height, 128);

  const svg = validateUploadedImageData('data:image/svg+xml;base64,' + Buffer.from('<svg></svg>').toString('base64'));
  assert.ok(svg.error);
});
