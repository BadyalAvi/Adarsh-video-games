'use strict';

const crypto = require('node:crypto');
const cloudinary = require('cloudinary').v2;

const PLACEHOLDER_CLOUD = 'your_cloud_name';
const PLACEHOLDER_KEY = 'your_cloudinary_api_key';
const PLACEHOLDER_SECRET = 'your_cloudinary_api_secret';

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Create a server-side Cloudinary adapter for public optimized product images
 * and private authenticated payment receipt storage.
 */
function createCloudinaryStore({
  cloudName = process.env.CLOUDINARY_CLOUD_NAME,
  apiKey = process.env.CLOUDINARY_API_KEY,
  apiSecret = process.env.CLOUDINARY_API_SECRET
} = {}) {
  const cleanCloud = String(cloudName || '').trim();
  const cleanKey = String(apiKey || '').trim();
  const cleanSecret = String(apiSecret || '').trim();

  function isConfigured() {
    return Boolean(
      cleanCloud &&
      cleanKey &&
      cleanSecret &&
      cleanCloud !== PLACEHOLDER_CLOUD &&
      cleanKey !== PLACEHOLDER_KEY &&
      cleanSecret !== PLACEHOLDER_SECRET &&
      /^[a-z0-9_-]{2,64}$/i.test(cleanCloud)
    );
  }

  function ensureConfigured() {
    if (!isConfigured()) {
      const err = new Error('Cloudinary storage is not configured.');
      err.code = 'CLOUDINARY_NOT_CONFIGURED';
      throw err;
    }
    cloudinary.config({
      cloud_name: cleanCloud,
      api_key: cleanKey,
      api_secret: cleanSecret,
      secure: true
    });
  }

  const trustedProductUrlRe = isConfigured()
    ? new RegExp(
      `^https:\\/\\/res\\.cloudinary\\.com\\/${escapeRegex(cleanCloud)}\\/image\\/upload\\/(?:[a-zA-Z0-9_,.-]+\\/)*(?:v\\d+\\/)?[a-zA-Z0-9_\\/-]+(?:\\.(?:png|jpe?g|webp))?$`,
      'i'
    )
    : null;

  /** Check whether a URL strictly belongs to this store's configured Cloudinary account. */
  function isTrustedProductImageUrl(url) {
    if (!trustedProductUrlRe || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed.length > 500 || trimmed.includes('..') || trimmed.includes('?') || trimmed.includes('#')) {
      return false;
    }
    return trustedProductUrlRe.test(trimmed);
  }

  function uploadBuffer({ buffer, folder, publicId, type = 'upload', ext }) {
    ensureConfigured();
    return new Promise((resolve, reject) => {
      const options = {
        folder,
        public_id: publicId,
        resource_type: 'image',
        type,
        overwrite: false,
        unique_filename: false,
        allowed_formats: ['png', 'jpg', 'jpeg', 'webp'],
        invalidate: false
      };
      if (ext) options.format = ext === 'jpeg' ? 'jpg' : ext;

      const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
        if (err) return reject(err);
        if (!result || !result.public_id) {
          return reject(new Error('Cloudinary returned an empty upload result.'));
        }
        return resolve(result);
      });
      stream.end(buffer);
    });
  }

  /** Upload a validated product photo to public optimized delivery on Cloudinary. */
  async function uploadProductImage({ buffer, ext }) {
    const safeId = `prod-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const result = await uploadBuffer({
      buffer,
      folder: 'adarsh-video-games/products',
      publicId: safeId,
      type: 'upload',
      ext
    });

    const deliveryUrl = cloudinary.url(result.public_id, {
      secure: true,
      version: result.version,
      fetch_format: 'auto',
      quality: 'auto',
      width: 1200,
      crop: 'limit',
      analytics: false
    });

    return {
      url: deliveryUrl,
      publicId: result.public_id,
      width: result.width || null,
      height: result.height || null,
      bytes: result.bytes || buffer.length
    };
  }

  /** Upload a customer manual payment proof as a private authenticated Cloudinary asset. */
  async function uploadPrivateReceipt({ buffer, ext, orderId }) {
    const safeOrder = String(orderId || 'order').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    const safeId = `rcpt-${safeOrder}-${crypto.randomBytes(6).toString('hex')}`;
    const result = await uploadBuffer({
      buffer,
      folder: 'adarsh-video-games/receipts',
      publicId: safeId,
      type: 'authenticated',
      ext
    });

    return {
      publicId: result.public_id,
      format: result.format || (ext === 'jpeg' ? 'jpg' : ext),
      bytes: result.bytes || buffer.length
    };
  }

  /** Fetch a short-lived authenticated receipt image server-side for the admin proxy. */
  async function fetchPrivateReceipt({ publicId, format = 'jpg', ttlSeconds = 90 }) {
    ensureConfigured();
    if (!publicId || typeof publicId !== 'string' || !publicId.startsWith('adarsh-video-games/receipts/')) {
      throw new Error('Invalid receipt identifier.');
    }
    const expiresAt = Math.floor(Date.now() / 1000) + Math.max(30, Math.min(300, ttlSeconds));
    const signedUrl = cloudinary.utils.private_download_url(publicId, format, {
      type: 'authenticated',
      expires_at: expiresAt
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(signedUrl, { method: 'GET', signal: controller.signal });
      if (!resp.ok) {
        throw new Error(`Cloudinary receipt fetch failed (${resp.status})`);
      }
      const arrayBuf = await resp.arrayBuffer();
      return {
        buffer: Buffer.from(arrayBuf),
        contentType: resp.headers.get('content-type') || `image/${format === 'jpg' ? 'jpeg' : format}`
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    cloudName: cleanCloud,
    isConfigured,
    isTrustedProductImageUrl,
    uploadProductImage,
    uploadPrivateReceipt,
    fetchPrivateReceipt
  };
}

module.exports = {
  createCloudinaryStore
};
