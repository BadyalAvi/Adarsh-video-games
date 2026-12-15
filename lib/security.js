'use strict';

const crypto = require('node:crypto');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MIN_IMAGE_BYTES = 16;
const MIN_IMAGE_DIM = 32;
const MAX_IMAGE_DIM = 6000;
const MAX_IMAGE_PIXELS = 25_000_000;

/** Strip ASCII control characters while preserving normal printable whitespace. */
function stripControlChars(str) {
  return String(str ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

/** Mask credentials, URIs, and API keys before emitting diagnostic logs. */
function redactSecrets(input) {
  let out = String(input ?? '');
  out = out.replace(/(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');
  out = out.replace(/(cloudinary:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');
  out = out.replace(/\b(rzp_(?:test|live)_[A-Za-z0-9]+)\b/g, 'rzp_***');
  out = out.replace(/\b(AIza[0-9A-Za-z_-]{20,})\b/g, 'AIza***');
  out = out.replace(/\b(Basic|Bearer)\s+[A-Za-z0-9+/=._-]{8,}/gi, '$1 ***');
  return out;
}

/** Detect NoSQL operator keys ($...) or prototype-pollution keys anywhere in parsed JSON. */
function hasForbiddenObjectKeys(value, depth = 0) {
  if (depth > 12 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasForbiddenObjectKeys(item, depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(value)) {
    if (
      key.startsWith('$') ||
      key.includes('.') ||
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype'
    ) {
      return true;
    }
    if (hasForbiddenObjectKeys(value[key], depth + 1)) return true;
  }
  return false;
}

/** Compute SHA-256 buffer digest for constant-time comparisons. */
function sha256Digest(value) {
  return crypto.createHash('sha256').update(String(value ?? ''), 'utf8').digest();
}

/** Compare two hex digests or strings in constant time via SHA-256 digests. */
function timingSafeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return crypto.timingSafeEqual(sha256Digest(a), sha256Digest(b));
}

/** Compare two equal-length UTF-8/hex strings in constant time without hashing. */
function timingSafeEqualHex(expectedHex, candidateHex) {
  if (typeof expectedHex !== 'string' || typeof candidateHex !== 'string') return false;
  const a = Buffer.from(expectedHex.trim().toLowerCase(), 'utf8');
  const b = Buffer.from(candidateHex.trim().toLowerCase(), 'utf8');
  if (!a.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Parse Cookie header into a plain key-value map. */
function parseCookies(req) {
  const raw = String(req?.headers?.cookie || '');
  const out = Object.create(null);
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key && key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
      out[key] = val;
    }
  }
  return out;
}

/** Resolve client IP safely; ignores spoofable X-Forwarded-For unless behind a trusted proxy. */
function getClientIp(req, trustProxy = false) {
  if (trustProxy) {
    const forwarded = String(req?.headers?.['x-forwarded-for'] || '').trim();
    if (forwarded) {
      const parts = forwarded.split(',').map((s) => s.trim()).filter(Boolean);
      const rightmost = parts[parts.length - 1];
      if (rightmost && rightmost.length <= 64 && /^[a-fA-F0-9:.\s]+$/.test(rightmost)) {
        return rightmost;
      }
    }
  }
  return req?.socket?.remoteAddress || 'unknown';
}

/** Verify same-origin browser request semantics for state-changing API endpoints. */
function isSameOriginApiRequest(req, allowedExtraHosts = []) {
  const secFetchSite = String(req?.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const host = String(req?.headers?.host || '').trim();
  if (!host) return false;
  const validHosts = new Set([host, ...allowedExtraHosts.filter(Boolean)]);

  const origin = req?.headers?.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && validHosts.has(parsed.host);
    } catch {
      return false;
    }
  }

  const referer = req?.headers?.referer;
  if (referer) {
    try {
      const parsed = new URL(referer);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && validHosts.has(parsed.host);
    } catch {
      return false;
    }
  }

  // Browsers always attach Origin or Referer on cross-site XHR/fetch; missing both implies same-origin or non-browser CLI.
  return true;
}

/** Create a sliding-window IP rate limiter bounded in memory. */
function createRateLimiter({ maxEntries = 5000 } = {}) {
  const store = new Map();

  function check(key, maxRequests, windowMs) {
    const now = Date.now();
    const windowStart = now - windowMs;

    if (store.size > maxEntries) {
      for (const [k, timestamps] of store.entries()) {
        if (!timestamps.length || timestamps[timestamps.length - 1] <= windowStart) {
          store.delete(k);
        }
      }
      if (store.size > maxEntries) {
        store.clear();
      }
    }

    const recent = (store.get(key) || []).filter((ts) => ts > windowStart);
    if (recent.length >= maxRequests) {
      store.set(key, recent);
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      return { allowed: false, retryAfterSec };
    }

    recent.push(now);
    store.set(key, recent);
    return { allowed: true, retryAfterSec: 0 };
  }

  function clear() {
    store.clear();
  }

  return { check, clear, store };
}

/** Extract width and height from PNG, JPEG, or WebP headers without executing external binaries. */
function inspectImageDimensions(buf, ext) {
  if (ext === 'png') {
    // PNG signature (8) + IHDR length (4) + "IHDR" (4) + width (4) + height (4)
    if (buf.length < 24 || buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
      return null;
    }
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }

  if (ext === 'jpg') {
    let offset = 2;
    while (offset + 4 < buf.length) {
      if (buf[offset] !== 0xFF) {
        offset += 1;
        continue;
      }
      while (offset < buf.length && buf[offset] === 0xFF) offset += 1;
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset += 1;
      if (marker === 0xD8 || marker === 0xD9 || marker === 0x00 || (marker >= 0xD0 && marker <= 0xD7)) {
        continue;
      }
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;
      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      const isSof = (marker >= 0xC0 && marker <= 0xC3) ||
        (marker >= 0xC5 && marker <= 0xC7) ||
        (marker >= 0xC9 && marker <= 0xCB) ||
        (marker >= 0xCD && marker <= 0xCF);
      if (isSof && segLen >= 7 && offset + 7 <= buf.length) {
        return {
          height: buf.readUInt16BE(offset + 3),
          width: buf.readUInt16BE(offset + 5)
        };
      }
      offset += segLen;
    }
    return null;
  }

  if (ext === 'webp') {
    if (buf.length < 30) return null;
    const chunkType = buf.subarray(12, 16).toString('ascii');
    if (chunkType === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { width: w, height: h };
    }
    if (chunkType === 'VP8 ' && buf.length >= 30) {
      // Keyframe start code 9d 01 2a at byte 23..25
      if (buf[23] === 0x9D && buf[24] === 0x01 && buf[25] === 0x2A) {
        return {
          width: buf.readUInt16LE(26) & 0x3FFF,
          height: buf.readUInt16LE(28) & 0x3FFF
        };
      }
    }
    if (chunkType === 'VP8L' && buf.length >= 25 && buf[20] === 0x2F) {
      const b1 = buf[21];
      const b2 = buf[22];
      const b3 = buf[23];
      const b4 = buf[24];
      const width = 1 + (((b2 & 0x3F) << 8) | b1);
      const height = 1 + (((b4 & 0x0F) << 10) | (b3 << 2) | ((b2 & 0xC0) >> 6));
      return { width, height };
    }
    return null;
  }

  return null;
}

/** Decode and strictly validate a base64 PNG/JPG/WebP image upload (size, magic bytes, dimensions). */
function validateUploadedImageData(base64Data, { maxBytes = MAX_IMAGE_BYTES } = {}) {
  if (typeof base64Data !== 'string' || !base64Data.trim()) {
    return { error: 'Image file data is required.' };
  }

  const trimmed = base64Data.trim();
  const dataUriMatch = /^data:([^;]+);base64,/i.exec(trimmed);
  if (dataUriMatch) {
    const declaredMime = dataUriMatch[1].toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(declaredMime)) {
      return { error: 'Only PNG, JPG, or WebP image MIME types are permitted.' };
    }
  }

  const stripped = trimmed.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '');
  if (!stripped || stripped.length > Math.ceil(maxBytes * 1.45) || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return { error: 'Invalid or oversized image upload (maximum 2 MB).' };
  }

  let buf;
  try {
    buf = Buffer.from(stripped, 'base64');
  } catch {
    return { error: 'Invalid base64 image encoding.' };
  }

  if (buf.length < MIN_IMAGE_BYTES || buf.length > maxBytes) {
    return { error: 'Image must be between 16 bytes and 2 MB.' };
  }

  let ext = null;
  let mime = null;
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47 &&
    buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A
  ) {
    ext = 'png';
    mime = 'image/png';
  } else if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
    ext = 'jpg';
    mime = 'image/jpeg';
  } else if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    ext = 'webp';
    mime = 'image/webp';
  }

  if (!ext) {
    return { error: 'Unsupported or unsafe file contents. Only valid PNG, JPG, or WebP images are accepted.' };
  }

  const dims = inspectImageDimensions(buf, ext);
  if (!dims || !Number.isInteger(dims.width) || !Number.isInteger(dims.height)) {
    return { error: 'Could not verify valid image dimensions.' };
  }
  if (
    dims.width < MIN_IMAGE_DIM ||
    dims.height < MIN_IMAGE_DIM ||
    dims.width > MAX_IMAGE_DIM ||
    dims.height > MAX_IMAGE_DIM ||
    dims.width * dims.height > MAX_IMAGE_PIXELS
  ) {
    return {
      error: `Image dimensions (${dims.width}x${dims.height}) must be between ${MIN_IMAGE_DIM}px and ${MAX_IMAGE_DIM}px.`
    };
  }

  return { buffer: buf, ext, mime, width: dims.width, height: dims.height };
}

module.exports = {
  MAX_IMAGE_BYTES,
  stripControlChars,
  redactSecrets,
  hasForbiddenObjectKeys,
  sha256Digest,
  timingSafeEqualString,
  timingSafeEqualHex,
  parseCookies,
  getClientIp,
  isSameOriginApiRequest,
  createRateLimiter,
  inspectImageDimensions,
  validateUploadedImageData
};
