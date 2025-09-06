import 'dotenv/config';
import { PrismaClient } from '../src/generated/prisma/index.js';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const prisma = new PrismaClient();
const SALT_ROUNDS = 12;

// --- simple CLI arg parser ---
function parseArgs(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const nxt = argv[i + 1];
      if (!nxt || nxt.startsWith('--')) {
        out[key] = true; // boolean flag
      } else {
        out[key] = nxt;
        i += 1;
      }
    }
  }
  return out;
}

function pickEnvOrArg(args, envKey, argKey) {
  return process.env[envKey] || args[argKey] || null;
}

async function main() {
  const args = parseArgs();

  const email = pickEnvOrArg(args, 'ADMIN_EMAIL', 'email');
  let password = pickEnvOrArg(args, 'ADMIN_PASSWORD', 'password');
  const name = pickEnvOrArg(args, 'ADMIN_NAME', 'name') || null;
  const phone = pickEnvOrArg(args, 'ADMIN_PHONE', 'phone') || null;

  const force = Boolean(args.force);          // allow updating password if user exists
  const reactivate = Boolean(args.reactivate); // set isActive=true if user exists
  const deactivate = Boolean(args.deactivate); // set isActive=false if user exists

  if (!email) {
    console.error('❌ Missing --email (or ADMIN_EMAIL env).');
    process.exit(1);
  }

  if (!password) {
    // generate a strong random password if not provided
    password = crypto.randomBytes(12).toString('base64url'); // 16-ish chars
    console.log('⚠️  No password provided; generated a random one.');
  }

  const hash = await bcrypt.hash(password, SALT_ROUNDS);

  const existing = await prisma.adminUser.findUnique({ where: { email } });

  if (!existing) {
    // Create the single admin
    const created = await prisma.adminUser.create({
      data: {
        email,
        passwordHash: hash,
        name,
        phone,
        isActive: true,
      },
      select: { id: true, email: true, name: true, phone: true, isActive: true, createdAt: true },
    });

    console.log('✅ Admin created:');
    console.table(created);
    console.log('🔑 Admin password:', password);
    console.log('👉 Store this securely and change it after first login.');
    return;
  }

  // If admin exists:
  if (!force && !reactivate && !deactivate && !name && !phone) {
    console.error('❌ Admin already exists. Use --force to reset password, --reactivate/--deactivate to toggle status, or provide --name/--phone to update profile.');
    process.exit(1);
  }

  const updates = {};
  if (force) updates.passwordHash = hash;
  if (reactivate) updates.isActive = true;
  if (deactivate) updates.isActive = false;
  if (name !== null) updates.name = name;
  if (phone !== null) updates.phone = phone;

  const updated = await prisma.adminUser.update({
    where: { email },
    data: updates,
    select: { id: true, email: true, name: true, phone: true, isActive: true, updatedAt: true },
  });

  console.log('✅ Admin updated:');
  console.table(updated);
  if (force) console.log('🔑 Password reset to:', password);
}

main()
  .catch((err) => {
    console.error('❌ Error:', err?.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });