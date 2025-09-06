// @ts-check
import multer from 'multer';

// allow common image types incl. iPhone HEIC/HEIF
const DEFAULT_ALLOWED = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/tiff',
  'image/tif',
]);

/**
 * Create a configured Multer instance for image uploads (memory storage).
 * You can reuse this per route with different field names / counts.
 *
 * @param {{ maxMB?: number, allowed?: Set<string> }} [opts]
 */
export function createMulterImage(opts = {}) {
  const maxMB = Number.isFinite(opts.maxMB) ? Number(opts.maxMB) : 3; // default 3 MB
  const allowed = opts.allowed || DEFAULT_ALLOWED;

  const storage = multer.memoryStorage();

  /** @type {import('multer').Options['fileFilter']} */
  const fileFilter = (_req, file, cb) => {
    const ok = allowed.has(String(file.mimetype).toLowerCase());
    if (ok) return cb(null, true);
    const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname);
    err.message = 'Only image files are allowed (jpg, png, webp, heic, heif, tiff).';
    return cb(err);
  };

  const limits = { fileSize: maxMB * 1024 * 1024 };

  const base = multer({ storage, limits, fileFilter });

  // expose convenient builders so you can choose per-route
  return {
    /** single file under the given field name (default: 'specimen') */
    single: (field = 'specimen') => base.single(field),
    /** up to maxCount files under a field */
    array: (field = 'images', maxCount = 5) => base.array(field, maxCount),
    /** multiple named fields: [{ name, maxCount }] */
    fields: (fields) => base.fields(fields),
    /** raw Multer instance (if you need .any() or .none()) */
    instance: base,
  };
}

const storage = multer.memoryStorage();

function fileFilter(req, file, cb) {
  const ok = /^image\/(jpeg|png|webp|avif)$/.test(file.mimetype);
  if (!ok) return cb(new Error('Only JPEG/PNG/WebP/AVIF are allowed'));
  cb(null, true);
}

export const uploadSpecimen = multer({
  storage,
  fileFilter,
  limits: { fileSize: 3 * 1024 * 1024 } // 3 MB
});