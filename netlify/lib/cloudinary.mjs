// Server-only Cloudinary calls (signed with the API secret).
import { createHash } from 'node:crypto';
import { env, HttpError } from './http.mjs';
import { eagerTransformations } from '../../public/js/media-urls.js';

export const FOLDER = 'bunny-portfolio';

export function sign(params, secret) {
  const base = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1').update(base + secret).digest('hex');
}

export function signedParams(params) {
  const withTime = { ...params, timestamp: Math.floor(Date.now() / 1000) };
  return {
    ...withTime,
    signature: sign(withTime, env('CLOUDINARY_API_SECRET')),
    api_key: env('CLOUDINARY_API_KEY'),
  };
}

const api = (path) => `https://api.cloudinary.com/v1_1/${env('CLOUDINARY_CLOUD_NAME')}/${path}`;

async function parse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || `HTTP ${response.status}`;
    throw new HttpError(response.status === 404 ? 404 : 502, `Cloudinary: ${message}`);
  }
  return data;
}

async function post(path, params, extra = {}) {
  const form = new URLSearchParams({ ...signedParams(params), ...extra });
  return parse(await fetch(api(path), { method: 'POST', body: form }));
}

/** Cloudinary downloads the original from a temporary Supabase link. */
export function uploadFromUrl(url, publicId) {
  return post('video/upload', { public_id: publicId, overwrite: 'true' }, { file: url });
}

/** Details of an uploaded video, read from Cloudinary itself. */
export async function getVideo(publicId) {
  const auth = Buffer.from(`${env('CLOUDINARY_API_KEY')}:${env('CLOUDINARY_API_SECRET')}`).toString('base64');
  const path = publicId.split('/').map(encodeURIComponent).join('/');
  return parse(await fetch(api(`resources/video/upload/${path}?media_metadata=true`), {
    headers: { Authorization: `Basic ${auth}` },
  }));
}

/** Prepare the HLS stream, the MP4 fallback and the poster in the background. */
export function prepareStreaming(publicId, width, height) {
  return post('video/explicit', {
    public_id: publicId,
    type: 'upload',
    eager: eagerTransformations(width, height).join('|'),
    eager_async: 'true',
  });
}

export function destroyVideo(publicId) {
  return post('video/destroy', { public_id: publicId, invalidate: 'true' });
}
