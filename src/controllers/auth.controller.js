// Controllers only: login, logout, refresh, me (no routes defined here)
import bcrypt from 'bcryptjs';
import { PrismaClient } from '../generated/prisma/index.js';
import { signAccess, signRefresh, verifyRefresh } from '../lib/jwt.js';

const prisma = new PrismaClient();

// cookie settings
const COOKIE_DOMAIN   = process.env.COOKIE_DOMAIN || undefined;
const COOKIE_SECURE   = (process.env.NODE_ENV || 'development') !== 'development';
const COOKIE_SAMESITE = process.env.COOKIE_SAMESITE || 'lax';

function setAuthCookies(res, access, refreshRaw, refreshMaxAgeMs) {
  // Shorter-lived access cookie (reuse refresh maxAge cap for simplicity)
  res.cookie('admin_access', access, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: COOKIE_SAMESITE,
    path: '/',
    domain: COOKIE_DOMAIN,
    maxAge: Math.min(refreshMaxAgeMs, 7 * 24 * 3600 * 1000),
  });
  // Refresh cookie is scoped to admin API paths
  res.cookie('admin_refresh', refreshRaw, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: COOKIE_SAMESITE,
    path: '/api/admin',
    domain: COOKIE_DOMAIN,
    maxAge: refreshMaxAgeMs,
  });
}

function clearAuthCookies(res) {
  const base = { httpOnly: true, secure: COOKIE_SECURE, sameSite: COOKIE_SAMESITE, domain: COOKIE_DOMAIN };
  res.clearCookie('admin_access',  { ...base, path: '/' });
  res.clearCookie('admin_refresh', { ...base, path: '/api/admin' });
}

/** POST /api/admin/login  body: { email, password } */
export async function loginAdmin(req, res) {
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!email || !password) {
    return res.status(400).json({ message: 'email and password required' });
  }

  const admin = await prisma.adminUser.findUnique({ where: { email } });
  if (!admin || !admin.isActive) {
    return res.status(401).json({ message: 'Invalid credentials' });
  }

  const ok = await bcrypt.compare(password, admin.passwordHash);
  if (!ok) return res.status(401).json({ message: 'Invalid credentials' });

  const access = signAccess(admin);
  const { raw: refreshRaw, maxAgeMs } = signRefresh(admin);

  await prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });

  setAuthCookies(res, access, refreshRaw, maxAgeMs);

  res.status(200).json({
    accessToken: access, // optional if you only read cookies on client
    admin: { id: admin.id, email: admin.email, name: admin.name },
  });
}

/** POST /api/admin/logout */
export async function logoutAdmin(_req, res) {
  clearAuthCookies(res);
  res.status(200).json({ ok: true });
}

/** POST /api/admin/refresh (reads cookie admin_refresh) */
export async function refreshAdmin(req, res) {
  try {
    const raw = req.cookies?.admin_refresh;
    if (!raw) return res.status(401).json({ message: 'Missing refresh token' });

    const payload = verifyRefresh(raw);
    const adminId = String(payload.sub);
    const admin = await prisma.adminUser.findUnique({ where: { id: adminId } });
    if (!admin || !admin.isActive) return res.status(401).json({ message: 'Invalid refresh' });

    const access = signAccess(admin);
    const { raw: refreshRaw, maxAgeMs } = signRefresh(admin);
    setAuthCookies(res, access, refreshRaw, maxAgeMs);

    res.status(200).json({ accessToken: access });
  } catch {
    res.status(401).json({ message: 'Invalid refresh' });
  }
}

/** GET /api/admin/me (use with requireAdminAuth middleware) */
export async function getMe(req, res) {
  const admin = req.admin; // set by requireAdminAuth
  if (!admin) return res.status(401).json({ message: 'Unauthorized' });
  res.status(200).json({ admin: { id: admin.id, email: admin.email, name: admin.name } });
}
