// src/assets/fonts/text-to-path.js
// Renders descriptor "texts" as SVG <path> using opentype.js (crisp, font-true glyphs)

import fs from 'node:fs/promises';
import path from 'node:path';
import opentype from 'opentype.js';

const FONT_DIR = process.env.FONT_DIR || 'src/assets/fonts';
const REG_NAME = 'Lora-Regular.ttf';
const BOLD_NAME = 'Lora-Bold.ttf';

// cache
let REG_FONT = null;
let BOLD_FONT = null;

/** Load Lora fonts from disk once. Throws {code:'FONTS_MISSING'} if not found. */
async function loadFontsOnce() {
  if (REG_FONT && BOLD_FONT) return;
  try {
    const regPath  = path.resolve(process.cwd(), FONT_DIR, REG_NAME);
    const boldPath = path.resolve(process.cwd(), FONT_DIR, BOLD_NAME);
    const [regBuf, boldBuf] = await Promise.all([
      fs.readFile(regPath),
      fs.readFile(boldPath),
    ]);
    REG_FONT  = opentype.parse(regBuf.buffer);
    BOLD_FONT = opentype.parse(boldBuf.buffer);
  } catch (err) {
  const code = /** @type {any} */ (err)?.code;
  if (code === 'FONTS_MISSING' || code === 'ENOENT') {
    // fallback
  } else {
    throw err;
  }
}
}

/** pick font by weight */
function pickFont(weight) {
  const w = Number(weight || 400);
  return w >= 700 ? (BOLD_FONT || REG_FONT) : (REG_FONT || BOLD_FONT);
}

/** measure a single line’s width (px), including letter-spacing */
function measureLine(font, text, fontSizePx, letterSpacingPx = 0) {
  if (!text) return 0;
  // kerning-aware width (in pixels) for the whole string
  const adv = font.getAdvanceWidth(text, fontSizePx, { kerning: true }) || 0;
  // add letter-spacing per gap
  const extra = letterSpacingPx * Math.max(0, text.length - 1);
  return adv + extra;
}

/** naive word-wrap using font.getAdvanceWidth */
function wrapText(font, text, maxWidthPx, fontSizePx, letterSpacingPx) {
  const words = String(text ?? '').split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
      continue;
    }
    const test = cur + ' ' + w;
    if (measureLine(font, test, fontSizePx, letterSpacingPx) <= maxWidthPx) {
      cur = test;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Build a scaled SVG buffer with <path> elements for each text item in descriptor.
 * - Supports: text/key, x/y, fontSize, weight, color, align, letterSpacing,
 *   width (wrap), lineHeight, maxLines (ellipsis)
 * - Uses a baseline fudge (~0.8 * fontSize) so y behaves like "hanging"
 *
 * @param {{texts?: any[]}} descriptor
 * @param {number} width  final canvas width
 * @param {number} height final canvas height
 * @param {Record<string, any>} values value map for {key}
 * @param {number} scale overall scale factor
 * @returns {Promise<Buffer>}
 */
export async function makeTextOverlaySvgScaledPaths(descriptor, width, height, values, scale) {
  await loadFontsOnce();

  const items = descriptor.texts || [];
  const pathEls = [];

  for (const t of items) {
    const raw = t.text != null ? String(t.text) : String(values[t.key] ?? '');
    const x  = Math.round((t.x ?? 0) * scale);
    const y0 = Math.round((t.y ?? 0) * scale);
    const fs = Math.max(1, Math.round((t.fontSize ?? 22) * scale));
    const wt = t.weight ?? 700;
    const fill = t.color || '#000000';
    const ls  = (t.letterSpacing ?? 0) * scale;
    const align = t.align || 'start'; // 'start'|'center'|'right' (we map center->middle, right->end)
    const font = pickFont(wt);

    // Treat descriptor y as "top", convert to baseline y by adding ~0.8*fs
    // (Lora ascender fraction ~0.78–0.82; tweak if needed per taste)
    const baseline = y0 + Math.round(fs * 0.8);

    // handle wrap
    let lines = [raw];
    let lh = Math.max(1, Math.round((t.lineHeight != null ? t.lineHeight : Math.round((t.fontSize ?? 22) * 1.25)) * scale));
    if (t.width && t.width > 0) {
      const maxW = Math.round(t.width * scale);
      lines = wrapText(font, raw, maxW, fs, ls);

      if (t.maxLines && lines.length > t.maxLines) {
        const keep = Math.max(1, t.maxLines - 1);
        const carry = lines.slice(keep).join(' ');
        lines = lines.slice(0, keep);

        // squeeze last with ellipsis
        const maxLineW = maxW;
        let last = (lines[lines.length - 1] + ' ' + carry).trim();
        // binary trim by chars
        while (last.length > 1 && measureLine(font, last + '…', fs, ls) > maxLineW) {
          last = last.slice(0, -1).trimEnd();
        }
        lines[lines.length - 1] = last + '…';
      }
    }

    lines.forEach((line, i) => {
      const lineY = baseline + i * lh;
      const lineW = measureLine(font, line, fs, ls);

      // alignment adjustment
      let xStart = x;
      if (align === 'center') xStart = x - Math.round(lineW / 2);
      else if (align === 'right') xStart = x - Math.round(lineW);

      // If letterSpacing is 0, one path is fine:
      if (!ls) {
        const p = font.getPath(line, xStart, lineY, fs, { kerning: true });
        pathEls.push(`<path d="${p.toPathData(3)}" fill="${fill}"/>`);
      } else {
        // apply letterSpacing by rendering glyph runs manually
        let cursorX = xStart;
        const glyphs = font.stringToGlyphs(line);
        for (let gi = 0; gi < glyphs.length; gi++) {
          const g = glyphs[gi];
          // draw glyph
          const gp = g.getPath(cursorX, lineY, fs, { kerning: true });
            // NOTE: getPath() is on glyph, not getAdvanceWidth()
          pathEls.push(`<path d="${gp.toPathData(3)}" fill="${fill}"/>`);
          // advance with kerning then add letter-spacing
          const adv = g.advanceWidth || font.unitsPerEm * 0.5; // fallback
          let kern = 0;
          if (gi < glyphs.length - 1) {
            kern = font.getKerningValue(g, glyphs[gi + 1]) || 0;
          }
          // convert advance (font units) + kerning (units) to px:
          const advPx = (adv + kern) * (fs / font.unitsPerEm);
          cursorX += advPx + ls;
        }
      }
    });
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  ${pathEls.join('\n')}
</svg>`;
  return Buffer.from(svg);
}
