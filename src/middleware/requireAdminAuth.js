// Protects routes using the access token (cookie or Authorization header)
import { PrismaClient } from '../generated/prisma/index.js';
import { verifyAccess } from '../lib/jwt.js';

const prisma = new PrismaClient();

export async function requireAdminAuth(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    const fromHeader = header.toLowerCase().startsWith('bearer ')
      ? header.slice(7).trim()
      : '';
    const fromCookie = req.cookies?.admin_access || '';
    const token = fromHeader || fromCookie;
    if (!token) return res.status(401).json({ message: 'Missing access token' });

    const payload = verifyAccess(token);
    const adminId = String(payload.sub);
    const admin = await prisma.adminUser.findUnique({ where: { id: adminId } });

    if (!admin || !admin.isActive) {
      return res.status(401).json({ message: 'Invalid or inactive admin' });
    }

    req.admin = admin; // attach for controllers
    next();
  } catch {
    res.status(401).json({ message: 'Unauthorized' });
  }
}
