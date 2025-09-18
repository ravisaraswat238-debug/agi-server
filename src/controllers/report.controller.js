// @ts-check
/** @typedef {import('../generated/prisma').Prisma.ReportGetPayload<{ include: { gemstone: true, diamond: true, jewellery: true, gold: true, rudraksha: true } }>} FullReport */

import crypto from 'crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient, Prisma as PrismaNS } from '../generated/prisma/index.js';
import { compressToTarget } from '../services/image.util.js';
import { cloudinaryPublicIdFor, deletePublicId, uploadBufferToCloudinary } from '../lib/cloudinary.js';
import { HttpError } from '../lib/http-error.js';

/* --------------------------------- config --------------------------------- */

const prisma = new PrismaClient();

const DEFAULT_CARD_VERSION = process.env.DEFAULT_CARD_VERSION || 'gemstone-card-v1';
const DEFAULT_SHEET_VERSION = process.env.DEFAULT_SHEET_VERSION || 'gemstone-large-v1';

const TEMPLATES_ROOT = process.env.TEMPLATES_ROOT || 'src/templates';
const PUBLIC_TEMPLATES_BASE_URL = process.env.PUBLIC_TEMPLATES_BASE_URL || '/templates';
const CARD_BG_BASENAME = process.env.CARD_BG_BASENAME || 'card-1004x650@300.jpg';
const LARGE_BG_BASENAME = process.env.LARGE_BG_BASENAME || 'large-1080x1350.jpg';

const CARD_RENDER_SCALE = Number(process.env.CARD_RENDER_SCALE || 2);
const SHEET_RENDER_SCALE = Number(process.env.SHEET_RENDER_SCALE || 2);

const VALID_TYPES = new Set(['GEMSTONE', 'DIAMOND', 'JEWELLERY', 'GOLD', 'RUDRAKSHA']);
const isDev = (process.env.NODE_ENV || '').toLowerCase() !== 'production';

/* ------------------------------ small helpers ----------------------------- */

function randomCode(len = 18) {
  return crypto.randomBytes(Math.ceil(len * 0.75)).toString('base64url').slice(0, len);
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
  const base = process.env.VERIFY_BASE_URL || 'https://agigemlab.netlify.app/verify';
  const u = new URL(base);
  u.searchParams.set('num', report.reportNumber);
  return u.toString();
}

function resolveDescriptorPath(type, variant /* 'card' | 'large' */) {
  const typeDir = path.resolve(process.cwd(), TEMPLATES_ROOT, String(type).toLowerCase());
  return path.join(typeDir, variant === 'large' ? 'large.json' : 'card.json');
}

function backgroundUrlFor(variant /* 'card' | 'large' */) {
  const file = variant === 'large' ? LARGE_BG_BASENAME : CARD_BG_BASENAME;
  return `${PUBLIC_TEMPLATES_BASE_URL}/backgrounds/${file}`;
}

/* -------- descriptor cache (avoids disk reads on every request) ---------- */

const _descriptorCache = new Map(); // key: `${type}:${variant}` -> { mtimeMs, parsed }

async function loadDescriptorCached(type, variant) {
  const jsonPath = resolveDescriptorPath(type, variant);

  if (!isDev) {
    const key = `${type}:${variant}`;
    try {
      const st = await fs.stat(jsonPath);
      const cached = _descriptorCache.get(key);
      if (cached && cached.mtimeMs === st.mtimeMs) return cached.parsed;
      const parsed = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
      _descriptorCache.set(key, { mtimeMs: st.mtimeMs, parsed });
      return parsed;
    } catch {
      throw new HttpError(500, `Descriptor not found for "${type}" (${variant}) at ${jsonPath}`);
    }
  }

  // dev: always fresh read so edits are reflected immediately
  try {
    return JSON.parse(await fs.readFile(jsonPath, 'utf8'));
  } catch {
    throw new HttpError(500, `Descriptor not found for "${type}" (${variant}) at ${jsonPath}`);
  }
}

/** Build the render bundle sent to the frontend */
async function buildRenderBundle(report, variant /* 'card' | 'large' */) {
  const descriptor = await loadDescriptorCached(report.type, variant);
  const values = buildValues(report);

  return {
    template: {
      type: report.type,
      variant,                                 // 'card' | 'large'
      id: variant === 'large'
        ? (report.templateSheetVersion || DEFAULT_SHEET_VERSION)
        : (report.templateCardVersion || DEFAULT_CARD_VERSION),
      version: Date.now(),                     // simple cache-buster for FE if needed
      bgUrl: backgroundUrlFor(variant),
      suggestedScale: variant === 'large' ? SHEET_RENDER_SCALE : CARD_RENDER_SCALE,
    },
    descriptor,                                // positions, sizes, etc.
    values,                                    // all report fields flattened
    specimenUrl: report.specimenImageUrl || null,
    qrContent: qrContent(report),              // FE will draw QR from this string
  };
}

