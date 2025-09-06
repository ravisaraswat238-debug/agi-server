// @ts-check
import sharp from 'sharp';
import crypto from 'crypto';

/**
 * Heuristic compressor: scales down, tries AVIF then WebP to hit target.
 * Returns { buffer, size, width, height, mime, sha256 }
 */
export async function compressToTarget(
  inputBuffer,
  {
    targetBytes = 50 * 1024,
    tolerancePct = 0.10,
    maxWidth = 900,
    qMin = 30,
    qMax = 70,
    preferFormat = 'avif',   // 'avif' | 'webp' | 'jpeg'
    fallbackFormat = 'webp',
  } = {}
) {
  const img = sharp(inputBuffer, { failOnError: false });
  const meta = await img.metadata();
  const scale = meta.width && meta.width > maxWidth ? maxWidth / meta.width : 1;
  const base = img.rotate().resize({
    width: meta.width ? Math.round(meta.width * scale) : maxWidth,
    withoutEnlargement: true,
    fit: 'inside',
    fastShrinkOnLoad: true,
  });

  async function tryFormat(fmt) {
    let lo = qMin, hi = qMax, best = null;
    for (let i = 0; i < 6; i += 1) {           // small binary search
      const q = Math.round((lo + hi) / 2);
      const out =
        fmt === 'avif' ? await base.clone().avif({ quality: q, effort: 2 }).toBuffer({ resolveWithObject: true }) :
        fmt === 'webp' ? await base.clone().webp({ quality: q }).toBuffer({ resolveWithObject: true }) :
                         await base.clone().jpeg({ quality: q, mozjpeg: true }).toBuffer({ resolveWithObject: true });
      const within = out.data.length <= targetBytes * (1 + tolerancePct);
      best = out;
      if (within) hi = q - 1; else lo = q + 1;
    }
    return best;
  }

  let out = await tryFormat(preferFormat);
  if (!out || out.data.length > targetBytes * (1 + tolerancePct)) {
    out = await tryFormat(fallbackFormat);
  }

  const sha256 = crypto.createHash('sha256').update(out.data).digest('hex');
  const mime = preferFormat === 'avif' && (!out.info.format || out.info.format === 'avif') ? 'image/avif'
            : out.info.format === 'webp' ? 'image/webp'
            : 'image/jpeg';

  return {
    buffer: out.data,
    size: out.data.length,
    width: out.info.width,
    height: out.info.height,
    mime,
    sha256,
  };
}
