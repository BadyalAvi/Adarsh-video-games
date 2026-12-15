'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { createApp } = require('../server');
const { createRazorpayClient } = require('../lib/razorpay');
const { createMemoryOrderStore } = require('../lib/orders');

const TEST_KEY_ID = 'rzp_test_AdarshTest1234';
const TEST_KEY_SECRET = 'test_rzp_secret_987654321';
const TEST_WEBHOOK_SECRET = 'test_webhook_secret_abcdef';

function signCheckout(orderId, paymentId, secret = TEST_KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(rawBody, secret = TEST_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

function createFakeRazorpayGateway() {
  const orders = new Map();
  const payments = new Map();
  let nextCreateBehavior = 'normal'; // 'normal' | 'timeout_after_create'
  let orderSeq = 1;

  const client = createRazorpayClient({
    keyId: TEST_KEY_ID,
    keySecret: TEST_KEY_SECRET,
    webhookSecret: TEST_WEBHOOK_SECRET,
    paymentMode: 'test',
    isProduction: false,
    fetchImpl: async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/v1/orders' && init.method === 'POST') {
        const body = JSON.parse(init.body);
        const rzpOrderId = `order_TestOrder${String(orderSeq++).padStart(4, '0')}`;
        const orderObj = {
          id: rzpOrderId,
          entity: 'order',
          amount: body.amount,
          amount_paid: 0,
          currency: body.currency,
          receipt: body.receipt,
          status: 'created'
        };
        orders.set(rzpOrderId, orderObj);
        if (nextCreateBehavior === 'timeout_after_create') {
          nextCreateBehavior = 'normal';
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          throw err;
        }
        return new Response(JSON.stringify(orderObj), { status: 200 });
      }

      if (u.pathname === '/v1/orders' && init.method === 'GET') {
        const receipt = u.searchParams.get('receipt');
        const items = Array.from(orders.values()).filter((o) => o.receipt === receipt);
        return new Response(JSON.stringify({ entity: 'collection', items }), { status: 200 });
      }

      const orderPaymentsMatch = /^\/v1\/orders\/([^/]+)\/payments$/.exec(u.pathname);
      if (orderPaymentsMatch) {
        const oid = orderPaymentsMatch[1];
        const items = Array.from(payments.values()).filter((p) => p.order_id === oid);
        return new Response(JSON.stringify({ entity: 'collection', items }), { status: 200 });
      }

      const orderMatch = /^\/v1\/orders\/([^/]+)$/.exec(u.pathname);
      if (orderMatch) {
        const ord = orders.get(orderMatch[1]);
        if (!ord) return new Response(JSON.stringify({ error: { description: 'Not found' } }), { status: 404 });
        return new Response(JSON.stringify(ord), { status: 200 });
      }

      const payMatch = /^\/v1\/payments\/([^/]+)$/.exec(u.pathname);
      if (payMatch) {
        const pay = payments.get(payMatch[1]);
        if (!pay) return new Response(JSON.stringify({ error: { description: 'Not found' } }), { status: 404 });
        return new Response(JSON.stringify(pay), { status: 200 });
      }

      return new Response('{}', { status: 404 });
    }
  });

  return {
    client,
    orders,
    payments,
    setNextCreateBehavior(mode) { nextCreateBehavior = mode; },
    seedPayment(payment) { payments.set(payment.id, payment); }
  };
}

