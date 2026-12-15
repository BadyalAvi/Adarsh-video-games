'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const { createApp } = require('../server');
const { createMemoryOrderStore } = require('../lib/orders');

test('Gemini AI chatbot reads live catalog prices, excludes private order PII, and handles quota 429 gracefully', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avg-chat-test-'));
  process.env.DATA_DIR = dataDir;

  let capturedGeminiPrompt = '';
  let geminiMode = 'ok';
  const orderStore = createMemoryOrderStore();

  const app = createApp({
    env: {
      NODE_ENV: 'development',
      ADMIN_PASSWORD: 'ChatTestAdminPassword1',
      ADMIN_SESSION_SECRET: 'g'.repeat(64),
      GEMINI_API_KEY: 'AIzaTestFakeGeminiKey123456',
      GEMINI_MODEL: 'gemini-2.5-flash'
    },
    useMongo: false,
    orderStore,
    fetchImpl: async (url, init) => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        const body = JSON.parse(init.body);
        capturedGeminiPrompt = body.system_instruction?.parts?.[0]?.text || '';
        if (geminiMode === 'quota') {
          return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
        }
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'PS5 Standard Edition is currently ₹52,500 and in stock!' }] } }]
        }), { status: 200 });
      }
      throw new Error('Unexpected fetch ' + url);
    }
  });

  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  try {
    // Seed a private COD order to verify customer PII never reaches Gemini prompt
    await fetch(baseUrl + '/api/orders/cod', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-private-order-pii-1',
        items: [{ id: 'ps5', qty: 1 }],
        customer: {
          name: 'SecretCustomerNameXYZ',
          phone: '+919999888877',
          fulfillment: 'delivery',
          address: 'SecretStreet999 Jammu',
          pinCode: '180004'
        }
      })
    });

    // Update PS5 price in Admin
    const loginRes = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'ChatTestAdminPassword1' })
    });
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    await fetch(baseUrl + '/api/admin/product', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ id: 'ps5', priceINR: 52500 })
    });

    // Call /api/chat and inspect dynamic system prompt
    const chatRes = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'How much is PS5?' })
    });
    assert.equal(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.match(chatJson.reply, /52,500/);
    assert.ok(capturedGeminiPrompt.includes('PS5 Standard Edition (PlayStation): ₹52,500'), 'Dynamic DB price must be in Gemini prompt');
    assert.ok(!capturedGeminiPrompt.includes('PS5 Standard Edition (PlayStation): ₹49,990'), 'Stale PS5 price must not appear');
    assert.ok(!capturedGeminiPrompt.includes('SecretCustomerNameXYZ'), 'Customer PII must NEVER appear in Gemini prompt');
    assert.ok(!capturedGeminiPrompt.includes('SecretStreet999'), 'Customer address must NEVER appear in Gemini prompt');

    // Quota exhaustion handled gracefully and storefront still works
    geminiMode = 'quota';
    const quotaRes = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello?' })
    });
    assert.equal(quotaRes.status, 429);

    const sfRes = await fetch(baseUrl + '/api/storefront');
    assert.equal(sfRes.status, 200);
  } finally {
    await new Promise((r) => app.server.close(r));
    delete process.env.DATA_DIR;
  }
});
