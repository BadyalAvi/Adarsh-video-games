'use strict';

const crypto = require('node:crypto');
const { timingSafeEqualHex } = require('./security');

const DEFAULT_TIMEOUT_MS = 10_000;
const PLACEHOLDER_KEY_ID = 'your_razorpay_key_id_here';
const PLACEHOLDER_KEY_SECRET = 'your_razorpay_key_secret_here';
const PLACEHOLDER_WEBHOOK_SECRET = 'your_webhook_secret';

/** Validate Razorpay key mode against configured PAYMENT_MODE (test vs live). */
function validateRazorpayConfig({
  paymentMode = process.env.PAYMENT_MODE || 'test',
  keyId = process.env.RAZORPAY_KEY_ID,
  keySecret = process.env.RAZORPAY_KEY_SECRET,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET,
  isProduction = process.env.NODE_ENV === 'production'
} = {}) {
  const mode = String(paymentMode || 'test').trim().toLowerCase();
  const cleanId = String(keyId || '').trim();
  const cleanSecret = String(keySecret || '').trim();
  const cleanWebhook = String(webhookSecret || '').trim();

  if (mode !== 'test' && mode !== 'live') {
    return { valid: false, configured: false, mode, error: 'PAYMENT_MODE must be "test" or "live".' };
  }

  const hasKeyId = Boolean(cleanId && cleanId !== PLACEHOLDER_KEY_ID && cleanId !== 'your_razorpay_key_id');
  const hasSecret = Boolean(cleanSecret && cleanSecret !== PLACEHOLDER_KEY_SECRET && cleanSecret !== 'your_razorpay_key_secret');
  const configured = hasKeyId && hasSecret;
  const webhookConfigured = Boolean(
    cleanWebhook &&
    cleanWebhook !== PLACEHOLDER_WEBHOOK_SECRET &&
    cleanWebhook !== 'your_webhook_secret_here'
  );

  if (!configured) {
    // Allow production startup when Razorpay is intentionally unconfigured in test mode
    // (Direct UPI & COD remain usable); refuse incomplete partial keys or live mode without keys.
    const partialKeys = hasKeyId !== hasSecret;
    return {
      valid: mode === 'test' && !partialKeys,
      configured: false,
      webhookConfigured,
      mode,
      error: partialKeys
        ? 'Both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set together.'
        : (mode === 'live'
          ? 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required when PAYMENT_MODE=live.'
          : 'Razorpay API keys are not configured.')
    };
  }

  const isTestKey = cleanId.startsWith('rzp_test_');
  const isLiveKey = cleanId.startsWith('rzp_live_');

  if (!isTestKey && !isLiveKey) {
    return {
      valid: false,
      configured: true,
      webhookConfigured,
      mode,
      error: 'RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_.'
    };
  }

  if (mode === 'live' && !isLiveKey) {
    return {
      valid: false,
      configured: true,
      webhookConfigured,
      mode,
      error: 'PAYMENT_MODE is "live" but RAZORPAY_KEY_ID is a test key. Refusing mismatched payment credentials.'
    };
  }

  if (mode === 'test' && !isTestKey) {
    return {
      valid: false,
      configured: true,
      webhookConfigured,
      mode,
      error: 'PAYMENT_MODE is "test" but RAZORPAY_KEY_ID is a live key. Refusing mismatched payment credentials.'
    };
  }

  if (isProduction && mode === 'live' && !webhookConfigured) {
    return {
      valid: false,
      configured: true,
      webhookConfigured: false,
      mode,
      error: 'RAZORPAY_WEBHOOK_SECRET is required when PAYMENT_MODE=live in production.'
    };
  }

  return {
    valid: true,
    configured: true,
    webhookConfigured,
    mode,
    error: null
  };
}