async function setupTestServer(extraOpts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avg-rzp-test-'));
  process.env.DATA_DIR = dataDir;
  const gw = createFakeRazorpayGateway();
  const orderStore = extraOpts.orderStore || createMemoryOrderStore();
  const app = createApp({
    env: {
      NODE_ENV: 'development',
      ADMIN_PASSWORD: 'AdminOrderTestPass9',
      ADMIN_SESSION_SECRET: 'e'.repeat(64),
      PAYMENT_MODE: 'test',
      RAZORPAY_KEY_ID: TEST_KEY_ID,
      RAZORPAY_KEY_SECRET: TEST_KEY_SECRET,
      RAZORPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET
    },
    useMongo: false,
    orderStore,
    razorpay: gw.client,
    ...extraOpts
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    app,
    gw,
    orderStore,
    async close() {
      await new Promise((resolve) => app.server.close(resolve));
      delete process.env.DATA_DIR;
    }
  };
}

async function loginAdmin(baseUrl) {
  const res = await fetch(baseUrl + '/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'AdminOrderTestPass9' })
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

test('Authoritative server pricing, shipping calculation, and rejection of hidden/quote/tampered items', async () => {
  const ctx = await setupTestServer();
  try {
    // Reject quote-only PS3 from online checkout
    const quoteRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ id: 'ps3-500gb', qty: 1 }],
        customer: { name: 'Test User', email: 'test@example.com', phone: '+919876543210', fulfillment: 'pickup' }
      })
    });
    assert.equal(quoteRes.status, 400);

    // Reject delivery without 6-digit PIN code
    const noPinRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ id: 'ps4-1tb', qty: 1 }],
        customer: { name: 'Test User', email: 'test@example.com', phone: '+919876543210', fulfillment: 'delivery', address: 'Gandhi Nagar Jammu' }
      })
    });
    assert.equal(noPinRes.status, 400);

    // Client attempts to submit fake priceINR=1 -> server ignores and calculates PS4 (20500) + shipping (220) = 20720
    const deliveryRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-test-shipping-001',
        items: [{ id: 'ps4-1tb', qty: 1, priceINR: 1 }, { id: 'mario-light', qty: 1 }],
        totalINR: 1,
        customer: {
          name: 'Amit Kumar',
          email: 'amit@example.com',
          phone: '+919876543210',
          fulfillment: 'delivery',
          address: 'Sector 4, Trikuta Nagar, Jammu',
          pinCode: '180012'
        }
      })
    });
    assert.equal(deliveryRes.status, 200);
    const data = await deliveryRes.json();
    // PS4 20500 + Mario Light 1690 = 22190 subtotal; max shipping = 220; total = 22410 INR = 2241000 paise
    assert.equal(data.subtotalINR, 22190);
    assert.equal(data.shippingINR, 220);
    assert.equal(data.totalINR, 22410);
    assert.equal(data.amount, 2241000);
  } finally {
    await ctx.close();
  }
});

test('Razorpay idempotency, timeout recovery, signature & capture verification, authorized uncaptured, and duplicate payment ID prevention', async () => {
  const ctx = await setupTestServer();
  try {
    const customer = {
      name: 'Rohan Test',
      email: 'rohan@example.com',
      phone: '+919988776655',
      fulfillment: 'pickup'
    };

    // 1. Timeout during create-order -> subsequent retry with same idempotencyKey recovers gateway order without duplicate!
    ctx.gw.setNextCreateBehavior('timeout_after_create');
    const timeoutRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: 'idem-timeout-recover-1', items: [{ id: 'ps5', qty: 1 }], customer })
    });
    assert.equal(timeoutRes.status, 504);

    const retryRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: 'idem-timeout-recover-1', items: [{ id: 'ps5', qty: 1 }], customer })
    });
    assert.equal(retryRes.status, 200);
    const recovered = await retryRes.json();
    assert.equal(ctx.gw.orders.size, 1, 'Must NOT create a second Razorpay order after timeout');
    assert.equal(recovered.reused, true);

    // 2. Duplicate click with same idempotencyKey reuses exact same Razorpay order
    const dupClickRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: 'idem-timeout-recover-1', items: [{ id: 'ps5', qty: 1 }], customer })
    });
    assert.equal(dupClickRes.status, 200);
    assert.equal((await dupClickRes.json()).orderId, recovered.orderId);
    assert.equal(ctx.gw.orders.size, 1);

    // 3. Invalid signature rejected
    const badSigRes = await fetch(ctx.baseUrl + '/api/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: recovered.orderId,
        razorpay_payment_id: 'pay_FakePayment001',
        razorpay_signature: '0'.repeat(64)
      })
    });
    assert.equal(badSigRes.status, 400);

    // 4. Authorized but uncaptured payment -> 202 pendingCapture, NOT marked paid!
    ctx.gw.seedPayment({
      id: 'pay_AuthOnly0001',
      order_id: recovered.orderId,
      amount: 4999000,
      currency: 'INR',
      status: 'authorized',
      captured: false,
      method: 'upi'
    });
    const authRes = await fetch(ctx.baseUrl + '/api/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: recovered.orderId,
        razorpay_payment_id: 'pay_AuthOnly0001',
        razorpay_signature: signCheckout(recovered.orderId, 'pay_AuthOnly0001')
      })
    });
    assert.equal(authRes.status, 202);
    const authJson = await authRes.json();
    assert.equal(authJson.verified, false);
    assert.equal(authJson.pendingCapture, true);

    // 5. Incorrect amount returned from Razorpay -> rejected 400
    ctx.gw.seedPayment({
      id: 'pay_WrongAmt0001',
      order_id: recovered.orderId,
      amount: 100,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'card'
    });
    const wrongAmtRes = await fetch(ctx.baseUrl + '/api/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: recovered.orderId,
        razorpay_payment_id: 'pay_WrongAmt0001',
        razorpay_signature: signCheckout(recovered.orderId, 'pay_WrongAmt0001')
      })
    });
    assert.equal(wrongAmtRes.status, 400);

    // 6. Valid captured payment -> verified 200 and idempotent repeat verification -> 200
    ctx.gw.seedPayment({
      id: 'pay_Captured0001',
      order_id: recovered.orderId,
      amount: 4999000,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'upi'
    });
    const okRes = await fetch(ctx.baseUrl + '/api/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: recovered.orderId,
        razorpay_payment_id: 'pay_Captured0001',
        razorpay_signature: signCheckout(recovered.orderId, 'pay_Captured0001')
      })
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.verified, true);
    assert.equal(okJson.amountINR, 49990);

    const repeatRes = await fetch(ctx.baseUrl + '/api/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: recovered.orderId,
        razorpay_payment_id: 'pay_Captured0001',
        razorpay_signature: signCheckout(recovered.orderId, 'pay_Captured0001')
      })
    });
    assert.equal(repeatRes.status, 200);
    assert.equal((await repeatRes.json()).alreadyVerified, true);

    // 7. Same Razorpay payment ID cannot fulfill a second order!
    const secondOrdRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: 'idem-second-order-002', items: [{ id: 'ps5', qty: 1 }], customer })
    });
    const secondOrd = await secondOrdRes.json();
    const hijackRes = await fetch(ctx.baseUrl + '/api/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: secondOrd.orderId,
        razorpay_payment_id: 'pay_Captured0001',
        razorpay_signature: signCheckout(secondOrd.orderId, 'pay_Captured0001')
      })
    });
    assert.equal(hijackRes.status, 409);
  } finally {
    await ctx.close();
  }
});

