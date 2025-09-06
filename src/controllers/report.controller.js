// @ts-check
/** @typedef {import('../generated/prisma').Prisma.ReportGetPayload<{ include: { gemstone: true, diamond: true, jewellery: true, gold: true, rudraksha: true } }>} FullReport */

import crypto from 'crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { PrismaClient } from '../generated/prisma/index.js';
import { compressToTarget } from '../services/image.util.js';
import { cloudinaryPublicIdFor, deletePublicId, uploadBufferToCloudinary } from '../lib/cloudinary.js';
import { HttpError } from '../lib/http-error.js';

/* --------------------------------- config --------------------------------- */

const prisma = new PrismaClient();

const DEFAULT_CARD_VERSION  = process.env.DEFAULT_CARD_VERSION  || 'gemstone-card-v1';
const DEFAULT_SHEET_VERSION = process.env.DEFAULT_SHEET_VERSION || 'gemstone-large-v1';

const TEMPLATES_ROOT        = process.env.TEMPLATES_ROOT        || 'src/templates';
const CARD_BG_BASENAME      = process.env.CARD_BG_BASENAME      || 'card-1004x650@300.jpg';
const LARGE_BG_BASENAME     = process.env.LARGE_BG_BASENAME     || 'large-1080x1350.jpg';

const CARD_RENDER_SCALE     = Number(process.env.CARD_RENDER_SCALE  || 2);
const SHEET_RENDER_SCALE    = Number(process.env.SHEET_RENDER_SCALE || 2);

/* ------------------------------ small helpers ----------------------------- */

function randomCode(len = 18) {
  return crypto.randomBytes(Math.ceil(len * 0.75)).toString('base64url').slice(0, len);
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;', "'":'&#39;' }[m]));
}
function buildValues(report) {
  const d = report.gemstone ?? report.diamond ?? report.jewellery ?? report.gold ?? report.rudraksha ?? {};
  return {
    reportNumber: report.reportNumber,
    qrCode: report.qrCode,
    identificationName: d.identificationName ?? d.identification ?? '',
    weight: d.weight ?? '',
    dimension: d.dimension ?? d.dimensions ?? '',
    shape: d.shape ?? '',
    colour: d.colour ?? '',
    refractiveIndex: d.refractiveIndex ?? '',
    specificGravity: d.specificGravity ?? '',
    hardness: d.hardness ?? '',
    clarity: d.clarity ?? '',
    symmetry: d.symmetry ?? '',
    girdle: d.girdle ?? '',
    fluorescence: d.fluorescence ?? '',
    description: d.description ?? '',
    grossWeight: d.grossWeight ?? '',
    stoneWeight: d.stoneWeight ?? '',
    metalWeight: d.metalWeight ?? '',
    finish: d.finish ?? '',
    polish: d.polish ?? '',
    faces: d.faces ?? '',
    artificialFaces: d.artificialFaces ?? '',
    comments: d.comments ?? '',
    type: report.type,
  };
}
function qrContent(report) {
  const base = process.env.VERIFY_BASE_URL || 'https://example.com/verify';
  const u = new URL(base);
  u.searchParams.set('num', report.reportNumber);
  u.searchParams.set('code', report.qrCode);
  return u.toString();
}
function resolveCardPaths(type) {
  const typeDir = path.resolve(process.cwd(), TEMPLATES_ROOT, String(type).toLowerCase());
  return {
    json: path.join(typeDir, 'card.json'),
    bg:   path.resolve(process.cwd(), TEMPLATES_ROOT, 'backgrounds', CARD_BG_BASENAME),
  };
}
function resolveLargePaths(type) {
  const typeDir = path.resolve(process.cwd(), TEMPLATES_ROOT, String(type).toLowerCase());
  return {
    json: path.join(typeDir, 'large.json'),
    bg:   path.resolve(process.cwd(), TEMPLATES_ROOT, 'backgrounds', LARGE_BG_BASENAME),
  };
}