/* ------------------------------- SUBMIT API ------------------------------- */
/**
 * Creates Report + nested details, compresses specimen (~50KB),
 * uploads to Cloudinary, updates metadata, returns full report.
 * Optimizations:
 *  - pre-generate id to avoid a readback for publicId composition
 *  - compress and create run concurrently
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
  if (!VALID_TYPES.has(String(type))) throw new HttpError(400, 'Unsupported type');
  if (typeof reportNumber === 'string' && reportNumber.trim() === '') reportNumber = undefined;

  // start compression immediately
  const compressPromise = compressToTarget(specimenFileBuffer, {
    targetBytes: 50 * 1024,
    tolerancePct: 0.10,
    maxWidth: 900,
    qMin: 35,
    qMax: 70,
  });

  // prepare nested by type
  /** @type {Record<string, any>} */
  const nested = {};
  switch (type) {
    case 'GEMSTONE': nested.gemstone = { create: details }; break;
    case 'DIAMOND': nested.diamond = { create: details }; break;
    case 'JEWELLERY': nested.jewellery = { create: details }; break;
    case 'GOLD': nested.gold = { create: details }; break;
    case 'RUDRAKSHA': nested.rudraksha = { create: details }; break;
  }

  // pre-generate id so Cloudinary key stays stable without re-query
  const newId = crypto.randomUUID();

  const base = await prisma.report.create({
    data: {
      id: newId,
      type,
      ...(reportNumber ? { reportNumber } : {}),
      qrCode: randomCode(18),
      templateCardVersion: templateCardVersion ?? DEFAULT_CARD_VERSION,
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

  // finish compression
  let normalized;
  try {
    normalized = await compressPromise;
  } catch (err) {
    // rollback base row if compression fails
    try { await prisma.report.delete({ where: { id: base.id } }); } catch { }
    throw err;
  }

  // upload (versioned by Cloudinary under same public_id)
  const publicId = cloudinaryPublicIdFor(base.id, base.reportNumber);
  const uploadRes = await uploadBufferToCloudinary(normalized.buffer, publicId);

  // persist image metadata
  return prisma.report.update({
    where: { id: base.id },
    data: {
      specimenImageKey: uploadRes.public_id,
      specimenImageMime: normalized.mime,
      specimenImageSize: uploadRes.bytes ?? normalized.size,
      specimenImageWidth: uploadRes.width ?? normalized.width ?? 0,
      specimenImageHeight: uploadRes.height ?? normalized.height ?? 0,
      specimenImageSha256: normalized.sha256,
      specimenImageUrl: uploadRes.secure_url,
      specimenImageVersion: uploadRes.version ?? null,
      specimenImageFormat: uploadRes.format ?? null,
    },
    // return just what FE needs most of the time; fetch more in dedicated GETs
    select: {
      id: true, type: true, reportNumber: true, specimenImageUrl: true,
      templateCardVersion: true, templateSheetVersion: true,
    },
  });
}

/* ------------------------------- BUNDLES ---------------------------------- */
/**
 * GET /api/reports/:reportNumber/render-bundle?variant=card|large
 * Optimization: include only the single type-specific relation needed.
 */
export async function getRenderBundle(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber || '').trim();
    const variantRaw = String(req.query.variant || 'card').toLowerCase();
    const variant = variantRaw === 'large' ? 'large' : 'card';
    if (!reportNumber) throw new HttpError(400, 'reportNumber is required');

    // fetch minimal data first to know type
    const base = await prisma.report.findUnique({
      where: { reportNumber },
      select: {
        id: true, type: true, reportNumber: true, qrCode: true,
        specimenImageUrl: true, templateCardVersion: true, templateSheetVersion: true,
      },
    });
    if (!base) throw new HttpError(404, 'Report not found');

    // fetch only the matching detail table to keep the payload lean
    const include = {};
    if (base.type === 'GEMSTONE') include.gemstone = true;
    if (base.type === 'DIAMOND') include.diamond = true;
    if (base.type === 'JEWELLERY') include.jewellery = true;
    if (base.type === 'GOLD') include.gold = true;
    if (base.type === 'RUDRAKSHA') include.rudraksha = true;

    const report = await prisma.report.findUnique({
      where: { id: base.id },
      include,
    });

    const bundle = await buildRenderBundle({ ...base, ...report }, variant);
    // (optional) add caching headers for FE/CDN
    res.setHeader('Cache-Control', 'private, max-age=60');
    return res.status(200).json(bundle);
  } catch (err) {
    next(err);
  }
}