/** Verify Razorpay Standard Checkout signature using constant-time HMAC-SHA256. */
function verifyCheckoutSignature(orderId, paymentId, signature, secret) {
  if (typeof orderId !== 'string' || typeof paymentId !== 'string' || typeof signature !== 'string') {
    return false;
  }
  if (!secret || !orderId.trim() || !paymentId.trim()) return false;

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${orderId.trim()}|${paymentId.trim()}`)
    .digest('hex');

  return timingSafeEqualHex(expectedHex, signature);
}

/** Verify Razorpay webhook X-Razorpay-Signature against the exact raw request body bytes. */
function verifyWebhookSignature(rawBodyBuffer, signatureHeader, webhookSecret) {
  if (!Buffer.isBuffer(rawBodyBuffer) || typeof signatureHeader !== 'string' || !webhookSecret) {
    return false;
  }
  const cleanSig = signatureHeader.trim();
  if (!/^[a-f0-9]{64}$/i.test(cleanSig)) return false;

  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBodyBuffer)
    .digest('hex');

  return timingSafeEqualHex(expectedHex, cleanSig);
}

/**
 * Create a Razorpay REST client with strict timeouts and explicit error handling.
 * Supports dependency injection of fetchImpl for deterministic unit testing.
 */
function createRazorpayClient({
  keyId = process.env.RAZORPAY_KEY_ID,
  keySecret = process.env.RAZORPAY_KEY_SECRET,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET,
  paymentMode = process.env.PAYMENT_MODE || 'test',
  isProduction = process.env.NODE_ENV === 'production',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch
} = {}) {
  const cleanId = String(keyId || '').trim();
  const cleanSecret = String(keySecret || '').trim();
  const cleanWebhookSecret = String(webhookSecret || '').trim();
  const mode = String(paymentMode || 'test').trim().toLowerCase();

  function getConfigState() {
    return validateRazorpayConfig({
      paymentMode: mode,
      keyId: cleanId,
      keySecret: cleanSecret,
      webhookSecret: cleanWebhookSecret,
      isProduction
    });
  }

  function buildAuthHeader() {
    return 'Basic ' + Buffer.from(`${cleanId}:${cleanSecret}`).toString('base64');
  }

  async function requestJson(endpointPath, { method = 'GET', body } = {}) {
    const cfg = getConfigState();
    if (!cfg.configured) {
      const err = new Error(cfg.error || 'Razorpay is not configured.');
      err.code = 'RAZORPAY_NOT_CONFIGURED';
      err.statusCode = 503;
      throw err;
    }
    if (!cfg.valid) {
      const err = new Error(cfg.error || 'Invalid Razorpay configuration.');
      err.code = 'RAZORPAY_INVALID_CONFIG';
      err.statusCode = 503;
      throw err;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`https://api.razorpay.com/v1${endpointPath}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: buildAuthHeader()
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const err = new Error(`Razorpay API error (${res.status})`);
        err.code = 'RAZORPAY_API_ERROR';
        err.httpStatus = res.status;
        err.razorpayError = data?.error?.description || data?.error?.code || null;
        throw err;
      }
      return data;
    } catch (err) {
      if (err.name === 'AbortError') {
        const timeoutErr = new Error('Razorpay API request timed out.');
        timeoutErr.code = 'RAZORPAY_TIMEOUT';
        timeoutErr.statusCode = 504;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function createOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
    return requestJson('/orders', {
      method: 'POST',
      body: { amount: amountPaise, currency, receipt, notes }
    });
  }

  async function findOrdersByReceipt(receipt) {
    if (!receipt) return [];
    const data = await requestJson(`/orders?receipt=${encodeURIComponent(receipt)}&count=5`, {
      method: 'GET'
    });
    return Array.isArray(data?.items) ? data.items : [];
  }

  async function fetchOrder(orderId) {
    return requestJson(`/orders/${encodeURIComponent(orderId)}`, { method: 'GET' });
  }

  async function fetchPayment(paymentId) {
    return requestJson(`/payments/${encodeURIComponent(paymentId)}`, { method: 'GET' });
  }

  async function fetchOrderPayments(orderId) {
    const data = await requestJson(`/orders/${encodeURIComponent(orderId)}/payments`, { method: 'GET' });
    return Array.isArray(data?.items) ? data.items : [];
  }

  return {
    keyId: cleanId,
    webhookSecret: cleanWebhookSecret,
    paymentMode: mode,
    getConfigState,
    createOrder,
    findOrdersByReceipt,
    fetchOrder,
    fetchPayment,
    fetchOrderPayments,
    verifyCheckoutSignature: (orderId, paymentId, signature) =>
      verifyCheckoutSignature(orderId, paymentId, signature, cleanSecret),
    verifyWebhookSignature: (rawBodyBuffer, signatureHeader) =>
      verifyWebhookSignature(rawBodyBuffer, signatureHeader, cleanWebhookSecret)
  };
}

module.exports = {
  validateRazorpayConfig,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  createRazorpayClient
};
