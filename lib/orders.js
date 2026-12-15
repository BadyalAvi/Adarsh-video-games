'use strict';

const crypto = require('node:crypto');
const { stripControlChars, sha256Digest, timingSafeEqualString } = require('./security');

const PAYMENT_STATUSES = new Set([
  'pending',
  'authorized',
  'paid',
  'failed',
  'cancelled',
  'refunded',
  'partially_refunded'
]);

const FULFILMENT_STATUSES = new Set([
  'pending',
  'confirmed',
  'packed',
  'shipped',
  'completed',
  'cancelled'
]);

const NON_REGRESSIVE_PAID_STATES = new Set(['paid', 'refunded', 'partially_refunded']);

function generateInternalOrderId() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `AVG-${ymd}-${rnd}`;
}

function generateRazorpayReceipt() {
  return `avg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`.slice(0, 40);
}

function normalizeIdempotencyKey(raw) {
  if (typeof raw !== 'string') return null;
  const clean = stripControlChars(raw).trim();
  if (!clean) return null;
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(clean)) return { error: 'Invalid idempotency key format.' };
  return { value: clean };
}

function normalizeUtrRef(raw) {
  if (raw === undefined || raw === null) return { value: undefined };
  if (typeof raw !== 'string') return { error: 'UPI transaction reference must be text.' };
  const clean = stripControlChars(raw).trim().toUpperCase();
  if (!clean) return { value: undefined };
  if (!/^[A-Z0-9_-]{6,32}$/.test(clean)) {
    return { error: 'UPI UTR / Transaction Ref must be 6–32 alphanumeric characters.' };
  }
  return { value: clean };
}

function validateOptionalLocation(rawLoc) {
  if (rawLoc === undefined || rawLoc === null) return null;
  if (typeof rawLoc !== 'object' || Array.isArray(rawLoc)) return null;
  if (rawLoc.consented !== true) return null;
  const lat = Number(rawLoc.lat);
  const lng = Number(rawLoc.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  const latFixed = Number(lat.toFixed(6));
  const lngFixed = Number(lng.toFixed(6));
  return {
    lat: latFixed,
    lng: lngFixed,
    mapsUrl: `https://maps.google.com/?q=${latFixed},${lngFixed}`,
    consented: true,
    capturedAt: new Date().toISOString()
  };
}

/**
 * Validate customer info and compute authoritative cart & shipping amounts in integer paise.
 */
async function validateAndQuoteCheckout(
  body,
  catalogStore,
  { requireEmail = true, allowQuickUpi = false } = {}
) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid checkout payload.' };
  }

  const idemParsed = normalizeIdempotencyKey(body.idempotencyKey);
  if (idemParsed?.error) return { error: idemParsed.error };
  const idempotencyKey = idemParsed?.value || undefined;

  const rawCustomer = body.customer;
  if (!rawCustomer || typeof rawCustomer !== 'object' || Array.isArray(rawCustomer)) {
    return { error: 'Customer details are required.' };
  }

  const name = typeof rawCustomer.name === 'string' ? stripControlChars(rawCustomer.name).trim() : '';
  if (name.length < 2 || name.length > 80) {
    return { error: 'Please enter a valid full name (2–80 characters).' };
  }

  const email = typeof rawCustomer.email === 'string' ? stripControlChars(rawCustomer.email).trim() : '';
  if (requireEmail) {
    if (!email || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return { error: 'Please enter a valid email address.' };
    }
  } else if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))) {
    return { error: 'Please enter a valid email address.' };
  }

  const rawPhone = typeof rawCustomer.phone === 'string' ? stripControlChars(rawCustomer.phone).trim() : '';
  const phoneDigits = rawPhone.replace(/[\s()-]/g, '');
  if (!/^\+?\d{10,15}$/.test(phoneDigits)) {
    return { error: 'Please enter a valid 10–15 digit phone/WhatsApp number.' };
  }

  const fulfillment = rawCustomer.fulfillment === 'delivery' ? 'delivery' : 'pickup';
  const address = typeof rawCustomer.address === 'string'
    ? stripControlChars(rawCustomer.address).trim()
    : '';
  let pinCode = typeof rawCustomer.pinCode === 'string'
    ? stripControlChars(rawCustomer.pinCode).trim()
    : '';

  if (fulfillment === 'delivery') {
    if (address.length < 5 || address.length > 200) {
      return { error: 'Please enter a valid delivery address (5–200 characters).' };
    }
    if (!pinCode) {
      const embeddedPin = /\b([1-9]\d{5})\b/.exec(address);
      if (embeddedPin) pinCode = embeddedPin[1];
    }
    if (!/^[1-9]\d{5}$/.test(pinCode)) {
      return { error: 'Please enter a valid 6-digit Indian PIN code for Pan-India delivery.' };
    }
  } else if (pinCode && !/^[1-9]\d{5}$/.test(pinCode)) {
    return { error: 'PIN code must be 6 digits.' };
  }

  const location = validateOptionalLocation(rawCustomer.location);

  if (allowQuickUpi && body.mode === 'quick') {
    const quickAmt = Number(body.quickAmountINR);
    if (!Number.isInteger(quickAmt) || quickAmt < 1 || quickAmt > 500000) {
      return { error: 'Quick payment amount must be a whole rupee amount between ₹1 and ₹5,00,000.' };
    }
    const quickNote = typeof body.quickNote === 'string' ? stripControlChars(body.quickNote).trim() : '';
    if (quickNote.length < 2 || quickNote.length > 100) {
      return { error: 'Please enter the item name or service details (2–100 characters).' };
    }
    const subtotalPaise = quickAmt * 100;
    return {
      idempotencyKey,
      isQuickUpi: true,
      manualUpiNote: quickNote,
      items: [
        {
          productId: 'quick-store-counter',
          name: quickNote,
          brand: 'Adarsh Store Counter',
          category: 'Service / Custom',
          qty: 1,
          unitPriceINR: quickAmt,
          unitPricePaise: subtotalPaise,
          lineTotalPaise: subtotalPaise,
          shippingINR: 0
        }
      ],
      subtotalPaise,
      shippingPaise: 0,
      totalPaise: subtotalPaise,
      subtotalINR: quickAmt,
      shippingINR: 0,
      totalINR: quickAmt,
      cartFingerprint: `quick:${quickNote}:${subtotalPaise}:${fulfillment}`,
      customer: {
        name,
        email: email || null,
        phone: phoneDigits,
        fulfillment,
        address: address.slice(0, 200),
        pinCode: pinCode || '',
        location
      }
    };
  }

  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 10) {
    return { error: 'Cart must contain between 1 and 10 items.' };
  }

  const mergedQuantities = new Map();
  let totalQty = 0;
  const resolvedProducts = new Map();

  for (const entry of body.items) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { error: 'Invalid cart item format.' };
    }
    const id = typeof entry.id === 'string' ? stripControlChars(entry.id).trim().toLowerCase() : '';
    if (!id) {
      return { error: 'Invalid product ID in cart.' };
    }
    let product = resolvedProducts.get(id);
    if (!product) {
      product = await catalogStore.getCheckoutItem(id);
      if (!product) {
        return { error: 'One or more selected products are currently unavailable, hidden, or enquiry-only.' };
      }
      resolvedProducts.set(id, product);
    }
    const qty = entry.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > 5) {
      return { error: 'Quantity per item must be between 1 and 5.' };
    }
    const nextQty = (mergedQuantities.get(id) || 0) + qty;
    if (nextQty > 5) {
      return { error: 'Maximum 5 units allowed per item.' };
    }
    totalQty += qty;
    if (totalQty > 15) {
      return { error: 'Maximum 15 total items allowed per order.' };
    }
    mergedQuantities.set(id, nextQty);
  }

  const resolvedItems = [];
  let subtotalPaise = 0;
  let maxItemShippingINR = 0;

  for (const [id, qty] of mergedQuantities.entries()) {
    const product = resolvedProducts.get(id);
    const unitPricePaise = Math.round(product.priceINR * 100);
    const lineTotalPaise = unitPricePaise * qty;
    const itemShipINR = Number.isInteger(product.shippingINR) && product.shippingINR > 0 ? product.shippingINR : 0;
    if (itemShipINR > maxItemShippingINR) {
      maxItemShippingINR = itemShipINR;
    }
    subtotalPaise += lineTotalPaise;
    resolvedItems.push({
      productId: product.id,
      id: product.id,
      name: product.name,
      brand: product.brand || '',
      category: product.category,
      qty,
      unitPriceINR: product.priceINR,
      unitPricePaise,
      lineTotalINR: product.priceINR * qty,
      lineTotalPaise,
      shippingINR: itemShipINR
    });
  }

  const shippingINR = fulfillment === 'delivery' ? maxItemShippingINR : 0;
  const shippingPaise = shippingINR * 100;
  const totalPaise = subtotalPaise + shippingPaise;
  const totalINR = Math.round(totalPaise / 100);
  const subtotalINR = Math.round(subtotalPaise / 100);
  const fingerprint = resolvedItems
    .map((i) => `${i.productId}x${i.qty}@${i.unitPricePaise}`)
    .sort()
    .join('|') + `|${fulfillment}|${totalPaise}`;

  return {
    idempotencyKey,
    isQuickUpi: false,
    manualUpiNote: null,
    items: resolvedItems,
    subtotalPaise,
    shippingPaise,
    totalPaise,
    subtotalINR,
    shippingINR,
    totalINR,
    cartFingerprint: fingerprint,
    customer: {
      name,
      email: email || null,
      phone: phoneDigits,
      fulfillment,
      address: fulfillment === 'delivery' ? address : '',
      pinCode: pinCode || '',
      location
    }
  };
}