/* ------------------------- Lora font (embedded CSS) ------------------------ */
let LORA_CSS_PROMISE;
/** @returns {Promise<string>} */
async function getLoraCss() {
  if (!LORA_CSS_PROMISE) {
    LORA_CSS_PROMISE = (async () => {
      try {
        const root = process.env.FONT_DIR || 'src/assets/fonts';
        const reg  = await fs.readFile(path.resolve(process.cwd(), root, 'Lora-Regular.ttf'));
        const bold = await fs.readFile(path.resolve(process.cwd(), root, 'Lora-Bold.ttf'));
        return `
@font-face{font-family:'Lora';src:url('data:font/ttf;base64,${reg.toString('base64')}') format('truetype');font-weight:400;font-style:normal;font-display:block}
@font-face{font-family:'Lora';src:url('data:font/ttf;base64,${bold.toString('base64')}') format('truetype');font-weight:700;font-style:normal;font-display:block}
        `.trim();
      } catch {
        // fonts not found → system serif fallback
        return '';
      }
    })();
  }
  return LORA_CSS_PROMISE;
}

/* -------------------- SVG overlay (scaled + word-wrapped) ------------------ */
/**
 * @param {{texts?: Array<any>}} descriptor
 * @param {number} width
 * @param {number} height
 * @param {Record<string, any>} values
 * @param {number} scale
 */
