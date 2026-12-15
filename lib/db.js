'use strict';

const dns = require('node:dns');
const { MongoClient, ServerApiVersion } = require('mongodb');
const { redactSecrets } = require('./security');

const DEFAULT_DB_NAME = 'adarsh_video_games';

function isPlaceholderMongoUri(uri) {
  const val = String(uri || '').trim();
  return (
    !val ||
    val === 'your_mongodb_connection_string' ||
    val.includes('<username>') ||
    val.includes('<password>')
  );
}

/** Check whether an error indicates MongoDB connectivity/readiness unavailability. */
function isDbUnavailableError(err) {
  if (!err) return false;
  if (err.code === 'DB_UNAVAILABLE' || err.code === 'DB_NOT_CONFIGURED') return true;
  const name = String(err.name || '');
  return (
    name === 'MongoServerSelectionError' ||
    name === 'MongoNetworkError' ||
    name === 'MongoNetworkTimeoutError' ||
    name === 'MongoWaitQueueTimeoutError' ||
    name === 'MongoNotConnectedError' ||
    name === 'MongoTopologyClosedError'
  );
}

/** Ensure all required collections and indexes exist (idempotent). */
async function ensureDatabaseIndexes(db) {
  const products = db.collection('products');
  await products.createIndexes([
    { key: { id: 1 }, name: 'uniq_product_id', unique: true },
    { key: { section: 1, visible: 1, sortOrder: 1 }, name: 'idx_section_visible_sort' }
  ]);

  const orders = db.collection('orders');
  await orders.createIndexes([
    { key: { orderId: 1 }, name: 'uniq_order_id', unique: true },
    {
      key: { idempotencyKey: 1 },
      name: 'uniq_order_idempotency',
      unique: true,
      partialFilterExpression: { idempotencyKey: { $type: 'string' } }
    },
    {
      key: { razorpayOrderId: 1 },
      name: 'uniq_rzp_order_id',
      unique: true,
      partialFilterExpression: { razorpayOrderId: { $type: 'string' } }
    },
    {
      key: { razorpayPaymentId: 1 },
      name: 'uniq_rzp_payment_id',
      unique: true,
      partialFilterExpression: { razorpayPaymentId: { $type: 'string' } }
    },
    {
      key: { manualUpiRef: 1 },
      name: 'uniq_manual_upi_ref',
      unique: true,
      partialFilterExpression: { manualUpiRef: { $type: 'string' } }
    },
    { key: { createdAt: -1 }, name: 'idx_orders_created_desc' },
    { key: { paymentStatus: 1, createdAt: -1 }, name: 'idx_orders_pay_status' },
    { key: { fulfilmentStatus: 1, createdAt: -1 }, name: 'idx_orders_fulfilment' },
    { key: { 'customer.phone': 1 }, name: 'idx_orders_phone' }
  ]);

  const paymentEvents = db.collection('payment_events');
  await paymentEvents.createIndexes([
    { key: { eventId: 1 }, name: 'uniq_payment_event_id', unique: true },
    { key: { razorpayOrderId: 1, receivedAt: -1 }, name: 'idx_event_rzp_order' },
    { key: { razorpayPaymentId: 1 }, name: 'idx_event_rzp_payment' }
  ]);

  const adminSessions = db.collection('admin_sessions');
  await adminSessions.createIndexes([
    { key: { jti: 1 }, name: 'uniq_admin_jti', unique: true },
    { key: { expiresAt: 1 }, name: 'ttl_admin_session_exp', expireAfterSeconds: 0 }
  ]);
}

/**
 * On some Windows setups Node's c-ares resolver defaults to 127.0.0.1, causing
 * mongodb+srv:// SRV lookups to fail with ECONNREFUSED. Fall back cleanly to public DNS
 * only when all configured resolvers are loopback.
 */
function ensureSrvResolvableDns(uri) {
  if (!String(uri || '').startsWith('mongodb+srv://')) return;
  try {
    const current = dns.getServers();
    const onlyLoopback = !current.length || current.every((s) => s === '127.0.0.1' || s === '::1');
    if (onlyLoopback) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
    }
  } catch {
    // Ignore if platform restricts changing DNS servers
  }
}

/**
 * Create a reusable MongoDB Atlas connection manager with timeouts, pooling,
 * index initialization, health checks, and graceful shutdown.
 */
function createMongoManager({
  uri = process.env.MONGODB_URI,
  dbName = process.env.MONGODB_DB_NAME || DEFAULT_DB_NAME,
  connectTimeoutMS = 10_000,
  serverSelectionTimeoutMS = 10_000,
  socketTimeoutMS = 20_000,
  maxPoolSize = 10
} = {}) {
  const cleanUri = String(uri || '').trim();
  const cleanDbName = String(dbName || DEFAULT_DB_NAME).trim() || DEFAULT_DB_NAME;

  let client = null;
  let db = null;
  let connectPromise = null;
  let indexesReady = false;

  function isConfigured() {
    return !isPlaceholderMongoUri(cleanUri);
  }

  async function connect() {
    if (!isConfigured()) {
      const err = new Error('MONGODB_URI is not configured.');
      err.code = 'DB_NOT_CONFIGURED';
      throw err;
    }

    if (db && indexesReady) return db;
    if (connectPromise) return connectPromise;

    connectPromise = (async () => {
      try {
        if (!client) {
          ensureSrvResolvableDns(cleanUri);
          client = new MongoClient(cleanUri, {
            maxPoolSize,
            minPoolSize: 0,
            maxIdleTimeMS: 60_000,
            connectTimeoutMS,
            serverSelectionTimeoutMS,
            socketTimeoutMS,
            retryWrites: true,
            serverApi: {
              version: ServerApiVersion.v1,
              strict: true,
              deprecationErrors: true
            }
          });
        }
        await client.connect();
        const database = client.db(cleanDbName);
        await database.command({ ping: 1 });
        if (!indexesReady) {
          await ensureDatabaseIndexes(database);
          indexesReady = true;
        }
        db = database;
        return db;
      } catch (err) {
        db = null;
        indexesReady = false;
        if (client) {
          await client.close().catch(() => {});
          client = null;
        }
        throw err;
      } finally {
        connectPromise = null;
      }
    })();

    return connectPromise;
  }

  async function getDb() {
    return connect();
  }

  async function ping(timeoutMs = 3000) {
    if (!isConfigured()) {
      return { ok: false, configured: false, reason: 'MONGODB_URI not configured' };
    }
    try {
      const database = await connect();
      await database.command({ ping: 1 }, { maxTimeMS: timeoutMs });
      return { ok: true, configured: true };
    } catch (err) {
      return { ok: false, configured: true, reason: redactSecrets(err.message) };
    }
  }

  async function close() {
    db = null;
    indexesReady = false;
    connectPromise = null;
    if (client) {
      const current = client;
      client = null;
      await current.close().catch(() => {});
    }
  }

  return {
    isConfigured,
    connect,
    getDb,
    ping,
    close,
    dbName: cleanDbName
  };
}

module.exports = {
  DEFAULT_DB_NAME,
  isPlaceholderMongoUri,
  isDbUnavailableError,
  ensureDatabaseIndexes,
  createMongoManager
};
