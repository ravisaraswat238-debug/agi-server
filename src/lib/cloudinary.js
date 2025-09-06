// @ts-check
import { v2 as cloudinary } from 'cloudinary';

/** @typedef {'upload'|'authenticated'|'private'} CloudinaryUploadType */

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure:     true,
});

const _rawType = (process.env.CLOUDINARY_DELIVERY_TYPE || 'upload').trim();
const _typeMap = { upload: 'upload', authenticated: 'authenticated', private: 'private' };
/** @type {CloudinaryUploadType} */
const DELIVERY_TYPE = (_typeMap[_rawType] || 'upload');

export function cloudinaryPublicIdFor(reportId, reportNumber) {
  const slug = String(reportNumber).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const year = new Date().getFullYear();
  return `reports/${year}/${reportId}/specimen/${slug}`;
}

/**
 * @param {Buffer} buffer
 * @param {string} publicId
 * @returns {Promise<import('cloudinary').UploadApiResponse>}
 */
export function uploadBufferToCloudinary(buffer, publicId) {
  /** @type {import('cloudinary').UploadApiOptions} */
  const options = {
    public_id: publicId,
    resource_type: 'image',
    type: DELIVERY_TYPE,
    overwrite: true,
    invalidate: false,  // <— faster; no purge on first upload
    use_filename: false,
    unique_filename: false,
  };

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
    stream.end(buffer);
  });
}

export async function deletePublicId(publicId) {
  if (!publicId) return { result: 'not_requested' };
  try {
    const res = await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true,
    });
    return res;
  } catch (err) {
    return { result: 'error', error: String(err?.message || err) };
  }
}