async function makeTextOverlaySvgScaled(descriptor, width, height, values, scale) {
  const items = descriptor.texts || [];

  const breakLines = (raw, maxWidthPx, fontSizePx, letterSpacingPx) => {
    const words = String(raw ?? '').split(/\s+/);
    const lines = [];
    let cur = '';
    const charPx = fontSizePx * 0.55 + (letterSpacingPx || 0);
    const fits = (s) => (s.length * charPx) <= maxWidthPx;

    for (const w of words) {
      if (!cur) { cur = w; continue; }
      const tryS = cur + ' ' + w;
      if (fits(tryS)) cur = tryS;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines;
  };

  const chunks = items.map((t) => {
    const x  = Math.round((t.x ?? 0) * scale);
    const y  = Math.round((t.y ?? 0) * scale);
    const fs = Math.max(1, Math.round((t.fontSize ?? 22) * scale));
    const wt = t.weight ?? 700;
    const ls = (t.letterSpacing ?? 0) * scale;
    const anchor = t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : 'start';
    const fill = t.color || '#000';
    const raw  = t.text != null ? t.text : (values[t.key] ?? '');

    if (t.width && t.width > 0) {
      const maxW       = Math.round(t.width * scale);
      const baseLH     = t.lineHeight ?? Math.round((t.fontSize ?? 22) * 1.25);
      const lineHeight = Math.max(1, Math.round(baseLH * scale));
      let lines        = breakLines(raw, maxW, fs, ls);

      if (t.maxLines && lines.length > t.maxLines) {
        const keep = Math.max(1, t.maxLines - 1);
        const carry = lines.slice(keep).join(' ');
        lines = lines.slice(0, keep);
        const charPx = fs * 0.55 + ls;
        const maxChars = Math.max(1, Math.floor(maxW / charPx) - 1);
        const last = (lines[lines.length - 1] + ' ' + carry).trim();
        lines[lines.length - 1] = last.slice(0, maxChars).trimEnd() + '…';
      }

      const tspans = lines.map((line, i) =>
        `<tspan x="${x}" dy="${i === 0 ? 0 : lineHeight}">${esc(line)}</tspan>`
      ).join('');

      return `<text x="${x}" y="${y}" font-size="${fs}" font-weight="${wt}" text-anchor="${anchor}" letter-spacing="${ls}" fill="${fill}">${tspans}</text>`;
    }

    return `<text x="${x}" y="${y}" font-size="${fs}" font-weight="${wt}" text-anchor="${anchor}" letter-spacing="${ls}" fill="${fill}">${esc(raw)}</text>`;
  });

  const fontCss = await getLoraCss();
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <style>
    ${fontCss}
    text { font-family: 'Lora', serif; dominant-baseline: hanging; text-rendering: optimizeLegibility; }
  </style>
  ${chunks.join('')}
</svg>`;
  return Buffer.from(svg);
}

/* ------------------------------- SUBMIT API ------------------------------- */
/**
 * Creates Report + nested details, compresses specimen (~50KB),
 * uploads to Cloudinary, updates metadata, returns full report.
 */
export async function submitReport({
  type,
  reportNumber,
  details,
  specimenFileBuffer,
  templateCardVersion,
  templateSheetVersion,
}) {
  if (!specimenFileBuffer) throw new HttpError(400, 'Specimen image is required');
  if (typeof reportNumber === 'string' && reportNumber.trim() === '') reportNumber = undefined;

  const compressPromise = compressToTarget(specimenFileBuffer, {
    targetBytes: 50 * 1024,
    tolerancePct: 0.10,
    maxWidth: 900,
    qMin: 35,
    qMax: 70,
  });

  /** @type {Record<string, any>} */
  const nested = {};
  switch (type) {
    case 'GEMSTONE':  nested.gemstone  = { create: details }; break;
    case 'DIAMOND':   nested.diamond   = { create: details }; break;
    case 'JEWELLERY': nested.jewellery = { create: details }; break;
    case 'GOLD':      nested.gold      = { create: details }; break;
    case 'RUDRAKSHA': nested.rudraksha = { create: details }; break;
    default: throw new HttpError(400, 'Unsupported type');
  }

  const base = await prisma.report.create({
    data: {
      type,
      ...(reportNumber ? { reportNumber } : {}),
      qrCode: randomCode(18),
      templateCardVersion:  templateCardVersion  ?? DEFAULT_CARD_VERSION,
      templateSheetVersion: templateSheetVersion ?? DEFAULT_SHEET_VERSION,
      specimenImageBucket: 'cloudinary',
      specimenImageKey: '',
      specimenImageMime: 'image/jpeg',
      ...nested,
    },
    select: { id: true, type: true, reportNumber: true },
  }).catch((e) => {
    const anyErr = /** @type {any} */ (e);
    if (anyErr?.code === 'P2002' && String(anyErr?.meta?.target || '').includes('reportNumber')) {
      throw new HttpError(409, 'Report number already exists', 'P2002');
    }
    throw e;
  });

  let normalized;
  try {
    normalized = await compressPromise;
  } catch (err) {
    try { await prisma.report.delete({ where: { id: base.id } }); } catch {}
    throw err;
  }

  const publicId  = cloudinaryPublicIdFor(base.id, base.reportNumber);
  const uploadRes = await uploadBufferToCloudinary(normalized.buffer, publicId);

  return prisma.report.update({
    where: { id: base.id },
    data: {
      specimenImageKey:   uploadRes.public_id,
      specimenImageMime:  normalized.mime,
      specimenImageSize:  uploadRes.bytes  ?? normalized.size,
      specimenImageWidth: uploadRes.width  ?? normalized.width  ?? 0,
      specimenImageHeight: uploadRes.height ?? normalized.height ?? 0,
      specimenImageSha256: normalized.sha256,
      specimenImageUrl:     uploadRes.secure_url,
      specimenImageVersion: uploadRes.version ?? null,
      specimenImageFormat:  uploadRes.format  ?? null,
    },
    include: { gemstone: true, diamond: true, jewellery: true, gold: true, rudraksha: true },
  });
}

/* --------------------------- CARD RENDER + API --------------------------- */

export async function renderCardForReport(report) {
  const { json, bg } = resolveCardPaths(report.type);

  let descriptor;
  try {
    descriptor = JSON.parse(await fs.readFile(json, 'utf8'));
  } catch {
    throw new HttpError(500, `Card descriptor not found for "${report.type}" at ${json}`);
  }

  const meta = await sharp(bg).metadata();
  const W = meta.width  || descriptor.canvas?.width  || 1004;
  const H = meta.height || descriptor.canvas?.height || 650;
  const outW = Math.round(W * CARD_RENDER_SCALE);
  const outH = Math.round(H * CARD_RENDER_SCALE);

  let base = sharp(bg).resize({ width: outW, height: outH, fit: 'cover' });

  /** @type {Array<import('sharp').OverlayOptions>} */
  const composites = [];

  // Specimen (rounded + optional border)
  const sb = descriptor.specimen || descriptor.specimenBox;
  if (sb && report.specimenImageUrl) {
    const resp = await fetch(report.specimenImageUrl);
    if (resp.ok) {
      const buf = Buffer.from(await resp.arrayBuffer());
      const w = Math.round(sb.width  * CARD_RENDER_SCALE);
      const h = Math.round(sb.height * CARD_RENDER_SCALE);

      const fitted = await sharp(buf)
        .rotate()
        .resize({ width: w, height: h, fit: sb.fit === 'contain' ? 'contain' : 'cover', position: 'centre', background: { r:255,g:255,b:255,alpha:1 }})
        .toBuffer();

      const radius = (sb.radius ?? 24) * CARD_RENDER_SCALE;
      const maskSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
           <rect x="0" y="0" width="${w}" height="${h}" rx="${radius}" ry="${radius}" fill="#fff"/>
         </svg>`
      );
      const rounded = await sharp(fitted).composite([{ input: maskSvg, blend: 'dest-in' }]).png().toBuffer();
      composites.push({ input: rounded, left: Math.round(sb.x * CARD_RENDER_SCALE), top: Math.round(sb.y * CARD_RENDER_SCALE) });

      const bw = (sb.border?.width || 6) * CARD_RENDER_SCALE;
      const bc = sb.border?.color || '#d8a13a';
      const borderSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
           <rect x="${bw/2}" y="${bw/2}" width="${w-bw}" height="${h-bw}"
                 rx="${Math.max(0, radius - bw/2)}" ry="${Math.max(0, radius - bw/2)}"
                 fill="none" stroke="${bc}" stroke-width="${bw}"/>
         </svg>`
      );
      composites.push({ input: borderSvg, left: Math.round(sb.x * CARD_RENDER_SCALE), top: Math.round(sb.y * CARD_RENDER_SCALE) });
    }
  }

  // QR
  const qb = descriptor.qr || descriptor.qrBox;
  if (qb) {
    const size = Math.round((qb.size ?? qb.width ?? 120) * CARD_RENDER_SCALE);
    const qrBuf = await QRCode.toBuffer(qrContent(report), { type: 'png', width: size, margin: 0 });
    composites.push({ input: qrBuf, left: Math.round(qb.x * CARD_RENDER_SCALE), top: Math.round(qb.y * CARD_RENDER_SCALE) });
  }

  // Text overlay
  const values = buildValues(report);
  const textSvg = await makeTextOverlaySvgScaled(descriptor, outW, outH, values, CARD_RENDER_SCALE);
  composites.push({ input: textSvg, left: 0, top: 0 });

  const buffer = await base
    .composite(composites)
    .withMetadata({ density: CARD_RENDER_SCALE >= 3 ? 600 : 300 })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();

  return { buffer, contentType: 'image/png', filename: `${report.reportNumber}_card.png` };
}

/** GET /api/reports/:reportNumber/card.png */
export async function downloadCard(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber);
    const report = await prisma.report.findUnique({
      where: { reportNumber },
      include: { gemstone: true, diamond: true, jewellery: true, gold: true, rudraksha: true },
    });
    if (!report) throw new HttpError(404, 'Report not found');
    if (!report.templateCardVersion) throw new HttpError(400, 'templateCardVersion missing on report');

    const { buffer, contentType, filename } = await renderCardForReport(report);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.end(buffer);
  } catch (err) {
    next(err);
  }
}

/* --------------------------- LARGE RENDER + API --------------------------- */

export async function renderLargeForReport(report) {
  const { json, bg } = resolveLargePaths(report.type);

  let descriptor;
  try {
    descriptor = JSON.parse(await fs.readFile(json, 'utf8'));
  } catch {
    throw new HttpError(500, `Large descriptor not found for "${report.type}" at ${json}`);
  }

  const meta = await sharp(bg).metadata();
  const W = meta.width  || descriptor.canvas?.width  || 1080;
  const H = meta.height || descriptor.canvas?.height || 1350;
  const outW = Math.round(W * SHEET_RENDER_SCALE);
  const outH = Math.round(H * SHEET_RENDER_SCALE);

  let base = sharp(bg).resize({ width: outW, height: outH, fit: 'cover' });

  /** @type {Array<import('sharp').OverlayOptions>} */
  const composites = [];

  // specimen
  const sb = descriptor.specimen;
  if (sb && report.specimenImageUrl) {
    const resp = await fetch(report.specimenImageUrl);
    if (resp.ok) {
      const buf = Buffer.from(await resp.arrayBuffer());
      const w = Math.round(sb.width  * SHEET_RENDER_SCALE);
      const h = Math.round(sb.height * SHEET_RENDER_SCALE);

      const fitted = await sharp(buf)
        .rotate()
        .resize({ width: w, height: h, fit: sb.fit === 'contain' ? 'contain' : 'cover', background: { r:255,g:255,b:255,alpha:1 }})
        .toBuffer();

      const radius = (sb.radius ?? 28) * SHEET_RENDER_SCALE;
      const maskSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
           <rect x="0" y="0" width="${w}" height="${h}" rx="${radius}" ry="${radius}" fill="#fff"/>
         </svg>`
      );
      const rounded = await sharp(fitted).composite([{ input: maskSvg, blend: 'dest-in' }]).png().toBuffer();
      composites.push({ input: rounded, left: Math.round(sb.x * SHEET_RENDER_SCALE), top: Math.round(sb.y * SHEET_RENDER_SCALE) });

      // border
      const bw = (sb.border?.width || 8) * SHEET_RENDER_SCALE;
      const bc = sb.border?.color || '#d8a13a';
      const borderSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
           <rect x="${bw/2}" y="${bw/2}" width="${w-bw}" height="${h-bw}"
                 rx="${Math.max(0, radius - bw/2)}" ry="${Math.max(0, radius - bw/2)}"
                 fill="none" stroke="${bc}" stroke-width="${bw}"/>
         </svg>`
      );
      composites.push({ input: borderSvg, left: Math.round(sb.x * SHEET_RENDER_SCALE), top: Math.round(sb.y * SHEET_RENDER_SCALE) });
    }
  }

  // QR (optional)
  const qb = descriptor.qr;
  if (qb) {
    const qrBuf = await QRCode.toBuffer(qrContent(report), {
      type: 'png',
      width: Math.round((qb.size ?? 140) * SHEET_RENDER_SCALE),
      margin: 0,
    });
    composites.push({ input: qrBuf, left: Math.round(qb.x * SHEET_RENDER_SCALE), top: Math.round(qb.y * SHEET_RENDER_SCALE) });
  }

  // texts
  const values = buildValues(report);
  const svg = await makeTextOverlaySvgScaled(descriptor, outW, outH, values, SHEET_RENDER_SCALE);
  composites.push({ input: svg, left: 0, top: 0 });

  const buffer = await base
    .composite(composites)
    .withMetadata({ density: SHEET_RENDER_SCALE >= 3 ? 600 : 300 })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();

  return { buffer, contentType: 'image/png', filename: `${report.reportNumber}_large.png` };
}

/** GET /api/reports/:reportNumber/large.png */
export async function downloadLarge(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber);
    const report = await prisma.report.findUnique({
      where: { reportNumber },
      include: { gemstone: true, diamond: true, jewellery: true, gold: true, rudraksha: true },
    });
    if (!report) throw new HttpError(404, 'Report not found');

    const rendered = await renderLargeForReport(report);
    res.setHeader('Content-Type', rendered.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${rendered.filename}"`);
    res.send(rendered.buffer);
  } catch (err) {
    next(err);
  }
}