test('Razorpay webhooks: raw body signature check, deduplication, out-of-order non-regression, refunds, and DB retry error', async () => {
  const ctx = await setupTestServer();
  try {
    const createRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-webhook-order-1',
        items: [{ id: 'xbox', qty: 1 }],
        customer: { name: 'Webhook User', email: 'wh@example.com', phone: '+919811112222', fulfillment: 'pickup' }
      })
    });
    const created = await createRes.json();

    // Browser closed before /verify: webhook payment.captured arrives!
    const capturedPayload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_WhCap001',
            order_id: created.orderId,
            amount: 4999000,
            currency: 'INR',
            status: 'captured',
            captured: true,
            method: 'card'
          }
        }
      }
    };
    const rawCap = Buffer.from(JSON.stringify(capturedPayload), 'utf8');

    // Tampered whitespace (signature doesn't match exact raw bytes) -> rejected 400
    const badWhitespace = Buffer.from(JSON.stringify(capturedPayload, null, 2), 'utf8');
    const badWhRes = await fetch(ctx.baseUrl + '/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(rawCap),
        'X-Razorpay-Event-Id': 'evt_cap_001'
      },
      body: badWhitespace
    });
    assert.equal(badWhRes.status, 400);

    // Valid webhook succeeds
    const okWhRes = await fetch(ctx.baseUrl + '/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(rawCap),
        'X-Razorpay-Event-Id': 'evt_cap_001'
      },
      body: rawCap
    });
    assert.equal(okWhRes.status, 200);
    assert.equal((await okWhRes.json()).duplicate, false);

    // Duplicate webhook -> 200 duplicate: true
    const dupWhRes = await fetch(ctx.baseUrl + '/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(rawCap),
        'X-Razorpay-Event-Id': 'evt_cap_001'
      },
      body: rawCap
    });
    assert.equal(dupWhRes.status, 200);
    assert.equal((await dupWhRes.json()).duplicate, true);

    // Customer status endpoint confirms order is now paid even though browser never ran /verify!
    const statusRes = await fetch(ctx.baseUrl + '/api/checkout/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ razorpayOrderId: created.orderId, statusToken: created.statusToken })
    });
    assert.equal(statusRes.status, 200);
    assert.equal((await statusRes.json()).order.paymentStatus, 'paid');

    // Out-of-order delayed payment.failed must NEVER regress paid -> failed!
    const failedRaw = Buffer.from(JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_EarlierFailed',
            order_id: created.orderId,
            amount: 4999000,
            currency: 'INR',
            status: 'failed',
            captured: false,
            error_description: 'UPI timeout'
          }
        }
      }
    }), 'utf8');
    const failWh = await fetch(ctx.baseUrl + '/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(failedRaw),
        'X-Razorpay-Event-Id': 'evt_fail_late_001'
      },
      body: failedRaw
    });
    assert.equal(failWh.status, 200);

    const adminCookie = await loginAdmin(ctx.baseUrl);
    const detailAfterFail = await fetch(ctx.baseUrl + `/api/admin/orders/${created.internalOrderId}`, {
      headers: { Cookie: adminCookie }
    }).then((r) => r.json());
    assert.equal(detailAfterFail.order.paymentStatus, 'paid');

    // Partial refund webhook -> partially_refunded; full refund -> refunded
    const partialRefundRaw = Buffer.from(JSON.stringify({
      event: 'refund.processed',
      payload: {
        payment: { entity: { id: 'pay_WhCap001', order_id: created.orderId, captured: true, amount_refunded: 100000 } },
        refund: { entity: { id: 'rfnd_001', payment_id: 'pay_WhCap001', amount: 100000 } }
      }
    }), 'utf8');
    await fetch(ctx.baseUrl + '/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(partialRefundRaw),
        'X-Razorpay-Event-Id': 'evt_rfnd_part'
      },
      body: partialRefundRaw
    });

    const afterPart = await fetch(ctx.baseUrl + `/api/admin/orders/${created.internalOrderId}`, {
      headers: { Cookie: adminCookie }
    }).then((r) => r.json());
    assert.equal(afterPart.order.paymentStatus, 'partially_refunded');
    assert.equal(afterPart.order.amountRefundedPaise, 100000);

    // Admin cannot manually mark a Razorpay order paid
    const illegalManual = await fetch(ctx.baseUrl + `/api/admin/orders/${created.internalOrderId}/verify-manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ decision: 'mark_paid' })
    });
    assert.equal(illegalManual.status, 400);
  } finally {
    await ctx.close();
  }
});

test('Manual UPI QR, duplicate UTR protection, private receipt proxy, COD orders, fulfilment & reconciliation', async () => {
  const mockCloud = {
    cloudName: 'adarshcloud',
    isConfigured: () => true,
    isTrustedProductImageUrl: () => false,
    async uploadPrivateReceipt({ orderId }) {
      return { publicId: `adarsh-video-games/receipts/rcpt-${orderId}`, format: 'png', bytes: 64 };
    },
    async fetchPrivateReceipt() {
      return { buffer: Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), contentType: 'image/png' };
    }
  };
  const ctx = await setupTestServer({ cloudinaryStore: mockCloud });
  try {
    const validPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
      (() => {
        const b = Buffer.alloc(25);
        b.writeUInt32BE(13, 0);
        b.write('IHDR', 4, 'ascii');
        b.writeUInt32BE(64, 8);
        b.writeUInt32BE(64, 12);
        return b;
      })(),
      Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82])
    ]);

    // 1. Submit Manual UPI order with UTR & screenshot -> stays pending!
    const upiRes = await fetch(ctx.baseUrl + '/api/orders/manual-upi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-manual-upi-1',
        mode: 'cart',
        items: [{ id: 'mario-light', qty: 1 }],
        customer: {
          name: 'Priya Sharma',
          phone: '+919876501234',
          fulfillment: 'delivery',
          address: '12 Patel Nagar, Jammu',
          pinCode: '180002',
          location: { lat: 32.7266, lng: 74.857, consented: true }
        },
        utr: '434812345678',
        receiptData: 'data:image/png;base64,' + validPng.toString('base64')
      })
    });
    assert.equal(upiRes.status, 201);
    const upiJson = await upiRes.json();
    assert.equal(upiJson.paymentStatus, 'pending');
    assert.equal(upiJson.totalINR, 1690 + 99);
    assert.equal(upiJson.receiptStoredPrivately, true);
    assert.match(upiJson.message, /awaiting manual payment verification/i);

    // 2. Duplicate UTR on different order -> 409 conflict
    const dupUtrRes = await fetch(ctx.baseUrl + '/api/orders/manual-upi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-manual-upi-2',
        mode: 'cart',
        items: [{ id: 'ps2-wired-ctrl', qty: 1 }],
        customer: { name: 'Other', phone: '+919876509999', fulfillment: 'pickup' },
        utr: '434812345678'
      })
    });
    assert.equal(dupUtrRes.status, 409);

    // 3. COD order saved with server price + shipping
    const codRes = await fetch(ctx.baseUrl + '/api/orders/cod', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-cod-1',
        items: [{ id: 'psp-battery', qty: 2 }],
        customer: {
          name: 'Vikram Singh',
          phone: '+919812345678',
          fulfillment: 'delivery',
          address: '45 Model Town, Ludhiana',
          pinCode: '141002'
        }
      })
    });
    assert.equal(codRes.status, 201);
    const codJson = await codRes.json();
    assert.equal(codJson.totalINR, 750 * 2 + 49);
    assert.equal(codJson.paymentStatus, 'pending');

    // 4. Admin lists, views private receipt, verifies manual UPI, updates fulfilment independently, and exports backup
    const adminCookie = await loginAdmin(ctx.baseUrl);
    const receiptRes = await fetch(ctx.baseUrl + `/api/admin/orders/${upiJson.orderId}/receipt`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(receiptRes.status, 200);
    assert.equal(receiptRes.headers.get('cache-control'), 'no-store');

    const verifyManualRes = await fetch(ctx.baseUrl + `/api/admin/orders/${upiJson.orderId}/verify-manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ decision: 'mark_paid', note: 'Credited in bank' })
    });
    assert.equal(verifyManualRes.status, 200);
    assert.equal((await verifyManualRes.json()).order.paymentStatus, 'paid');

    const fulfilRes = await fetch(ctx.baseUrl + `/api/admin/orders/${upiJson.orderId}/fulfilment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ fulfilmentStatus: 'shipped', note: 'DTDC-998811' })
    });
    assert.equal(fulfilRes.status, 200);
    const fulJson = await fulfilRes.json();
    assert.equal(fulJson.order.fulfilmentStatus, 'shipped');
    assert.ok(fulJson.order.auditTrail.length >= 3);

    const exportRes = await fetch(ctx.baseUrl + '/api/admin/orders/export', {
      headers: { Cookie: adminCookie }
    });
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json();
    assert.equal(exported.count, 2);

    // 5. Admin Razorpay Reconciliation recovers captured payment directly from gateway API
    const rzpOrdRes = await fetch(ctx.baseUrl + '/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-reconcile-001',
        items: [{ id: 'switch', qty: 1 }],
        customer: { name: 'Recon User', email: 'rec@example.com', phone: '+919800001111', fulfillment: 'pickup' }
      })
    });
    const rzpOrd = await rzpOrdRes.json();
    ctx.gw.seedPayment({
      id: 'pay_ReconCap01',
      order_id: rzpOrd.orderId,
      amount: 2749900,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'netbanking'
    });
    const reconRes = await fetch(ctx.baseUrl + `/api/admin/orders/${rzpOrd.internalOrderId}/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: '{}'
    });
    assert.equal(reconRes.status, 200);
    const reconJson = await reconRes.json();
    assert.equal(reconJson.order.paymentStatus, 'paid');
    assert.equal(reconJson.order.razorpayPaymentId, 'pay_ReconCap01');

    // 6. Rate limiting returns 429 with Retry-After
    let got429 = false;
    for (let i = 0; i < 20; i++) {
      const rlRes = await fetch(ctx.baseUrl + '/api/orders/cod', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ id: 'ps2-wired-ctrl', qty: 1 }], customer: { name: 'RL', phone: '+919876543210' } })
      });
      if (rlRes.status === 429) {
        got429 = true;
        assert.ok(Number(rlRes.headers.get('retry-after')) >= 1);
        break;
      }
    }
    assert.ok(got429, 'Expected 429 rate limit on excessive submissions');
  } finally {
    await ctx.close();
  }
});

test('Webhook returns retryable 500 when durable DB persistence fails', async () => {
  const failingOrderStore = {
    async processRazorpayWebhook() {
      const err = new Error('MongoNetworkError: connection closed');
      err.name = 'MongoNetworkError';
      throw err;
    }
  };
  const ctx = await setupTestServer({ orderStore: failingOrderStore });
  try {
    const raw = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: {} }), 'utf8');
    const res = await fetch(ctx.baseUrl + '/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(raw),
        'X-Razorpay-Event-Id': 'evt_db_fail_01'
      },
      body: raw
    });
    assert.equal(res.status, 500);
  } finally {
    await ctx.close();
  }
});