/* ------------------------------- LIST API -------------------------------- */
/*  KEEPING YOUR OPTIMIZED VERSION EXACTLY AS IS  */

const MODEL_FIELDS = (() => {
  const map = new Map();
  for (const m of PrismaNS?.dmmf?.datamodel?.models || []) {
    map.set(m.name, new Set(m.fields.map(f => f.name)));
  }
  return map;
})();

function modelHasField(modelName, fieldName) {
  const set = MODEL_FIELDS.get(modelName);
  return !!(set && set.has(fieldName));
}

function buildSafeRelationOr(modelName, relationKey, q, candidateFields) {
  const sub = [];
  for (const f of candidateFields) {
    if (modelHasField(modelName, f)) {
      sub.push({ [f]: { contains: q, mode: 'insensitive' } });
    }
  }
  return sub.length ? { [relationKey]: { OR: sub } } : null;
}

export async function listReports(req, res, next) {
  try {
    const limitRaw = Number(req.query.limit ?? 50);
    const limit = Math.min(Math.max(1, limitRaw || 50), 50);
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;

    const type = typeof req.query.type === 'string' ? req.query.type.trim() : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;

    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : undefined;

    /** @type {any} */
    const where = {};
    if (type) where.type = type;
    if (status) where.status = status;

    if (dateFrom || dateTo) {
      const startOfDay = (iso) => { const d = new Date(iso); if (Number.isNaN(d.getTime())) return undefined; d.setHours(0, 0, 0, 0); return d; };
      const endOfDay = (iso) => { const d = new Date(iso); if (Number.isNaN(d.getTime())) return undefined; d.setHours(23, 59, 59, 999); return d; };
      const gte = dateFrom ? startOfDay(dateFrom) : undefined;
      const lte = dateTo ? endOfDay(dateTo) : undefined;
      if (gte || lte) {
        where.issuedAt = {};
        if (gte) where.issuedAt.gte = gte;
        if (lte) where.issuedAt.lte = lte;
      }
    }

    if (q && q.length > 0) {
      const or = [];
      or.push(
        { reportNumber: { equals: q } },
        { reportNumber: { startsWith: q, mode: 'insensitive' } },
      );

      const rels = [
        ['gemstone', 'GemstoneReport'],
        ['diamond', 'DiamondReport'],
        ['jewellery', 'JewelleryReport'],
        ['gold', 'GoldReport'],
        ['rudraksha', 'RudrakshaReport'],
      ];

      const fieldMap = {
        GemstoneReport: ['identificationName', 'identification', 'colour', 'shape', 'dimension', 'dimensions', 'weight', 'refractiveIndex', 'specificGravity', 'hardness', 'comments'],
        DiamondReport: ['identificationName', 'identification', 'colour', 'shape', 'dimension', 'dimensions', 'weight', 'clarity', 'symmetry', 'girdle', 'fluorescence', 'comments'],
        JewelleryReport: ['identificationName', 'identification', 'dimension', 'description', 'finish', 'comments'],
        GoldReport: ['identificationName', 'identification', 'dimension', 'description', 'finish', 'comments'],
        RudrakshaReport: ['identificationName', 'identification', 'colour', 'shape', 'dimension', 'dimensions', 'weight', 'specificGravity', 'faces', 'artificialFaces', 'comments'],
      };

      for (const [relKey, modelName] of rels) {
        if (type && type !== relKey.toUpperCase()) continue;
        const safe = buildSafeRelationOr(modelName, relKey, q, fieldMap[modelName] || []);
        if (safe) or.push(safe);
      }

      where.OR = or;
    }

    const rows = await prisma.report.findMany({
      where,
      orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      select: {
        id: true,
        type: true,
        status: true,
        reportNumber: true,
        issuedAt: true,
        specimenImageUrl: true,
      },
    });

    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;

    res.json({
      data,
      pagination: {
        nextCursor: hasMore ? data[data.length - 1].id : null,
        hasMore,
        limit,
      },
    });
  } catch (err) {
    next(err);
  }
}

/* --------------------------------- DELETE -------------------------------- */
/**
 * Optimization:
 *  - single SELECT (id, key) → optional Cloudinary delete → DB delete
 *  - Cloud delete is isolated so a Cloudinary blip doesn’t block DB cleanup
 */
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
      try {
        cloud = await deletePublicId(report.specimenImageKey);
      } catch {
        // keep going – we still delete the DB row
        cloud = { result: 'error' };
      }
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