/* ------------------------------- LIST API -------------------------------- */

export async function listReports(req, res, next) {
  try {
    const limitRaw = Number(req.query.limit ?? 50);
    const limit = Math.min(Math.max(1, limitRaw || 50), 200);
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    const type   = typeof req.query.type   === 'string' ? req.query.type   : undefined;

    const where = type ? { type } : undefined;

    const rows = await prisma.report.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      take: limit + 1,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      select: {
        id: true,
        type: true,
        reportNumber: true,
        issuedAt: true,
        specimenImageUrl: true,
      },
    });

    const hasMore = rows.length > limit;
    const sliced  = hasMore ? rows.slice(0, limit) : rows;

    res.json({
      data: sliced.map(r => ({
        id: r.id,
        type: r.type,
        reportNumber: r.reportNumber,
        issuedAt: r.issuedAt,
        specimenImageUrl: r.specimenImageUrl,
      })),
      pagination: {
        nextCursor: hasMore ? sliced[sliced.length - 1].id : null,
        hasMore,
        limit,
      },
    });
  } catch (err) {
    next(err);
  }
}


//Delete Report
export async function deleteReportByNumber(req, res, next) {
  try {
    const { reportNumber } = req.params;
    const purgeCloud = (req.query.purgeCloud ?? 'true') !== 'false';

    const report = await prisma.report.findUnique({
      where: { reportNumber },
      select: { id: true, reportNumber: true, type: true, specimenImageKey: true },
    });
    if (!report) throw new HttpError(404, 'Report not found');

    let cloud = { result: 'skipped' };
    if (purgeCloud && report.specimenImageKey) {
      cloud = await deletePublicId(report.specimenImageKey);
    }

    await prisma.report.delete({ where: { id: report.id } });

    return res.status(200).json({
      deleted: true,
      by: 'reportNumber',
      report: { id: report.id, reportNumber: report.reportNumber, type: report.type },
      cloudinary: cloud,
    });
  } catch (err) {
    next(err);
  }
}

