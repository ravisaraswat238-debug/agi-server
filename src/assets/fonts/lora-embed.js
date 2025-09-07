// src/assets/fonts/lora-embed.js
import fs from 'node:fs/promises';
import path from 'node:path';

let CACHED;

/**
 * Returns @font-face CSS for Lora.
 * Priority:
 *  1) ENV base64 woff2 (LORA_WOFF2_REG, LORA_WOFF2_BOLD)
 *  2) Local files:  src/assets/fonts/Lora-Regular.woff2, Lora-Bold.woff2  (or FONT_DIR override)
 *  3) System fallback (local('Lora')), so we never crash
 */
export async function getLoraCss() {
  if (CACHED) return CACHED;

  // 1) ENV (best on platforms where shipping files is tricky)
  const eReg  = process.env.LORA_WOFF2_REG;
  const eBold = process.env.LORA_WOFF2_BOLD;
  if (eReg && eBold) {
    CACHED = [
      `@font-face{font-family:'Lora';font-weight:400;font-style:normal;font-display:block;src:url('data:font/woff2;base64,${eReg}') format('woff2')}`,
      `@font-face{font-family:'Lora';font-weight:700;font-style:normal;font-display:block;src:url('data:font/woff2;base64,${eBold}') format('woff2')}`,
    ].join('\n');
    return CACHED;
  }

  // 2) Local files (commit these into your repo)
  try {
    const root = process.env.FONT_DIR || 'src/assets/fonts';
    const regPath  = path.resolve(process.cwd(), root, 'Lora-Regular.woff2');
    const boldPath = path.resolve(process.cwd(), root, 'Lora-Bold.woff2');
    const [reg, bold] = await Promise.all([fs.readFile(regPath), fs.readFile(boldPath)]);
    CACHED = [
      `@font-face{font-family:'Lora';font-weight:400;font-style:normal;font-display:block;src:url('data:font/woff2;base64,${reg.toString('base64')}') format('woff2')}`,
      `@font-face{font-family:'Lora';font-weight:700;font-style:normal;font-display:block;src:url('data:font/woff2;base64,${bold.toString('base64')}') format('woff2')}`,
    ].join('\n');
    return CACHED;
  } catch {
    // 3) System fallback — text still renders, just not guaranteed Lora
    CACHED = [
      `@font-face{font-family:'Lora';font-weight:400;font-style:normal;src:local('Lora')}`,
      `@font-face{font-family:'Lora';font-weight:700;font-style:normal;src:local('Lora Bold')}`,
    ].join('\n');
    return CACHED;
  }
}
