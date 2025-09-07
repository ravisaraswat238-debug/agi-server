import fs from 'node:fs/promises';
import path from 'node:path';
import { GlobalFonts } from '@napi-rs/canvas';

let done = false;

function shouldLog() {
  return process.env.DEBUG_FONTS === '1';
}

async function fileExists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

export function loraDebugSnapshot(extra = {}) {
  return {
    has_Lora: GlobalFonts.has('Lora'),
    has_LoraRegular: GlobalFonts.has('Lora-Regular'),
    has_LoraBold: GlobalFonts.has('Lora-Bold'),
    ...extra,
  };
}

export async function registerLoraFonts() {
  if (done) return true;

  const root     = process.env.FONT_DIR || 'src/assets/fonts';
  const regPath  = path.resolve(process.cwd(), root, 'Lora-Regular.ttf');
  const boldPath = path.resolve(process.cwd(), root, 'Lora-Bold.ttf');

  if (shouldLog()) {
    console.log('[fonts] CWD:', process.cwd());
    console.log('[fonts] FONT_DIR:', root);
    console.log('[fonts] regular path:', regPath);
    console.log('[fonts] bold    path:', boldPath);
  }

  try {
    // Prefer base64 env (Render/Vercel friendly)
    const regB64  = process.env.LORA_TTF_REG;
    const boldB64 = process.env.LORA_TTF_BOLD;

    if (regB64) {
      GlobalFonts.register(Buffer.from(regB64, 'base64')); // keeps internal family
      if (shouldLog()) console.log('[fonts] registered from ENV: Lora-Regular');
    }
    if (boldB64) {
      GlobalFonts.register(Buffer.from(boldB64, 'base64'));
      if (shouldLog()) console.log('[fonts] registered from ENV: Lora-Bold');
    }

    // Local files (dev)
    if (!GlobalFonts.has('Lora')) {
      if (await fileExists(regPath)) {
        GlobalFonts.registerFromPath(regPath);
        if (shouldLog()) console.log('[fonts] registered from PATH:', regPath);
      }
      if (await fileExists(boldPath)) {
        GlobalFonts.registerFromPath(boldPath);
        if (shouldLog()) console.log('[fonts] registered from PATH:', boldPath);
      }
    }

    // Add explicit aliases so “Lora-Regular” can be used directly if needed
    if (await fileExists(regPath) && !GlobalFonts.has('Lora-Regular')) {
      const buf = await fs.readFile(regPath);
      GlobalFonts.register(buf, 'Lora-Regular');
      if (shouldLog()) console.log('[fonts] alias added: Lora-Regular');
    }
    if (await fileExists(boldPath) && !GlobalFonts.has('Lora-Bold')) {
      const buf = await fs.readFile(boldPath);
      GlobalFonts.register(buf, 'Lora-Bold');
      if (shouldLog()) console.log('[fonts] alias added: Lora-Bold');
    }

    done = true;
    if (shouldLog()) console.log('[fonts] snapshot:', loraDebugSnapshot());
    return GlobalFonts.has('Lora') || GlobalFonts.has('Lora-Regular');
  } catch (e) {
    done = true;
    console.warn('[fonts] registration failed:', e?.message || e);
    if (shouldLog()) console.log('[fonts] snapshot (after fail):', loraDebugSnapshot());
    return false;
  }
}