function makeAuditEntry(actor, action, details) {
  return {
    at: new Date().toISOString(),
    actor,
    action,
    details: String(details || '').slice(0, 300)
  };
}

function isDuplicateKeyError(err) {
  return Boolean(err && (err.code === 11000 || String(err.message || '').includes('E11000')));
}

function sanitizeOrderForAdmin(doc) {
  if (!doc) return null;
  const { _id, clientAccessTokenHash, ...rest } = doc;
  return rest;
}

function sanitizeOrderForCustomerStatus(doc) {
  if (!doc) return null;
  return {
    internalOrderId: doc.orderId,
    orderId: doc.razorpayOrderId || doc.orderId,
    razorpayOrderId: doc.razorpayOrderId || null,
    paymentId: doc.razorpayPaymentId || null,
    receipt: doc.razorpayReceipt || doc.orderId,
    paymentMethod: doc.paymentMethod,
    paymentStatus: doc.paymentStatus,
    fulfilmentStatus: doc.fulfilmentStatus,
    subtotalINR: Math.round((doc.subtotalPaise || 0) / 100),
    shippingINR: Math.round((doc.shippingPaise || 0) / 100),
    amountINR: Math.round((doc.totalPaise || 0) / 100),
    totalPaise: doc.totalPaise,
    fulfillment: doc.customer?.fulfillment || 'pickup',
    items: Array.isArray(doc.items)
      ? doc.items.map((i) => ({
        id: i.productId || i.id,
        name: i.name,
        qty: i.qty,
        unitPriceINR: i.unitPriceINR,
        lineTotalINR: Math.round((i.lineTotalPaise || 0) / 100)
      }))
      : [],
    verified: doc.paymentStatus === 'paid',
    pendingCapture: doc.paymentStatus === 'authorized',
    paymentConfirmedAt: doc.paymentConfirmedAt || null,
    createdAt: doc.createdAt
  };
}

/**
 * Create the durable Order & Payment store backed by MongoDB collections (`orders`, `payment_events`).
 */
function createMongoOrderStore({ getDb } = {}) {
  async function getCollections() {
    const db = await getDb();
    return {
      orders: db.collection('orders'),
      events: db.collection('payment_events')
    };
  }

  /** Create or recover a draft Razorpay order durably before/around calling Razorpay API. */
  async function initiateRazorpayOrder(quote, razorpay) {
    const { orders } = await getCollections();
    const now = new Date();

    if (quote.idempotencyKey) {
      const existing = await orders.findOne({ idempotencyKey: quote.idempotencyKey });
      if (existing) {
        if (existing.cartFingerprint !== quote.cartFingerprint) {
          return {
            status: 409,
            error: 'Checkout bag changed during this attempt. Refresh and try again.'
          };
        }
        if (existing.paymentStatus === 'paid') {
          return {
            status: 409,
            alreadyPaid: true,
            order: sanitizeOrderForCustomerStatus(existing),
            error: `Order ${existing.orderId} is already paid.`
          };
        }
        if (existing.paymentStatus === 'authorized') {
          return {
            status: 409,
            pendingCapture: true,
            order: sanitizeOrderForCustomerStatus(existing),
            error: `Payment for order ${existing.orderId} is authorized and awaiting capture confirmation. Please do not pay again.`
          };
        }

        if (existing.razorpayOrderId) {
          // Check Razorpay in case customer actually completed payment in a closed browser window!
          try {
            const rzpPayments = await razorpay.fetchOrderPayments(existing.razorpayOrderId);
            const captured = rzpPayments.find((p) => p.status === 'captured' && p.captured === true);
            if (captured && captured.amount === existing.totalPaise && captured.currency === 'INR') {
              const reconciled = await markOrderPaidFromGateway(existing.orderId, captured, 'system', 'Recovered captured payment on retry');
              return {
                status: 409,
                alreadyPaid: true,
                order: sanitizeOrderForCustomerStatus(reconciled),
                error: `Order ${existing.orderId} was already paid.`
              };
            }
          } catch {
            // If gateway check fails transiently, reuse the existing unpaid Razorpay order ID safely.
          }

          return {
            status: 200,
            reused: true,
            doc: existing,
            statusToken: null
          };
        }

        // Previous attempt failed/timed out before saving razorpayOrderId: check Razorpay by receipt first!
        try {
          const foundByReceipt = await razorpay.findOrdersByReceipt(existing.razorpayReceipt);
          const matching = foundByReceipt.find(
            (o) => typeof o.id === 'string' && o.id.startsWith('order_') && o.amount === existing.totalPaise && o.currency === 'INR'
          );
          if (matching) {
            await orders.updateOne(
              { orderId: existing.orderId },
              {
                $set: { razorpayOrderId: matching.id, updatedAt: new Date() },
                $push: { auditTrail: makeAuditEntry('system', 'razorpay_order_recovered', `Recovered Razorpay order ${matching.id} after timeout`) }
              }
            );
            const updated = await orders.findOne({ orderId: existing.orderId });
            return { status: 200, reused: true, doc: updated, statusToken: null };
          }
        } catch (err) {
          return {
            status: err.statusCode || 502,
            error: 'Previous payment attempt status is uncertain. Please wait a few seconds and try again.'
          };
        }

        // No order existed on Razorpay yet; create using the exact same receipt!
        const createdRzp = await createAndAttachRazorpayOrder(orders, existing, quote, razorpay);
        return createdRzp;
      }
    }

    const orderId = generateInternalOrderId();
    const razorpayReceipt = generateRazorpayReceipt();
    const statusToken = crypto.randomBytes(24).toString('hex');
    const clientAccessTokenHash = sha256Digest(statusToken).toString('hex');

    const draftDoc = {
      orderId,
      ...(quote.idempotencyKey ? { idempotencyKey: quote.idempotencyKey } : {}),
      paymentMethod: 'razorpay',
      paymentStatus: 'pending',
      fulfilmentStatus: 'pending',
      customer: quote.customer,
      items: quote.items,
      currency: 'INR',
      subtotalPaise: quote.subtotalPaise,
      shippingPaise: quote.shippingPaise,
      totalPaise: quote.totalPaise,
      totalINR: quote.totalINR,
      amountRefundedPaise: 0,
      cartFingerprint: quote.cartFingerprint,
      razorpayReceipt,
      razorpaySignatureVerified: false,
      razorpayPaymentDetails: null,
      manualUpiNote: null,
      receiptProof: null,
      communication: {
        whatsappPrepared: false,
        whatsappOpenedByClientAt: null,
        whatsappDeliveryStatus: 'not_applicable'
      },
      isQuickUpi: false,
      clientAccessTokenHash,
      paymentConfirmedAt: null,
      createdAt: now,
      updatedAt: now,
      auditTrail: [
        makeAuditEntry('customer', 'order_created', `Created Razorpay checkout draft (${orderId}, total ₹${quote.totalINR})`)
      ]
    };

    try {
      await orders.insertOne(draftDoc);
    } catch (err) {
      if (isDuplicateKeyError(err) && quote.idempotencyKey) {
        return initiateRazorpayOrder(quote, razorpay);
      }
      throw err;
    }

    const attached = await createAndAttachRazorpayOrder(orders, draftDoc, quote, razorpay);
    if (attached.status === 200) {
      attached.statusToken = statusToken;
    }
    return attached;
  }

  async function createAndAttachRazorpayOrder(orders, draftDoc, quote, razorpay) {
    const itemsSummary = quote.items.map((i) => `${i.name} x${i.qty}`).join(', ').slice(0, 200);
    let orderData;
    try {
      orderData = await razorpay.createOrder({
        amountPaise: draftDoc.totalPaise,
        currency: 'INR',
        receipt: draftDoc.razorpayReceipt,
        notes: {
          store: 'Adarsh Video Games',
          internal_order_id: draftDoc.orderId,
          customer_name: quote.customer.name,
          fulfillment: quote.customer.fulfillment,
          items: itemsSummary
        }
      });
    } catch (err) {
      await orders.updateOne(
        { orderId: draftDoc.orderId },
        {
          $set: { updatedAt: new Date() },
          $push: { auditTrail: makeAuditEntry('system', 'razorpay_create_failed', err.code || err.message) }
        }
      ).catch(() => {});
      if (err.code === 'RAZORPAY_TIMEOUT') {
        return {
          status: 504,
          error: 'Payment gateway timed out. Please retry in a moment without duplicating payment.'
        };
      }
      return {
        status: err.statusCode || 502,
        error: 'Unable to initiate payment right now. Please try again or contact the store.'
      };
    }

    if (
      !orderData ||
      typeof orderData.id !== 'string' ||
      !orderData.id.startsWith('order_') ||
      orderData.amount !== draftDoc.totalPaise ||
      orderData.currency !== 'INR'
    ) {
      return {
        status: 502,
        error: 'Payment gateway returned an inconsistent order. Please try again.'
      };
    }

    await orders.updateOne(
      { orderId: draftDoc.orderId },
      {
        $set: {
          razorpayOrderId: orderData.id,
          updatedAt: new Date()
        },
        $push: {
          auditTrail: makeAuditEntry('system', 'razorpay_order_attached', `Linked Razorpay order ${orderData.id}`)
        }
      }
    );

    const updatedDoc = await orders.findOne({ orderId: draftDoc.orderId });
    return { status: 200, reused: false, doc: updatedDoc };
  }

  async function markOrderPaidFromGateway(orderId, paymentEntity, actor, note, signatureVerified = null) {
    const { orders } = await getCollections();
    const existing = await orders.findOne({ orderId });
    if (!existing) return null;

    if (NON_REGRESSIVE_PAID_STATES.has(existing.paymentStatus)) {
      if (signatureVerified && !existing.razorpaySignatureVerified) {
        await orders.updateOne(
          { orderId },
          {
            $set: { razorpaySignatureVerified: true, updatedAt: new Date() },
            $push: { auditTrail: makeAuditEntry(actor, 'signature_confirmed', note) }
          }
        );
        return orders.findOne({ orderId });
      }
      return existing;
    }

    const now = new Date();
    const updateDoc = {
      $set: {
        paymentStatus: 'paid',
        razorpayPaymentId: paymentEntity.id,
        paymentConfirmedAt: existing.paymentConfirmedAt || now,
        fulfilmentStatus: existing.fulfilmentStatus === 'pending' ? 'confirmed' : existing.fulfilmentStatus,
        razorpayPaymentDetails: {
          method: paymentEntity.method || null,
          status: paymentEntity.status || 'captured',
          captured: Boolean(paymentEntity.captured),
          amountPaise: paymentEntity.amount || existing.totalPaise,
          errorCode: null,
          errorDescription: null
        },
        updatedAt: now
      },
      $push: {
        auditTrail: makeAuditEntry(actor, 'payment_captured', `${note} (${paymentEntity.id})`)
      }
    };
    if (signatureVerified !== null) {
      updateDoc.$set.razorpaySignatureVerified = Boolean(signatureVerified);
    }

    await orders.updateOne({ orderId }, updateDoc);
    return orders.findOne({ orderId });
  }

  /** Verify Razorpay checkout callback signature + authoritative payment capture status. */
  async function verifyRazorpayCheckout({ razorpayOrderId, razorpayPaymentId, signature }, razorpay) {
    if (!razorpay.verifyCheckoutSignature(razorpayOrderId, razorpayPaymentId, signature)) {
      return { status: 400, error: 'Payment signature verification failed.' };
    }

    const { orders } = await getCollections();
    const order = await orders.findOne({ razorpayOrderId });
    if (!order) {
      return { status: 404, error: 'Order not found.' };
    }

    const otherWithPayment = await orders.findOne({ razorpayPaymentId });
    if (otherWithPayment && otherWithPayment.orderId !== order.orderId) {
      return { status: 409, error: 'This payment ID is already linked to a different order.' };
    }

    if (order.paymentStatus === 'paid') {
      if (order.razorpayPaymentId && order.razorpayPaymentId !== razorpayPaymentId) {
        return { status: 409, error: 'This order has already been settled with a different payment.' };
      }
      const updated = await markOrderPaidFromGateway(
        order.orderId,
        { id: razorpayPaymentId, status: 'captured', captured: true, amount: order.totalPaise },
        'customer',
        'Idempotent checkout verification',
        true
      );
      return {
        status: 200,
        verified: true,
        alreadyVerified: true,
        order: updated
      };
    }

    if (order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded') {
      return { status: 409, error: 'This payment has already been refunded.' };
    }

    let payment;
    try {
      payment = await razorpay.fetchPayment(razorpayPaymentId);
    } catch (err) {
      return {
        status: err.statusCode || 502,
        error: 'Could not confirm payment capture status with Razorpay. Please click Verify Again or contact support with your Payment ID.'
      };
    }

    if (
      !payment ||
      payment.id !== razorpayPaymentId ||
      payment.order_id !== razorpayOrderId ||
      payment.currency !== 'INR' ||
      payment.amount !== order.totalPaise
    ) {
      await orders.updateOne(
        { orderId: order.orderId },
        {
          $set: { updatedAt: new Date() },
          $push: {
            auditTrail: makeAuditEntry(
              'system',
              'payment_mismatch_rejected',
              `Mismatched payment details from Razorpay (${razorpayPaymentId})`
            )
          }
        }
      );
      return { status: 400, error: 'Payment amount, currency, or order mismatch.' };
    }

    if (payment.status === 'captured' && payment.captured === true) {
      try {
        const paidOrder = await markOrderPaidFromGateway(
          order.orderId,
          payment,
          'customer',
          'Verified signature and Razorpay capture',
          true
        );
        return { status: 200, verified: true, alreadyVerified: false, order: paidOrder };
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          return { status: 409, error: 'This payment ID is already associated with an order.' };
        }
        throw err;
      }
    }

    if (payment.status === 'authorized') {
      await orders.updateOne(
        { orderId: order.orderId, paymentStatus: { $nin: Array.from(NON_REGRESSIVE_PAID_STATES) } },
        {
          $set: {
            paymentStatus: 'authorized',
            razorpayPaymentId,
            razorpaySignatureVerified: true,
            razorpayPaymentDetails: {
              method: payment.method || null,
              status: payment.status,
              captured: false,
              amountPaise: payment.amount,
              errorCode: null,
              errorDescription: null
            },
            updatedAt: new Date()
          },
          $push: {
            auditTrail: makeAuditEntry('customer', 'payment_authorized_uncaptured', `Authorized (${razorpayPaymentId}), awaiting capture`)
          }
        }
      );
      const refreshed = await orders.findOne({ orderId: order.orderId });
      return {
        status: 202,
        verified: false,
        pendingCapture: true,
        order: refreshed,
        error: 'Payment is authorized and awaiting bank capture confirmation. Please do not pay again.'
      };
    }

    if (payment.status === 'failed') {
      await orders.updateOne(
        { orderId: order.orderId, paymentStatus: { $in: ['pending', 'authorized', 'failed'] } },
        {
          $set: {
            paymentStatus: 'failed',
            razorpayPaymentDetails: {
              method: payment.method || null,
              status: 'failed',
              captured: false,
              amountPaise: payment.amount,
              errorCode: payment.error_code || null,
              errorDescription: payment.error_description || null
            },
            updatedAt: new Date()
          },
          $push: {
            auditTrail: makeAuditEntry('customer', 'payment_failed', `${razorpayPaymentId}: ${payment.error_description || 'failed'}`)
          }
        }
      );
      return { status: 400, error: payment.error_description || 'Payment failed at gateway.' };
    }

    if (payment.status === 'refunded') {
      const refundedPaise = Number.isInteger(payment.amount_refunded) ? payment.amount_refunded : order.totalPaise;
      const refundStatus = refundedPaise >= order.totalPaise ? 'refunded' : 'partially_refunded';
      await orders.updateOne(
        { orderId: order.orderId },
        {
          $set: {
            paymentStatus: refundStatus,
            razorpayPaymentId,
            amountRefundedPaise: refundedPaise,
            updatedAt: new Date()
          },
          $push: {
            auditTrail: makeAuditEntry('system', 'payment_refunded_on_verify', `Payment ${razorpayPaymentId} status is ${refundStatus}`)
          }
        }
      );
      return { status: 409, error: 'Payment has already been refunded.' };
    }

    return { status: 400, error: `Unexpected payment status (${payment.status}).` };
  }

  /** Process and deduplicate an authenticated Razorpay webhook event durably. */
  async function processRazorpayWebhook({ eventId, payload }) {
    const { orders, events } = await getCollections();
    const eventType = String(payload?.event || 'unknown').slice(0, 64);
    const payEntity = payload?.payload?.payment?.entity || null;
    const orderEntity = payload?.payload?.order?.entity || null;
    const refundEntity = payload?.payload?.refund?.entity || null;

    const rzpOrderId = payEntity?.order_id || orderEntity?.id || null;
    const rzpPaymentId = payEntity?.id || refundEntity?.payment_id || null;
    const now = new Date();

    // Atomic event deduplication via unique index on eventId
    let shouldProcess = false;
    try {
      await events.insertOne({
        eventId,
        eventType,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPaymentId,
        status: 'processing',
        receivedAt: now,
        processedAt: null,
        error: null
      });
      shouldProcess = true;
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      const existingEvent = await events.findOne({ eventId });
      if (existingEvent && existingEvent.status === 'processed') {
        return { duplicate: true, eventId, eventType };
      }
      // Recover if a prior worker crashed/failed mid-processing
      const claimed = await events.findOneAndUpdate(
        { eventId, status: 'failed' },
        { $set: { status: 'processing', retriedAt: now } },
        { returnDocument: 'after' }
      );
      const claimedDoc = claimed?.value || claimed;
      if (!claimedDoc || claimedDoc.status !== 'processing') {
        return { duplicate: true, eventId, eventType };
      }
      shouldProcess = true;
    }

    if (!shouldProcess) {
      return { duplicate: true, eventId, eventType };
    }

    try {
      let order = null;
      if (rzpOrderId) {
        order = await orders.findOne({ razorpayOrderId: rzpOrderId });
      } else if (rzpPaymentId) {
        order = await orders.findOne({ razorpayPaymentId: rzpPaymentId });
      }

      if (!order) {
        await events.updateOne(
          { eventId },
          { $set: { status: 'processed', note: 'No matching local order', processedAt: new Date() } }
        );
        return { duplicate: false, ignored: true, eventId, eventType };
      }

      if (eventType === 'payment.captured') {
        if (
          !payEntity ||
          payEntity.currency !== 'INR' ||
          payEntity.amount !== order.totalPaise ||
          payEntity.captured !== true
        ) {
          await events.updateOne(
            { eventId },
            { $set: { status: 'processed', note: 'Amount/currency mismatch ignored', processedAt: new Date() } }
          );
          await orders.updateOne(
            { orderId: order.orderId },
            { $push: { auditTrail: makeAuditEntry('razorpay_webhook', 'webhook_mismatch', `Ignored ${eventType} (${eventId}) due to amount/currency mismatch`) } }
          );
          return { duplicate: false, mismatch: true, eventId, eventType };
        }
        await markOrderPaidFromGateway(
          order.orderId,
          payEntity,
          'razorpay_webhook',
          `Webhook ${eventType} (${eventId})`
        );
      } else if (eventType === 'order.paid') {
        const amountPaid = orderEntity?.amount_paid ?? payEntity?.amount;
        const curr = orderEntity?.currency || payEntity?.currency;
        if (curr !== 'INR' || typeof amountPaid !== 'number' || amountPaid < order.totalPaise) {
          await events.updateOne(
            { eventId },
            { $set: { status: 'processed', note: 'order.paid mismatch ignored', processedAt: new Date() } }
          );
          return { duplicate: false, mismatch: true, eventId, eventType };
        }
        const effectivePay = payEntity && payEntity.id
          ? { ...payEntity, captured: true, status: payEntity.status || 'captured' }
          : {
            id: order.razorpayPaymentId || `order_paid_${order.razorpayOrderId}`,
            status: 'captured',
            captured: true,
            amount: amountPaid,
            method: payEntity?.method || null
          };
        await markOrderPaidFromGateway(
          order.orderId,
          effectivePay,
          'razorpay_webhook',
          `Webhook order.paid (${eventId})`
        );
      } else if (eventType === 'payment.authorized') {
        if (payEntity && payEntity.currency === 'INR' && payEntity.amount === order.totalPaise) {
          await orders.updateOne(
            { orderId: order.orderId, paymentStatus: 'pending' },
            {
              $set: {
                paymentStatus: 'authorized',
                razorpayPaymentId: payEntity.id,
                razorpayPaymentDetails: {
                  method: payEntity.method || null,
                  status: 'authorized',
                  captured: false,
                  amountPaise: payEntity.amount,
                  errorCode: null,
                  errorDescription: null
                },
                updatedAt: new Date()
              },
              $push: {
                auditTrail: makeAuditEntry('razorpay_webhook', 'payment_authorized', `Webhook payment.authorized (${payEntity.id})`)
              }
            }
          );
        }
      } else if (eventType === 'payment.failed') {
        // Never regress a paid or refunded order because of an out-of-order failed payment event!
        await orders.updateOne(
          { orderId: order.orderId, paymentStatus: { $in: ['pending', 'authorized'] } },
          {
            $set: {
              paymentStatus: 'failed',
              razorpayPaymentDetails: {
                method: payEntity?.method || null,
                status: 'failed',
                captured: false,
                amountPaise: payEntity?.amount ?? null,
                errorCode: payEntity?.error_code || null,
                errorDescription: payEntity?.error_description || null
              },
              updatedAt: new Date()
            },
            $push: {
              auditTrail: makeAuditEntry(
                'razorpay_webhook',
                'payment_failed',
                `Webhook payment.failed (${payEntity?.id || 'unknown'}): ${payEntity?.error_description || 'failed'}`
              )
            }
          }
        );
      } else if (eventType === 'refund.created' || eventType === 'refund.processed' || eventType === 'refund.failed') {
        const wasCaptured = payEntity ? payEntity.captured !== false : NON_REGRESSIVE_PAID_STATES.has(order.paymentStatus);
        if (eventType === 'refund.failed') {
          await orders.updateOne(
            { orderId: order.orderId },
            {
              $set: { updatedAt: new Date() },
              $push: { auditTrail: makeAuditEntry('razorpay_webhook', 'refund_failed', `Refund failed (${refundEntity?.id || eventId})`) }
            }
          );
        } else if (wasCaptured) {
          const totalRefunded = Number.isInteger(payEntity?.amount_refunded)
            ? payEntity.amount_refunded
            : Math.min(order.totalPaise, (order.amountRefundedPaise || 0) + (refundEntity?.amount || 0));
          const nextStatus = totalRefunded >= order.totalPaise ? 'refunded' : 'partially_refunded';
          await orders.updateOne(
            { orderId: order.orderId },
            {
              $set: {
                paymentStatus: nextStatus,
                amountRefundedPaise: totalRefunded,
                updatedAt: new Date()
              },
              $push: {
                auditTrail: makeAuditEntry(
                  'razorpay_webhook',
                  eventType,
                  `Refund ${refundEntity?.id || ''} (${Math.round((refundEntity?.amount || 0) / 100)} INR); status=${nextStatus}`
                )
              }
            }
          );
        } else {
          // Auto-refund of an uncaptured authorized payment: cancel if not paid
          await orders.updateOne(
            { orderId: order.orderId, paymentStatus: { $nin: Array.from(NON_REGRESSIVE_PAID_STATES) } },
            {
              $set: { paymentStatus: 'cancelled', updatedAt: new Date() },
              $push: {
                auditTrail: makeAuditEntry('razorpay_webhook', 'auto_refund_uncaptured', `Uncaptured authorization auto-refunded (${eventId})`)
              }
            }
          );
        }
      }

      await events.updateOne(
        { eventId },
        { $set: { status: 'processed', processedAt: new Date() } }
      );
      return { duplicate: false, eventId, eventType, orderId: order.orderId };
    } catch (err) {
      await events.updateOne(
        { eventId },
        { $set: { status: 'failed', error: String(err.message || 'Processing error').slice(0, 200) } }
      ).catch(() => {});
      throw err;
    }
  }

  /** Reconcile an uncertain Razorpay order directly against Razorpay's authoritative API. */
  async function reconcileRazorpayOrder(orderId, razorpay, actor = 'admin') {
    const { orders } = await getCollections();
    const order = await orders.findOne({ orderId });
    if (!order) return { status: 404, error: 'Order not found.' };
    if (order.paymentMethod !== 'razorpay' || !order.razorpayOrderId) {
      return { status: 400, error: 'Only Razorpay orders with a gateway order ID can be reconciled.' };
    }

    const [rzpOrder, rzpPayments] = await Promise.all([
      razorpay.fetchOrder(order.razorpayOrderId),
      razorpay.fetchOrderPayments(order.razorpayOrderId)
    ]);

    const matchingPayments = rzpPayments.filter(
      (p) => p.currency === 'INR' && p.amount === order.totalPaise
    );

    const refundedPay = matchingPayments.find((p) => p.status === 'refunded' || (p.amount_refunded > 0 && p.captured));
    const capturedPay = matchingPayments.find((p) => p.status === 'captured' && p.captured === true);
    const authorizedPay = matchingPayments.find((p) => p.status === 'authorized');
    const failedPay = matchingPayments.find((p) => p.status === 'failed');

    if (refundedPay && refundedPay.amount_refunded > 0) {
      const nextStatus = refundedPay.amount_refunded >= order.totalPaise ? 'refunded' : 'partially_refunded';
      await orders.updateOne(
        { orderId },
        {
          $set: {
            paymentStatus: nextStatus,
            razorpayPaymentId: refundedPay.id,
            amountRefundedPaise: refundedPay.amount_refunded,
            paymentConfirmedAt: order.paymentConfirmedAt || new Date(),
            razorpayPaymentDetails: {
              method: refundedPay.method || null,
              status: refundedPay.status,
              captured: Boolean(refundedPay.captured),
              amountPaise: refundedPay.amount,
              errorCode: null,
              errorDescription: null
            },
            updatedAt: new Date()
          },
          $push: {
            auditTrail: makeAuditEntry(actor, 'reconciled_with_razorpay', `Synced refund state (${nextStatus}) from payment ${refundedPay.id}`)
          }
        }
      );
    } else if (capturedPay) {
      await markOrderPaidFromGateway(
        orderId,
        capturedPay,
        actor,
        `Reconciled captured payment via Razorpay API (order status: ${rzpOrder?.status || 'paid'})`
      );
    } else if (authorizedPay && !NON_REGRESSIVE_PAID_STATES.has(order.paymentStatus)) {
      await orders.updateOne(
        { orderId },
        {
          $set: {
            paymentStatus: 'authorized',
            razorpayPaymentId: authorizedPay.id,
            razorpayPaymentDetails: {
              method: authorizedPay.method || null,
              status: 'authorized',
              captured: false,
              amountPaise: authorizedPay.amount,
              errorCode: null,
              errorDescription: null
            },
            updatedAt: new Date()
          },
          $push: {
            auditTrail: makeAuditEntry(actor, 'reconciled_with_razorpay', `Payment ${authorizedPay.id} is authorized (not captured yet)`)
          }
        }
      );
    } else if (failedPay && (order.paymentStatus === 'pending' || order.paymentStatus === 'authorized')) {
      await orders.updateOne(
        { orderId },
        {
          $set: {
            paymentStatus: 'failed',
            razorpayPaymentDetails: {
              method: failedPay.method || null,
              status: 'failed',
              captured: false,
              amountPaise: failedPay.amount,
              errorCode: failedPay.error_code || null,
              errorDescription: failedPay.error_description || null
            },
            updatedAt: new Date()
          },
          $push: {
            auditTrail: makeAuditEntry(actor, 'reconciled_with_razorpay', `Latest gateway attempt failed (${failedPay.id})`)
          }
        }
      );
    } else {
      await orders.updateOne(
        { orderId },
        {
          $set: { updatedAt: new Date() },
          $push: {
            auditTrail: makeAuditEntry(actor, 'reconciled_with_razorpay', `Checked Razorpay (${rzpOrder?.status || 'created'}), no change`)
          }
        }
      );
    }

    const updated = await orders.findOne({ orderId });
    return { status: 200, order: sanitizeOrderForAdmin(updated) };
  }

  /** Create a persistent Manual UPI QR order (never auto-marked paid). */
  async function createManualUpiOrder(quote, { utr, receiptProof = null } = {}) {
    const { orders } = await getCollections();
    const utrRes = normalizeUtrRef(utr);
    if (utrRes.error) return { status: 400, error: utrRes.error };
    const cleanUtr = utrRes.value;

    if (quote.idempotencyKey) {
      const existing = await orders.findOne({ idempotencyKey: quote.idempotencyKey });
      if (existing) {
        return {
          status: 200,
          reused: true,
          order: sanitizeOrderForAdmin(existing)
        };
      }
    }

    if (cleanUtr) {
      const dupUtr = await orders.findOne({ manualUpiRef: cleanUtr });
      if (dupUtr) {
        return {
          status: 409,
          error: `UPI Transaction Reference "${cleanUtr}" is already linked to an existing order. Please verify your UTR or contact WhatsApp support.`
        };
      }
    }

    const now = new Date();
    const orderId = generateInternalOrderId();
    const statusToken = crypto.randomBytes(24).toString('hex');
    const doc = {
      orderId,
      ...(quote.idempotencyKey ? { idempotencyKey: quote.idempotencyKey } : {}),
      paymentMethod: 'manual_upi',
      paymentStatus: 'pending',
      fulfilmentStatus: 'pending',
      customer: quote.customer,
      items: quote.items,
      currency: 'INR',
      subtotalPaise: quote.subtotalPaise,
      shippingPaise: quote.shippingPaise,
      totalPaise: quote.totalPaise,
      totalINR: quote.totalINR,
      amountRefundedPaise: 0,
      cartFingerprint: quote.cartFingerprint,
      razorpaySignatureVerified: false,
      razorpayPaymentDetails: null,
      ...(cleanUtr ? { manualUpiRef: cleanUtr } : {}),
      manualUpiNote: quote.manualUpiNote || null,
      receiptProof: receiptProof || {
        storage: 'manual_whatsapp_only',
        publicId: null,
        format: null,
        bytes: null,
        uploadedAt: null
      },
      communication: {
        whatsappPrepared: true,
        whatsappOpenedByClientAt: null,
        whatsappDeliveryStatus: 'prepared_click_to_chat'
      },
      isQuickUpi: Boolean(quote.isQuickUpi),
      clientAccessTokenHash: sha256Digest(statusToken).toString('hex'),
      paymentConfirmedAt: null,
      createdAt: now,
      updatedAt: now,
      auditTrail: [
        makeAuditEntry(
          'customer',
          'manual_upi_submitted',
          `Submitted Manual UPI order (${orderId}, ₹${quote.totalINR})${cleanUtr ? ` with UTR ${cleanUtr}` : ''}; awaiting owner verification`
        )
      ]
    };

    try {
      await orders.insertOne(doc);
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        return { status: 409, error: 'Duplicate order or UPI transaction reference detected.' };
      }
      throw err;
    }

    return {
      status: 201,
      reused: false,
      order: sanitizeOrderForAdmin(doc),
      statusToken
    };
  }

  /** Create a persistent Cash on Delivery order before opening WhatsApp share. */
  async function createCodOrder(quote) {
    const { orders } = await getCollections();
    if (quote.idempotencyKey) {
      const existing = await orders.findOne({ idempotencyKey: quote.idempotencyKey });
      if (existing) {
        return { status: 200, reused: true, order: sanitizeOrderForAdmin(existing) };
      }
    }

    const now = new Date();
    const orderId = generateInternalOrderId();
    const statusToken = crypto.randomBytes(24).toString('hex');
    const doc = {
      orderId,
      ...(quote.idempotencyKey ? { idempotencyKey: quote.idempotencyKey } : {}),
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      fulfilmentStatus: 'pending',
      customer: quote.customer,
      items: quote.items,
      currency: 'INR',
      subtotalPaise: quote.subtotalPaise,
      shippingPaise: quote.shippingPaise,
      totalPaise: quote.totalPaise,
      totalINR: quote.totalINR,
      amountRefundedPaise: 0,
      cartFingerprint: quote.cartFingerprint,
      razorpaySignatureVerified: false,
      razorpayPaymentDetails: null,
      manualUpiNote: null,
      receiptProof: null,
      communication: {
        whatsappPrepared: true,
        whatsappOpenedByClientAt: null,
        whatsappDeliveryStatus: 'prepared_click_to_chat'
      },
      isQuickUpi: false,
      clientAccessTokenHash: sha256Digest(statusToken).toString('hex'),
      paymentConfirmedAt: null,
      createdAt: now,
      updatedAt: now,
      auditTrail: [
        makeAuditEntry('customer', 'cod_order_created', `Created COD order (${orderId}, ₹${quote.totalINR})`)
      ]
    };

    await orders.insertOne(doc);
    return { status: 201, reused: false, order: sanitizeOrderForAdmin(doc), statusToken };
  }

  async function markWhatsappOpened({ orderId, statusToken }) {
    if (!orderId || !statusToken) return { ok: false };
    const { orders } = await getCollections();
    const doc = await orders.findOne({ orderId });
    if (!doc || !doc.clientAccessTokenHash) return { ok: false };
    const candidateHash = sha256Digest(statusToken).toString('hex');
    if (!timingSafeEqualString(doc.clientAccessTokenHash, candidateHash)) {
      return { ok: false };
    }
    await orders.updateOne(
      { orderId },
      {
        $set: {
          'communication.whatsappOpenedByClientAt': new Date().toISOString(),
          'communication.whatsappDeliveryStatus': 'client_opened_unconfirmed',
          updatedAt: new Date()
        }
      }
    );
    return { ok: true };
  }

  async function getOrderStatusForClient({ razorpayOrderId, orderId, statusToken }) {
    if (!statusToken || typeof statusToken !== 'string') {
      return { status: 401, error: 'Order status token is required.' };
    }
    const { orders } = await getCollections();
    const filter = razorpayOrderId ? { razorpayOrderId } : { orderId };
    const doc = await orders.findOne(filter);
    if (!doc || !doc.clientAccessTokenHash) {
      return { status: 404, error: 'Order not found.' };
    }
    const candidateHash = sha256Digest(statusToken).toString('hex');
    if (!timingSafeEqualString(doc.clientAccessTokenHash, candidateHash)) {
      return { status: 403, error: 'Forbidden.' };
    }
    return { status: 200, order: sanitizeOrderForCustomerStatus(doc) };
  }

  async function getOrderStats() {
    const { orders } = await getCollections();
    const docs = await orders
      .find({}, { projection: { paymentMethod: 1, paymentStatus: 1, fulfilmentStatus: 1 } })
      .toArray();
    const stats = {
      total: docs.length,
      paid: 0,
      pendingVerification: 0,
      cod: 0,
      pendingFulfilment: 0,
      shipped: 0,
      completed: 0,
      cancelled: 0,
      refunded: 0
    };
    for (const d of docs) {
      if (d.paymentStatus === 'paid') stats.paid += 1;
      if (d.paymentMethod === 'manual_upi' && d.paymentStatus === 'pending') stats.pendingVerification += 1;
      if (d.paymentMethod === 'cod') stats.cod += 1;
      if (d.fulfilmentStatus === 'pending' || d.fulfilmentStatus === 'confirmed' || d.fulfilmentStatus === 'packed') {
        stats.pendingFulfilment += 1;
      }
      if (d.fulfilmentStatus === 'shipped') stats.shipped += 1;
      if (d.fulfilmentStatus === 'completed') stats.completed += 1;
      if (d.fulfilmentStatus === 'cancelled' || d.paymentStatus === 'cancelled') stats.cancelled += 1;
      if (d.paymentStatus === 'refunded' || d.paymentStatus === 'partially_refunded') stats.refunded += 1;
    }
    return stats;
  }

  async function listOrdersForAdmin({ filter = 'all', search = '', limit = 150 } = {}) {
    const { orders } = await getCollections();
    const query = {};

    if (filter === 'paid') query.paymentStatus = 'paid';
    else if (filter === 'pending_verification') {
      query.paymentMethod = 'manual_upi';
      query.paymentStatus = 'pending';
    } else if (filter === 'cod') query.paymentMethod = 'cod';
    else if (filter === 'pending_fulfilment') {
      query.fulfilmentStatus = { $in: ['pending', 'confirmed', 'packed'] };
    } else if (filter === 'shipped') query.fulfilmentStatus = 'shipped';
    else if (filter === 'completed') query.fulfilmentStatus = 'completed';
    else if (filter === 'cancelled') {
      query.$or = [{ fulfilmentStatus: 'cancelled' }, { paymentStatus: 'cancelled' }];
    } else if (filter === 'refunded') {
      query.paymentStatus = { $in: ['refunded', 'partially_refunded'] };
    }

    const docs = await orders
      .find(query)
      .sort({ createdAt: -1 })
      .limit(Math.min(500, Math.max(1, limit)))
      .toArray();

    const cleanSearch = stripControlChars(search).trim().toLowerCase();
    const filtered = cleanSearch
      ? docs.filter((d) => {
        const hay = [
          d.orderId,
          d.razorpayOrderId,
          d.razorpayPaymentId,
          d.manualUpiRef,
          d.customer?.name,
          d.customer?.phone,
          d.customer?.email,
          d.customer?.pinCode,
          d.customer?.address
        ].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(cleanSearch);
      })
      : docs;

    return filtered.map(sanitizeOrderForAdmin);
  }

  async function getOrderById(orderId) {
    const cleanId = stripControlChars(orderId).trim();
    if (!cleanId) return null;
    const { orders } = await getCollections();
    return sanitizeOrderForAdmin(await orders.findOne({ orderId: cleanId }));
  }

  async function adminVerifyManualPayment({ orderId, decision, utr, note = '' }) {
    const cleanId = stripControlChars(orderId).trim();
    const { orders } = await getCollections();
    const order = await orders.findOne({ orderId: cleanId });
    if (!order) return { status: 404, error: 'Order not found.' };

    if (order.paymentMethod === 'razorpay') {
      return {
        status: 400,
        error: 'Razorpay orders cannot be manually marked paid. Use "Reconcile with Razorpay".'
      };
    }

    const cleanNote = stripControlChars(note).trim().slice(0, 200);
    const updateSet = { updatedAt: new Date() };
    const unsetFields = {};
    let auditMsg = '';

    if (utr !== undefined) {
      const utrRes = normalizeUtrRef(utr);
      if (utrRes.error) return { status: 400, error: utrRes.error };
      if (utrRes.value) {
        const dup = await orders.findOne({ manualUpiRef: utrRes.value, orderId: { $ne: cleanId } });
        if (dup) {
          return { status: 409, error: `UTR "${utrRes.value}" is already linked to ${dup.orderId}.` };
        }
        updateSet.manualUpiRef = utrRes.value;
        auditMsg += `UTR set to ${utrRes.value}. `;
      } else {
        unsetFields.manualUpiRef = '';
        auditMsg += 'UTR cleared. ';
      }
    }

    if (decision === 'mark_paid') {
      updateSet.paymentStatus = 'paid';
      updateSet.paymentConfirmedAt = order.paymentConfirmedAt || new Date();
      if (order.fulfilmentStatus === 'pending') {
        updateSet.fulfilmentStatus = 'confirmed';
      }
      auditMsg += `Marked ${order.paymentMethod} payment PAID by owner.`;
    } else if (decision === 'mark_failed') {
      if (NON_REGRESSIVE_PAID_STATES.has(order.paymentStatus)) {
        return { status: 409, error: 'Cannot mark an already paid/refunded order as failed.' };
      }
      updateSet.paymentStatus = 'failed';
      auditMsg += `Marked ${order.paymentMethod} payment FAILED by owner.`;
    } else if (decision === 'update_utr') {
      if (utr === undefined) return { status: 400, error: 'No UTR update supplied.' };
    } else {
      return { status: 400, error: 'Invalid manual payment decision.' };
    }

    if (cleanNote) auditMsg += ` Note: ${cleanNote}`;

    const updateOp = {
      $set: updateSet,
      $push: { auditTrail: makeAuditEntry('admin', `manual_payment_${decision}`, auditMsg.trim()) }
    };
    if (Object.keys(unsetFields).length) {
      updateOp.$unset = unsetFields;
    }

    try {
      await orders.updateOne({ orderId: cleanId }, updateOp);
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        return { status: 409, error: 'Duplicate UTR conflict.' };
      }
      throw err;
    }

    const updated = await orders.findOne({ orderId: cleanId });
    return { status: 200, order: sanitizeOrderForAdmin(updated) };
  }

  async function adminUpdateFulfilment({ orderId, fulfilmentStatus, note = '' }) {
    const cleanId = stripControlChars(orderId).trim();
    const nextStatus = stripControlChars(fulfilmentStatus).trim().toLowerCase();
    if (!FULFILMENT_STATUSES.has(nextStatus)) {
      return { status: 400, error: 'Invalid fulfilment status.' };
    }

    const { orders } = await getCollections();
    const order = await orders.findOne({ orderId: cleanId });
    if (!order) return { status: 404, error: 'Order not found.' };

    const prevStatus = order.fulfilmentStatus;
    const cleanNote = stripControlChars(note).trim().slice(0, 200);
    await orders.updateOne(
      { orderId: cleanId },
      {
        $set: { fulfilmentStatus: nextStatus, updatedAt: new Date() },
        $push: {
          auditTrail: makeAuditEntry(
            'admin',
            'fulfilment_updated',
            `${prevStatus} -> ${nextStatus}${cleanNote ? ` (${cleanNote})` : ''}`
          )
        }
      }
    );

    const updated = await orders.findOne({ orderId: cleanId });
    return { status: 200, order: sanitizeOrderForAdmin(updated) };
  }

  async function exportOrders() {
    const { orders } = await getCollections();
    const docs = await orders.find({}).sort({ createdAt: -1 }).toArray();
    return {
      exportedAt: new Date().toISOString(),
      count: docs.length,
      orders: docs.map(sanitizeOrderForAdmin)
    };
  }

  return {
    mode: 'mongodb',
    initiateRazorpayOrder,
    verifyRazorpayCheckout,
    processRazorpayWebhook,
    reconcileRazorpayOrder,
    createManualUpiOrder,
    createCodOrder,
    markWhatsappOpened,
    getOrderStatusForClient,
    getOrderStats,
    listOrdersForAdmin,
    getOrderById,
    adminVerifyManualPayment,
    adminUpdateFulfilment,
    exportOrders
  };
}

