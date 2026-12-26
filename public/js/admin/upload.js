// Moving files: original to Supabase Storage, streaming copy to Cloudinary.
import { accessToken, config, db, serverCall, unwrap } from './api.js';

// Above this size Cloudinary cannot reliably fetch the file from Supabase in one
// request, so the browser sends it to Cloudinary in pieces instead.
const MAX_FETCH_BYTES = 95 * 1024 * 1024;
const CLOUDINARY_CHUNK = 20 * 1024 * 1024;

const extension = (file) => (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);

export async function uploadThumbnail(videoId, file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('The thumbnail must be a JPG, PNG or WebP image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('The thumbnail must be smaller than 5 MB.');
  const type = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
  const path = `${videoId}/${Date.now()}.${type}`;
  unwrap(await db.storage.from('thumbnails').upload(path, file, { contentType: file.type, cacheControl: '31536000' }));
  return { path, url: db.storage.from('thumbnails').getPublicUrl(path).data.publicUrl };
}

/** Large Supabase projects have a dedicated, faster upload host. */
function resumableEndpoint() {
  const url = new URL(config.supabaseUrl);
  if (url.hostname.endsWith('.supabase.co')) {
    url.hostname = url.hostname.replace(/\.supabase\.co$/, '.storage.supabase.co');
  }
  return `${url.origin}/storage/v1/upload/resumable`;
}

function uploadOriginal(path, file, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const upload = new window.tus.Upload(file, {
      endpoint: resumableEndpoint(),
      retryDelays: [0, 2000, 5000, 10000, 20000],
      chunkSize: 6 * 1024 * 1024, // required by Supabase
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      headers: { apikey: config.supabaseAnonKey },
      // A long upload can outlive the login token, so refresh it per request.
      onBeforeRequest: async (request) => request.setHeader('Authorization', `Bearer ${await accessToken()}`),
      metadata: {
        bucketName: 'originals',
        objectName: path,
        contentType: file.type || 'video/mp4',
        cacheControl: '3600',
      },
      onProgress: (sent, total) => onProgress(sent / total),
      onError: (error) => {
        const status = error.originalResponse?.getStatus?.();
        const failure = new Error(status === 413
          ? 'The file is larger than your Supabase storage limit.'
          : `Upload to Supabase failed: ${error.message}`);
        failure.tooLarge = status === 413;
        reject(failure);
      },
      onSuccess: () => resolve(),
    });
    signal.addEventListener('abort', () => { upload.abort(true).catch(() => {}); reject(new DOMException('Cancelled', 'AbortError')); }, { once: true });
    upload.start();
  });
}

function sendChunk(url, form, headers, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    request.onload = () => {
      let data = {};
      try { data = JSON.parse(request.responseText); } catch { /* handled below */ }
      if (request.status >= 200 && request.status < 300) resolve(data);
      else reject(new Error(`Cloudinary: ${data.error?.message || `HTTP ${request.status}`}`));
    };
    request.onerror = () => reject(new Error('The connection to Cloudinary was interrupted.'));
    request.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    signal.addEventListener('abort', () => request.abort(), { once: true });
    request.send(form);
  });
}

async function uploadDirect(videoId, file, onProgress, signal) {
  const { uploadUrl, publicId, fields } = await serverCall('/api/admin/media', { action: 'sign', videoId });
  const uploadId = crypto.randomUUID();
  for (let start = 0; start < file.size; start += CLOUDINARY_CHUNK) {
    signal.throwIfAborted();
    const end = Math.min(start + CLOUDINARY_CHUNK, file.size);
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append('file', file.slice(start, end), file.name);
    const headers = file.size > CLOUDINARY_CHUNK
      ? { 'X-Unique-Upload-Id': uploadId, 'Content-Range': `bytes ${start}-${end - 1}/${file.size}` }
      : {};
    await sendChunk(uploadUrl, form, headers, (part) => onProgress((start + part * (end - start)) / file.size), signal);
  }
  return publicId;
}

/**
 * Store the original and prepare streaming.
 * Returns { video, warnings }.
 */
export async function processVideo(videoId, file, { onStep, signal }) {
  if (file.type && !file.type.startsWith('video/')) throw new Error('Choose a video file.');
  const warnings = [];
  const ext = extension(file);
  let storagePath = `${videoId}/${Date.now()}.${ext.length >= 2 ? ext : 'mp4'}`;

  onStep('Saving the original to Supabase Storage', 0);
  try {
    await uploadOriginal(storagePath, file, (p) => onStep('Saving the original to Supabase Storage', p), signal);
  } catch (error) {
    if (!error.tooLarge) throw error;
    storagePath = null;
    warnings.push('The original was NOT saved in Supabase because it exceeds your storage limit. Keep your own copy, or raise the limit and replace the file.');
  }
  signal.throwIfAborted();

  let result = null;
  if (storagePath && file.size <= MAX_FETCH_BYTES) {
    onStep('Sending the video to Cloudinary', null);
    try {
      result = await serverCall('/api/admin/media', { action: 'ingest', videoId, storagePath });
    } catch (error) {
      // Gateway errors and time-outs can be solved by uploading from the browser.
      if (![502, 504, 500].includes(error.status)) throw error;
      console.warn('Cloudinary fetch failed, uploading directly.', error.message);
    }
  }
  if (!result) {
    const publicId = await uploadDirect(videoId, file, (p) => onStep('Uploading to Cloudinary', p), signal);
    onStep('Preparing streaming', null);
    result = await serverCall('/api/admin/media', { action: 'finalize', videoId, publicId, ...(storagePath && { storagePath }) });
  }
  if (!result.streaming) warnings.push('The video was uploaded, but adaptive streaming could not be started. Use “Retry processing” on the video.');
  return { video: result.video, warnings };
}