/* ---------------------------------- GET ---------------------------------- */
/**
 * Optimization:
 *  - two-step fetch to include only the needed type relation (smaller, faster)
 */
function buildVerifyUrl(reportNumber, qrCode) {
  const base = process.env.VERIFY_BASE_URL || 'https://agigemlab.com';
  const u = new URL(base);
  u.searchParams.set('num', reportNumber);
  if (qrCode) u.searchParams.set('code', qrCode);
  return u.toString();
}

function pickDetailsJoined(report) {
  switch (report.type) {
    case 'GEMSTONE': return report.gemstone || null;
    case 'DIAMOND': return report.diamond || null;
    case 'JEWELLERY': return report.jewellery || null;
    case 'GOLD': return report.gold || null;
    case 'RUDRAKSHA': return report.rudraksha || null;
    default: return null;
  }
}

export async function getReportByNumber(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber || '').trim();
    if (!reportNumber) throw new HttpError(400, 'reportNumber is required');

    // 1) fetch only base report columns that actually exist on Report
    const base = await prisma.report.findUnique({
      where: { reportNumber },
      select: {
        id: true,
        type: true,
        status: true,
        reportNumber: true,
        qrCode: true,
        issuedAt: true,
        specimenImageUrl: true,
        templateCardVersion: true,
        templateSheetVersion: true
      },
    });
    if (!base) throw new HttpError(404, 'Report not found');

    // 2) include only the relevant detail relation (+assets if you use them)
    const include = { assets: true };
    if (base.type === 'GEMSTONE') include.gemstone = true;
    if (base.type === 'DIAMOND') include.diamond = true;
    if (base.type === 'JEWELLERY') include.jewellery = true;
    if (base.type === 'GOLD') include.gold = true;
    if (base.type === 'RUDRAKSHA') include.rudraksha = true;

    const joined = await prisma.report.findUnique({
      where: { id: base.id },
      include,
    });

    // 3) flatten details + verify URL
    const details = pickDetailsJoined(joined);
    const verifyUrl = buildVerifyUrl(base.reportNumber, base.qrCode);

    // optional: expose identificationName at top level for convenience
    const identificationName =
      details?.identificationName ?? details?.identification ?? null;

    return res.status(200).json({
      ...joined,
      details,
      verifyUrl,
      identificationName, // remove this line if you don't want the alias
    });
  } catch (err) {
    next(err);
  }
}

export async function getPublicReportByNumber(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber || '').trim();
    if (!reportNumber) throw new HttpError(400, 'reportNumber is required');

    const base = await prisma.report.findUnique({
      where: { reportNumber },
      select: {
        id: true,
        type: true,
        status: true,
        reportNumber: true,
        qrCode: true,
        issuedAt: true,
        specimenImageUrl: true,
        templateCardVersion: true,
        templateSheetVersion: true
      },
    });
    if (!base) throw new HttpError(404, 'Report not found');

    if (base.status!=='ISSUED'){
      throw new HttpError(404, 'Report not found');
    }

    const include = { assets: true };
    if (base.type === 'GEMSTONE') include.gemstone = true;
    if (base.type === 'DIAMOND') include.diamond = true;
    if (base.type === 'JEWELLERY') include.jewellery = true;
    if (base.type === 'GOLD') include.gold = true;
    if (base.type === 'RUDRAKSHA') include.rudraksha = true;

    const joined = await prisma.report.findUnique({
      where: { id: base.id },
      include,
    });

    // 3) flatten details + verify URL
    const details = pickDetailsJoined(joined);
    const verifyUrl = buildVerifyUrl(base.reportNumber, base.qrCode);

    // optional: expose identificationName at top level for convenience
    const identificationName =
      details?.identificationName ?? details?.identification ?? null;

    return res.status(200).json({
      ...joined,
      details,
      verifyUrl,
      identificationName, // remove this line if you don't want the alias
    });
  } catch (err) {
    next(err);
  }
}

/* --------------------------------- UPDATE -------------------------------- */
/**
 * Optimization:
 *  - build minimal update object
 *  - single $transaction for (base update + details upsert + optional image upload metadata)
 *  - avoid re-fetching everything; only one final fetch with the single relation included
 */
function parseMaybeJSON(val) {
  if (val == null) return undefined;
  if (typeof val !== 'string') return val;
  try { return JSON.parse(val); } catch { return undefined; }
}

