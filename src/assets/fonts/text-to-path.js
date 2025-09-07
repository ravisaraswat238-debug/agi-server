// @ts-check
import fs from 'node:fs/promises';
import path from 'node:path';
import opentype from 'opentype.js';

/** Directory containing TTFs (put Lora-Regular.ttf, Lora-Bold.ttf here) */
const FONT_DIR = process.env.FONT_DIR || path.resolve(process.cwd(), 'src/assets/fonts');

let FONT_REGULAR /** @type {opentype.Font|undefined} */, FONT_BOLD /** @type {opentype.Font|undefined} */, FONT_XB /** @type {opentype.Font|undefined} */;

async function loadFonts() {
  if (!FONT_REGULAR) {
    const regPath = path.join(FONT_DIR, 'Lora-Regular.ttf');
    const boldPath = path.join(FONT_DIR, 'Lora-Bold.ttf');
    const xbPath   = path.join(FONT_DIR, 'Lora-ExtraBold.ttf'); // optional

    // Fail early with a clear hint if fonts are missing
    await fs.access(regPath);
    await fs.access(boldPath);

    FONT_REGULAR = await opentype.load(regPath);
    FONT_BOLD    = await opentype.load(boldPath);
    try { FONT_XB = await opentype.load(xbPath); } catch { /* optional */ }
  }
}

function measure(font, text, size, letterSpacing) {
  if (!text) return 0;
  const base = font.getAdvanceWidth(text, size);
  const extra = (letterSpacing || 0) * Math.max(0, text.length - 1);
  return base + extra;
}

function escapeXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;', "'":'&#39;'}[c]));
}

/**
 * Build a full-canvas SVG (Buffer) with all text rendered as <path> outlines.
 * Supports: x,y,fontSize,weight,color,align,letterSpacing,width,lineHeight,maxLines,text/key
 *
 * @param {{texts?: Array<any>}} descriptor
 * @param {number} width    final canvas width (already scaled)
 * @param {number} height   final canvas height (already scaled)
 * @param {Record<string, any>} values
 * @param {number} scale
 * @returns {Promise<Buffer>}
 */
export async function makeTextOverlaySvgScaledPaths(descriptor, width, height, values, scale) {
  await loadFonts();
  const items = descriptor.texts || [];

  const parts = [];

  for (const t of items) {
    const x  = Math.round((t.x ?? 0) * scale);
    const y  = Math.round((t.y ?? 0) * scale);
    const fs = Math.max(1, Math.round((t.fontSize ?? 22) * scale));
    const wt = t.weight ?? 700;
    const ls = (t.letterSpacing ?? 0) * scale;
    const fill = t.color || '#000000';
    const raw  = t.text != null ? String(t.text) : String(values[t.key] ?? '');

    const font = wt >= 800 ? (FONT_XB || FONT_BOLD) : (wt >= 700 ? FONT_BOLD : FONT_REGULAR);
    const ascent = (font.ascender / font.unitsPerEm) * fs; // baseline shift

    /** Render one line of text into path data, honoring align + letterSpacing */
    const lineToPath = (line, lineY, align) => {
      const w = measure(font, line, fs, ls);
      let startX = x;
      if (align === 'center') startX = x - Math.round(w / 2);
      else if (align === 'right') startX = x - w;

      let cursor = startX;
      let d = '';
      for (const ch of line) {
        const glyph = font.charToGlyph(ch);
        d += glyph.getPath(cursor, lineY + ascent, fs).toPathData(3);
        cursor += glyph.getAdvanceWidth(fs) + ls;
      }
      return d;
    };

    // Word-wrap if width provided
    if (t.width && t.width > 0) {
      const maxW       = Math.round(t.width * scale);
      const baseLH     = t.lineHeight ?? Math.round((t.fontSize ?? 22) * 1.25);
      const lineHeight = Math.max(1, Math.round(baseLH * scale));

      // greedy line wrap using real font metrics
      const words = raw.split(/\s+/);
      const lines = [];
      let cur = '';
      for (const w of words) {
        if (!cur) { cur = w; continue; }
        const tryS = cur + ' ' + w;
        if (measure(font, tryS, fs, ls) <= maxW) cur = tryS;
        else { lines.push(cur); cur = w; }
      }
      if (cur) lines.push(cur);

      // clamp lines with ellipsis if maxLines set
      let outLines = lines;
      if (t.maxLines && outLines.length > t.maxLines) {
        const keep = Math.max(1, t.maxLines - 1);
        const carry = outLines.slice(keep).join(' ');
        outLines = outLines.slice(0, keep);

        // make last line fit + add …
        let last = (outLines[outLines.length - 1] + ' ' + carry).trim();
        while (last && measure(font, last + '…', fs, ls) > maxW) {
          last = last.slice(0, -1);
        }
        outLines[outLines.length - 1] = last + '…';
      }

      // build path(s)
      let d = '';
      outLines.forEach((line, i) => {
        d += lineToPath(line, y + i * lineHeight, t.align);
      });
      parts.push(`<path d="${escapeXml(d)}" fill="${fill}"/>`);
    } else {
      const d = lineToPath(raw, y, t.align);
      parts.push(`<path d="${escapeXml(d)}" fill="${fill}"/>`);
    }
  }

  const svg =
`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  ${parts.join('\n  ')}
</svg>`;
  return Buffer.from(svg);
}