/**
 * In-memory order store for explicit non-production offline dev/unit tests only.
 * Never used when NODE_ENV === 'production'.
 */
function createMemoryOrderStore() {
  const orderMap = new Map();
  const eventMap = new Map();

  function createFakeCollection(kind) {
    return {
      async findOne(query = {}) {
        const docs = kind === 'orders' ? Array.from(orderMap.values()) : Array.from(eventMap.values());
        return docs.find((d) => matchesQuery(d, query)) || null;
      },
      find(query = {}) {
        const docs = (kind === 'orders' ? Array.from(orderMap.values()) : Array.from(eventMap.values()))
          .filter((d) => matchesQuery(d, query));
        let sortField = null;
        let sortDir = 1;
        let limitNum = Infinity;
        return {
          sort(spec) {
            const keys = Object.keys(spec || {});
            if (keys.length) {
              sortField = keys[0];
              sortDir = spec[sortField];
            }
            return this;
          },
          limit(n) { limitNum = n; return this; },
          async toArray() {
            let out = docs.map((d) => structuredClone(d));
            if (sortField) {
              out.sort((a, b) => {
                const av = a[sortField] instanceof Date ? a[sortField].getTime() : a[sortField];
                const bv = b[sortField] instanceof Date ? b[sortField].getTime() : b[sortField];
                return av < bv ? -sortDir : av > bv ? sortDir : 0;
              });
            }
            if (Number.isFinite(limitNum)) out = out.slice(0, limitNum);
            return out;
          }
        };
      },
      async insertOne(doc) {
        const copy = structuredClone(doc);
        if (kind === 'orders') {
          if (orderMap.has(copy.orderId)) throw Object.assign(new Error('E11000 orderId'), { code: 11000 });
          for (const existing of orderMap.values()) {
            if (copy.idempotencyKey && existing.idempotencyKey === copy.idempotencyKey) {
              throw Object.assign(new Error('E11000 idempotencyKey'), { code: 11000 });
            }
            if (copy.razorpayOrderId && existing.razorpayOrderId === copy.razorpayOrderId) {
              throw Object.assign(new Error('E11000 razorpayOrderId'), { code: 11000 });
            }
            if (copy.razorpayPaymentId && existing.razorpayPaymentId === copy.razorpayPaymentId) {
              throw Object.assign(new Error('E11000 razorpayPaymentId'), { code: 11000 });
            }
            if (copy.manualUpiRef && existing.manualUpiRef === copy.manualUpiRef) {
              throw Object.assign(new Error('E11000 manualUpiRef'), { code: 11000 });
            }
          }
          orderMap.set(copy.orderId, copy);
        } else {
          if (eventMap.has(copy.eventId)) throw Object.assign(new Error('E11000 eventId'), { code: 11000 });
          eventMap.set(copy.eventId, copy);
        }
        return { insertedId: copy.orderId || copy.eventId };
      },
      async updateOne(query, update) {
        const target = await this.findOne(query);
        if (!target) return { modifiedCount: 0 };
        applyUpdate(target, update, kind === 'orders' ? orderMap : eventMap);
        return { modifiedCount: 1 };
      },
      async findOneAndUpdate(query, update) {
        const target = await this.findOne(query);
        if (!target) return null;
        applyUpdate(target, update, kind === 'orders' ? orderMap : eventMap);
        return structuredClone(target);
      }
    };
  }

  function applyUpdate(doc, update, mapRef) {
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        if (k.includes('.')) {
          const [p1, p2] = k.split('.');
          doc[p1] = doc[p1] || {};
          doc[p1][p2] = v;
        } else {
          doc[k] = v;
        }
      }
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) delete doc[k];
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        if (!Array.isArray(doc[k])) doc[k] = [];
        doc[k].push(v);
      }
    }
    if (mapRef === orderMap) {
      for (const [id, existing] of orderMap.entries()) {
        if (id !== doc.orderId) {
          if (doc.razorpayPaymentId && existing.razorpayPaymentId === doc.razorpayPaymentId) {
            throw Object.assign(new Error('E11000 razorpayPaymentId'), { code: 11000 });
          }
          if (doc.razorpayOrderId && existing.razorpayOrderId === doc.razorpayOrderId) {
            throw Object.assign(new Error('E11000 razorpayOrderId'), { code: 11000 });
          }
          if (doc.manualUpiRef && existing.manualUpiRef === doc.manualUpiRef) {
            throw Object.assign(new Error('E11000 manualUpiRef'), { code: 11000 });
          }
        }
      }
    }
  }

  function matchesQuery(doc, query) {
    for (const [k, val] of Object.entries(query)) {
      if (k === '$or') {
        if (!val.some((sub) => matchesQuery(doc, sub))) return false;
        continue;
      }
      const cur = k.includes('.') ? k.split('.').reduce((acc, part) => acc?.[part], doc) : doc[k];
      if (val && typeof val === 'object' && !(val instanceof Date)) {
        if ('$in' in val && !val.$in.includes(cur)) return false;
        if ('$nin' in val && val.$nin.includes(cur)) return false;
        if ('$ne' in val && cur === val.$ne) return false;
      } else if (cur !== val) {
        return false;
      }
    }
    return true;
  }

  const fakeDb = {
    collection: (name) => createFakeCollection(name)
  };
  const store = createMongoOrderStore({ getDb: async () => fakeDb });
  store.mode = 'memory_dev';
  store._orderMap = orderMap;
  store._eventMap = eventMap;
  return store;
}

module.exports = {
  PAYMENT_STATUSES,
  FULFILMENT_STATUSES,
  NON_REGRESSIVE_PAID_STATES,
  validateAndQuoteCheckout,
  sanitizeOrderForAdmin,
  sanitizeOrderForCustomerStatus,
  createMongoOrderStore,
  createMemoryOrderStore
};