function buildVerifyUrl(reportNumber, qrCode) {
  const base = process.env.VERIFY_BASE_URL || 'https://example.com/verify';
  const u = new URL(base);
  u.searchParams.set('num', reportNumber);
  if (qrCode) u.searchParams.set('code', qrCode);
  return u.toString();
}

function pickDetails(report) {
  switch (report.type) {
    case 'GEMSTONE':  return report.gemstone  || null;
    case 'DIAMOND':   return report.diamond   || null;
    case 'JEWELLERY': return report.jewellery || null;
    case 'GOLD':      return report.gold      || null;
    case 'RUDRAKSHA': return report.rudraksha || null;
    default: return null;
  }
}

/**
 * GET /api/reports/by-number/:reportNumber
 * Returns all information for a single report (base + type-specific row).
 */
export async function getReportByNumber(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber || '').trim();
    if (!reportNumber) throw new HttpError(400, 'reportNumber is required');

    const report = await prisma.report.findUnique({
      where: { reportNumber },
      include: {
        gemstone: true,
        diamond: true,
        jewellery: true,
        gold: true,
        rudraksha: true,
        // if you keep assets:
        assets: true,
      },
    });

    if (!report) throw new HttpError(404, 'Report not found');

    // a friendly shape: keep the raw record AND add a flattened `details` + `verifyUrl`
    const details = pickDetails(report);
    const verifyUrl = buildVerifyUrl(report.reportNumber, report.qrCode);

    return res.status(200).json({
      ...report,
      details,
      verifyUrl,
    });
  } catch (err) {
    next(err);
  }
}


