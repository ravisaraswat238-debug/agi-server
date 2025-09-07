// Plain JS helpers for signing/verifying admin JWTs (access + refresh)
import pkg from 'jsonwebtoken';
const { sign, verify } = pkg;

// Force secrets to the exact type jsonwebtoken expects,
// and ensure they are not falsy to avoid overload confusion.
const ACCESS_SECRET = /** @type {import('jsonwebtoken').Secret} */ (
  process.env.JWT_ACCESS_SECRET || 'dev_access_secret_change_me'
);
const REFRESH_SECRET = /** @type {import('jsonwebtoken').Secret} */ (
  process.env.JWT_REFRESH_SECRET || 'dev_refresh_secret_change_me'
);

// Accept env like "7d", "15d", "3600", etc. Convert to seconds (number).
function ttlToSeconds(ttl) {
  const s = String(ttl || '').trim();
  if (!s) return 0;
  const m = /^(\d+)([smhd])$/.exec(s);
  if (!m) return Number(s) || 0;
  const n = Number(m[1]);
  const u = m[2];
  if (u === 's') return n;
  if (u === 'm') return n * 60;
  if (u === 'h') return n * 3600;
  if (u === 'd') return n * 86400;
  return n;
}

const ACCESS_TTL_SEC  = ttlToSeconds(process.env.JWT_ACCESS_TTL  || '604800'); // 7d
const REFRESH_TTL_SEC = ttlToSeconds(process.env.JWT_REFRESH_TTL || '1296000'); // 15d

export function signAccess(admin) {
  const payload = { sub: String(admin.id), email: String(admin.email || ''), typ: 'access' };
  // Use numeric expiresIn to match a strict overload and avoid TS confusion
  return sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_TTL_SEC });
}

export function signRefresh(admin) {
  const payload = { sub: String(admin.id), typ: 'refresh' };
  const raw = sign(payload, REFRESH_SECRET, { expiresIn: REFRESH_TTL_SEC });
  const maxAgeMs = REFRESH_TTL_SEC * 1000;
  const expiresAt = new Date(Date.now() + maxAgeMs);
  return { raw, maxAgeMs, expiresAt };
}

export function verifyAccess(token) {
  const decoded = verify(token, ACCESS_SECRET);
  const obj = typeof decoded === 'string' ? {} : decoded;
  if (!obj || obj.typ !== 'access' || typeof obj.sub !== 'string') {
    throw new Error('Invalid access token');
  }
  return obj; // { sub, email?, typ: 'access', iat, exp }
}

export function verifyRefresh(token) {
  const decoded = verify(token, REFRESH_SECRET);
  const obj = typeof decoded === 'string' ? {} : decoded;
  if (!obj || obj.typ !== 'refresh' || typeof obj.sub !== 'string') {
    throw new Error('Invalid refresh token');
  }
  return obj; // { sub, typ: 'refresh', iat, exp }
}