export async function updateReportByNumber(req, res, next) {
  try {
    const reportNumber = String(req.params.reportNumber || '').trim();
    if (!reportNumber) throw new HttpError(400, 'reportNumber is required');

    const existing = await prisma.report.findUnique({
      where: { reportNumber },
      select: {
        id: true, type: true, reportNumber: true, qrCode: true,
        specimenImageKey: true,
      }
    });
    if (!existing) throw new HttpError(404, 'Report not found');

    // immutables
    const bad = [];
    if (req.body?.type && req.body.type !== existing.type) bad.push('type');
    if (req.body?.reportNumber && req.body.reportNumber !== existing.reportNumber) bad.push('reportNumber');
    if (req.body?.qrCode && req.body.qrCode !== existing.qrCode) bad.push('qrCode');
    if (bad.length) throw new HttpError(400, `Cannot change: ${bad.join(', ')}`);

    const baseUpdate = {};
    if (req.body?.status) baseUpdate.status = req.body.status;
    if (req.body?.templateCardVersion) baseUpdate.templateCardVersion = req.body.templateCardVersion;
    if (req.body?.templateA4Version) baseUpdate.templateA4Version = req.body.templateA4Version;
    const renderSnapshot = parseMaybeJSON(req.body?.renderSnapshot) ?? (typeof req.body?.renderSnapshot === 'object' ? req.body.renderSnapshot : undefined);
    if (renderSnapshot) baseUpdate.renderSnapshot = renderSnapshot;

    const details = parseMaybeJSON(req.body?.details) ?? (typeof req.body?.details === 'object' ? req.body.details : undefined);

    // optional image replacement
    let uploadRes = null;
    if (req.file && req.file.buffer) {
      const normalized = await compressToTarget(req.file.buffer, {
        targetBytes: 50 * 1024, tolerancePct: 0.10, maxWidth: 900, qMin: 35, qMax: 70
      });
      const publicId = existing.specimenImageKey || cloudinaryPublicIdFor(existing.id, existing.reportNumber);
      uploadRes = await uploadBufferToCloudinary(normalized.buffer, publicId);
      baseUpdate.specimenImageKey = uploadRes.public_id;
      baseUpdate.specimenImageMime = normalized.mime;
      baseUpdate.specimenImageSize = uploadRes.bytes ?? normalized.size;
      baseUpdate.specimenImageWidth = uploadRes.width ?? normalized.width ?? 0;
      baseUpdate.specimenImageHeight = uploadRes.height ?? normalized.height ?? 0;
      baseUpdate.specimenImageSha256 = normalized.sha256;
      baseUpdate.specimenImageUrl = uploadRes.secure_url;
      baseUpdate.specimenImageVersion = uploadRes.version ?? null;
      baseUpdate.specimenImageFormat = uploadRes.format ?? null;
    }

    const tx = [];

    if (Object.keys(baseUpdate).length > 0) {
      tx.push(prisma.report.update({ where: { id: existing.id }, data: baseUpdate }));
    }

    if (details && Object.keys(details).length > 0) {
      switch (existing.type) {
        case 'GEMSTONE':
          tx.push(prisma.gemstoneReport.upsert({ where: { reportId: existing.id }, update: details, create: { reportId: existing.id, ...details } }));
          break;
        case 'DIAMOND':
          tx.push(prisma.diamondReport.upsert({ where: { reportId: existing.id }, update: details, create: { reportId: existing.id, ...details } }));
          break;
        case 'JEWELLERY':
          tx.push(prisma.jewelleryReport.upsert({ where: { reportId: existing.id }, update: details, create: { reportId: existing.id, ...details } }));
          break;
        case 'GOLD':
          tx.push(prisma.goldReport.upsert({ where: { reportId: existing.id }, update: details, create: { reportId: existing.id, ...details } }));
          break;
        case 'RUDRAKSHA':
          tx.push(prisma.rudrakshaReport.upsert({ where: { reportId: existing.id }, update: details, create: { reportId: existing.id, ...details } }));
          break;
        default:
          throw new HttpError(400, 'Unsupported type');
      }
    }

    if (tx.length) await prisma.$transaction(tx);

    // final lean fetch with only needed relation
    const include = {};
    if (existing.type === 'GEMSTONE') include.gemstone = true;
    if (existing.type === 'DIAMOND') include.diamond = true;
    if (existing.type === 'JEWELLERY') include.jewellery = true;
    if (existing.type === 'GOLD') include.gold = true;
    if (existing.type === 'RUDRAKSHA') include.rudraksha = true;

    const final = await prisma.report.findUnique({
      where: { id: existing.id },
      include,
    });

    return res.status(200).json(final);
  } catch (err) {
    next(err);
  }
}