function parseMaybeJSON(val) {
  if (val == null) return undefined;
  if (typeof val !== 'string') return val;
  try { return JSON.parse(val); } catch { return undefined; }
}

/**
 * PUT /api/reports/by-number/:reportNumber
 * Immutable: type, reportNumber, qrCode
 * Body (JSON or multipart form-data):
 *   - status?: 'DRAFT'|'ISSUED'|'REVOKED'
 *   - templateCardVersion?: string
 *   - templateA4Version?: string
 *   - renderSnapshot?: object
 *   - details?: object (fields for the specific type)
 *   - specimen?: file (multipart only) -> compress & replace
 */
export async function updateReportByNumber(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber || '').trim();
    if (!reportNumber) throw new HttpError(400, 'reportNumber is required');

    const existing = await prisma.report.findUnique({
      where: { reportNumber },
      include: {
        gemstone: true, diamond: true, jewellery: true, gold: true, rudraksha: true,
      }
    });
    if (!existing) throw new HttpError(404, 'Report not found');

    // Guard: do not allow changing immutable fields (ignore or error)
    const bad = [];
    if (req.body?.type && req.body.type !== existing.type) bad.push('type');
    if (req.body?.reportNumber && req.body.reportNumber !== existing.reportNumber) bad.push('reportNumber');
    if (req.body?.qrCode && req.body.qrCode !== existing.qrCode) bad.push('qrCode');
    if (bad.length) throw new HttpError(400, `Cannot change: ${bad.join(', ')}`);

    // Gather allowed base updates
    const status = req.body?.status;
    const templateCardVersion = req.body?.templateCardVersion;
    const templateA4Version   = req.body?.templateA4Version;
    const renderSnapshot      = parseMaybeJSON(req.body?.renderSnapshot) ?? (typeof req.body?.renderSnapshot === 'object' ? req.body.renderSnapshot : undefined);

    /** @type {Record<string, any>} */
    const baseUpdate = {};
    if (status) baseUpdate.status = status;
    if (templateCardVersion) baseUpdate.templateCardVersion = templateCardVersion;
    if (templateA4Version)   baseUpdate.templateA4Version   = templateA4Version;
    if (renderSnapshot)      baseUpdate.renderSnapshot      = renderSnapshot;

    // Type-specific details (object or JSON string if multipart)
    const details = parseMaybeJSON(req.body?.details) ?? (typeof req.body?.details === 'object' ? req.body.details : undefined);

    const updates = [];

    // 1) base report update (if any fields)
    if (Object.keys(baseUpdate).length > 0) {
      updates.push(prisma.report.update({ where: { id: existing.id }, data: baseUpdate }));
    }

    // 2) details update (upsert to be safe)
    if (details && Object.keys(details).length > 0) {
      switch (existing.type) {
        case 'GEMSTONE':
          updates.push(prisma.gemstoneReport.upsert({
            where: { reportId: existing.id },
            update: details,
            create: { reportId: existing.id, ...details }
          }));
          break;
        case 'DIAMOND':
          updates.push(prisma.diamondReport.upsert({
            where: { reportId: existing.id },
            update: details,
            create: { reportId: existing.id, ...details }
          }));
          break;
        case 'JEWELLERY':
          updates.push(prisma.jewelleryReport.upsert({
            where: { reportId: existing.id },
            update: details,
            create: { reportId: existing.id, ...details }
          }));
          break;
        case 'GOLD':
          updates.push(prisma.goldReport.upsert({
            where: { reportId: existing.id },
            update: details,
            create: { reportId: existing.id, ...details }
          }));
          break;
        case 'RUDRAKSHA':
          updates.push(prisma.rudrakshaReport.upsert({
            where: { reportId: existing.id },
            update: details,
            create: { reportId: existing.id, ...details }
          }));
          break;
        default:
          throw new HttpError(400, 'Unsupported type');
      }
    }

    // 3) optional specimen replacement
    if (req.file && req.file.buffer) {
      const normalized = await compressToTarget(req.file.buffer, {
        targetBytes: 50 * 1024, tolerancePct: 0.10, maxWidth: 900, qMin: 35, qMax: 70
      });

      // re-use same publicId so URLs stay stable (Cloudinary will version the asset)
      const publicId = existing.specimenImageKey || cloudinaryPublicIdFor(existing.id, existing.reportNumber);
      const uploadRes = await uploadBufferToCloudinary(normalized.buffer, publicId); // should overwrite the same public_id

      updates.push(prisma.report.update({
        where: { id: existing.id },
        data: {
          specimenImageKey:   uploadRes.public_id,
          specimenImageMime:  normalized.mime,
          specimenImageSize:  uploadRes.bytes  ?? normalized.size,
          specimenImageWidth: uploadRes.width  ?? normalized.width  ?? 0,
          specimenImageHeight: uploadRes.height ?? normalized.height ?? 0,
          specimenImageSha256: normalized.sha256,
          specimenImageUrl:     uploadRes.secure_url,
          specimenImageVersion: uploadRes.version ?? null,
          specimenImageFormat:  uploadRes.format  ?? null,
        }
      }));
    }

    // Run all updates (if none, it's a no-op)
    if (updates.length) await Promise.all(updates);

    // Return the fresh record
    const final = await prisma.report.findUnique({
      where: { id: existing.id },
      include: { gemstone: true, diamond: true, jewellery: true, gold: true, rudraksha: true }
    });

    return res.status(200).json(final);
  } catch (err) {
    next(err);
  }
}