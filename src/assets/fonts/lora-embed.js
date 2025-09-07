// src/fonts/lora-embed.js
// @ts-check
import fs from 'node:fs/promises';
import path from 'node:path';

const FONT_DIR = process.env.FONT_DIR || path.resolve(process.cwd(), 'src/assets/fonts');

async function readAsB64(filename) {
  const p = path.join(FONT_DIR, filename);
  const buf = await fs.readFile(p);
  return buf.toString('base64');
}

let LORA_CSS_PROMISE;
/** @returns {Promise<string>} */
export async function getLoraCss() {
  if (!LORA_CSS_PROMISE) {
    LORA_CSS_PROMISE = (async () => {
      try {
        const reg  = await readAsB64('Lora-Regular.woff2');   // required
        const bold = await readAsB64('Lora-Bold.woff2');      // required

        let extraCss = '';
        try {
          const xbold = await readAsB64('Lora-ExtraBold.woff2'); // optional
          extraCss = `@font-face{font-family:'Lora';font-style:normal;font-weight:800;src:url(data:font/woff2;base64,${xbold}) format('woff2');font-display:block}\n`;
        } catch {}

        return (
`@font-face{font-family:'Lora';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${reg}) format('woff2');font-display:block}
@font-face{font-family:'Lora';font-style:normal;font-weight:700;src:url(data:font/woff2;base64,${bold}) format('woff2');font-display:block}
${extraCss}`.trim()
        );
      } catch {
        // Fonts not found — fall back to system serif
        return '';
      }
    })();
  }
  return LORA_CSS_PROMISE;
}
