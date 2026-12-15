'use strict';

const crypto = require('node:crypto');
const { timingSafeEqualHex } = require('./security');

const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Create a durable admin session manager.
 * When MongoDB is available, session JTIs and revocations persist in `admin_sessions`
 * across server restarts; in offline dev mode, falls back to an in-memory map.
 */
function createAdminSessionManager({
  sessionSecret,
  ttlMs = DEFAULT_SESSION_TTL_MS,
  getDb = null
} = {}) {
  const secret = String(sessionSecret || '').trim();
  const memoryRevoked = new Map();

  function signPayload(payloadB64) {
    return crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
  }

  async function createSession() {
    const now = Date.now();
    const exp = now + ttlMs;
    const jti = crypto.randomBytes(16).toString('hex');
    const payloadB64 = Buffer.from(JSON.stringify({ jti, iat: now, exp }), 'utf8').toString('base64url');
    const sig = signPayload(payloadB64);

    if (getDb) {
      const db = await getDb();
      await db.collection('admin_sessions').insertOne({
        jti,
        createdAt: new Date(now),
        expiresAt: new Date(exp),
        revokedAt: null
      });
    }

    return { token: `${payloadB64}.${sig}`, jti, exp };
  }

  function parseAndVerifySignature(token) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigHex] = parts;
    if (!payloadB64 || !/^[a-f0-9]{64}$/i.test(sigHex)) return null;

    const expectedHex = signPayload(payloadB64);
    if (!timingSafeEqualHex(expectedHex, sigHex)) return null;

    try {
      const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      if (
        !parsed ||
        typeof parsed.jti !== 'string' ||
        !/^[a-f0-9]{16,64}$/.test(parsed.jti) ||
        typeof parsed.exp !== 'number' ||
        parsed.exp <= Date.now()
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async function verifySession(token) {
    const parsed = parseAndVerifySignature(token);
    if (!parsed) return false;
    if (memoryRevoked.has(parsed.jti)) return false;

    if (getDb) {
      const db = await getDb();
      const record = await db.collection('admin_sessions').findOne({ jti: parsed.jti });
      if (!record || record.revokedAt) return false;
      if (record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now()) return false;
    }

    return true;
  }

  async function revokeSession(token) {
    const parsed = parseAndVerifySignature(token);
    if (!parsed) return;

    const now = Date.now();
    if (memoryRevoked.size > 2000) {
      for (const [k, exp] of memoryRevoked.entries()) {
        if (exp <= now) memoryRevoked.delete(k);
      }
      if (memoryRevoked.size > 2000) memoryRevoked.clear();
    }
    memoryRevoked.set(parsed.jti, parsed.exp);

    if (getDb) {
      const db = await getDb();
      await db.collection('admin_sessions').updateOne(
        { jti: parsed.jti },
        { $set: { revokedAt: new Date(now) } }
      );
    }
  }

  return {
    ttlMs,
    createSession,
    verifySession,
    revokeSession
  };
}

module.exports = {
  DEFAULT_SESSION_TTL_MS,
  createAdminSessionManager
};
