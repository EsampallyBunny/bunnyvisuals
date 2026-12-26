
import { createClient } from '@supabase/supabase-js';
import { isUuid } from '../../../public/js/validate.js';
import { eagerTransformations } from '../../../public/js/media-urls.js';

const FOLDER = 'bunny-portfolio';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function required(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new HttpError(503, `Missing server setting: ${name}`);
  return value;
}

// Cloudflare-compatible SHA-1 used for Cloudinary signatures.
async function sha1(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-1', bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function signedParams(params, env) {
  const apiSecret = required(env, 'CLOUDINARY_API_SECRET');
  const apiKey = required(env, 'CLOUDINARY_API_KEY');

  const withTime = {
    ...params,
    timestamp: Math.floor(Date.now() / 1000),
  };

  const base = Object.keys(withTime)
    .filter((key) => withTime[key] !== undefined && withTime[key] !== '')
    .sort()
    .map((key) => `${key}=${withTime[key]}`)
    .join('&');

  return {
    ...withTime,
    signature: await sha1(base + apiSecret),
    api_key: apiKey,
  };
}

function cloudinaryUrl(env, path) {
  const cloudName = required(env, 'CLOUDINARY_CLOUD_NAME');
  return `https://api.cloudinary.com/v1_1/${cloudName}/${path}`;
}

async function parseCloudinary(response) {
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message = data?.error?.message || `HTTP ${response.status}`;
    throw new HttpError(
      response.status === 404 ? 404 : 502,
      `Cloudinary: ${message}`,
    );
  }

  return data;
}

async function cloudinaryPost(path, params, env, extra = {}) {
  const signed = await signedParams(params, env);
  const form = new URLSearchParams();

  for (const [key, value] of Object.entries({ ...signed, ...extra })) {
    if (value !== undefined && value !== null) {
      form.set(key, String(value));
    }
  }

  const response = await fetch(cloudinaryUrl(env, path), {
    method: 'POST',
    body: form,
  });

  return parseCloudinary(response);
}

async function getCloudinaryVideo(publicId, env) {
  const key = required(env, 'CLOUDINARY_API_KEY');
  const secret = required(env, 'CLOUDINARY_API_SECRET');

  const encodedId = publicId
    .split('/')
    .map(encodeURIComponent)
    .join('/');

  const credentials = btoa(`${key}:${secret}`);

  const response = await fetch(
    cloudinaryUrl(env, `resources/video/upload/${encodedId}?media_metadata=true`),
    {
      headers: {
        Authorization: `Basic ${credentials}`,
      },
    },
  );

  return parseCloudinary(response);
}

async function destroyCloudinaryVideo(publicId, env) {
  return cloudinaryPost(
    'video/destroy',
    { public_id: publicId, invalidate: 'true' },
    env,
  );
}

async function uploadFromUrl(url, publicId, env) {
  return cloudinaryPost(
    'video/upload',
    { public_id: publicId, overwrite: 'true' },
    env,
    { file: url },
  );
}

async function prepareStreaming(publicId, width, height, env) {
  return cloudinaryPost(
    'video/explicit',
    {
      public_id: publicId,
      type: 'upload',
      eager: eagerTransformations(width, height).join('|'),
      eager_async: 'true',
    },
    env,
  );
}

function ownsPublicId(videoId, publicId) {
  return typeof publicId === 'string' &&
    new RegExp(`^${FOLDER}/${videoId}-\\d+$`).test(publicId);
}

function ownsPath(videoId, path) {
  return typeof path === 'string' &&
    new RegExp(`^${videoId}/\\d+\\.[a-z0-9]{2,5}$`).test(path);
}

async function loadVideo(db, id) {
  if (!isUuid(id)) throw new HttpError(400, 'Invalid video.');

  const { data, error } = await db
    .from('videos')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, 'Video not found.');

  return data;
}

async function attach(db, video, publicId, storagePath, env) {
  const asset = await getCloudinaryVideo(publicId, env);

  let streaming = true;

  try {
    await prepareStreaming(publicId, asset.width, asset.height, env);
  } catch (error) {
    console.error('Streaming preparation failed:', error.message);
    streaming = false;
  }

  const { data, error } = await db
    .from('videos')
    .update({
      source_type: 'upload',
      youtube_id: null,
      cloudinary_public_id: publicId,
      cloudinary_version: asset.version,
      width: asset.width ?? null,
      height: asset.height ?? null,
      duration: asset.duration ?? asset.video_metadata?.duration ?? null,
      storage_path: storagePath,
    })
    .eq('id', video.id)
    .select()
    .single();

  if (error) throw new Error(error.message);

  if (
    video.cloudinary_public_id &&
    video.cloudinary_public_id !== publicId
  ) {
    await destroyCloudinaryVideo(video.cloudinary_public_id, env)
      .catch((e) => console.error(e.message));
  }

  if (video.storage_path && video.storage_path !== storagePath) {
    await db.storage.from('originals').remove([video.storage_path]);
  }

  return { video: data, streaming };
}

async function handleAction(action, db, body, env) {
  switch (action) {
    case 'sign': {
      const video = await loadVideo(db, body.videoId);
      const publicId = `${FOLDER}/${video.id}-${Date.now()}`;

      return {
        publicId,
        uploadUrl: `https://api.cloudinary.com/v1_1/${required(env, 'CLOUDINARY_CLOUD_NAME')}/video/upload`,
        fields: await signedParams({ public_id: publicId }, env),
      };
    }

    case 'ingest': {
      const video = await loadVideo(db, body.videoId);
      const path = body.storagePath || video.storage_path;

      if (!ownsPath(video.id, path)) {
        throw new HttpError(400, 'No original file found for this video.');
      }

      const match = path.match(/(\d+)\./);
      const publicId = `${FOLDER}/${video.id}-${match[1]}`;

      if (!video.storage_path) {
        const { error } = await db
          .from('videos')
          .update({ storage_path: path })
          .eq('id', video.id);

        if (error) throw new Error(error.message);
        video.storage_path = path;
      }

      let exists = true;

      try {
        await getCloudinaryVideo(publicId, env);
      } catch (error) {
        if (error.status !== 404) throw error;
        exists = false;
      }

      if (!exists) {
        const { data, error } = await db.storage
          .from('originals')
          .createSignedUrl(path, 3600);

        if (error) {
          throw new HttpError(502, `Storage: ${error.message}`);
        }

        await uploadFromUrl(data.signedUrl, publicId, env);
      }

      return attach(db, video, publicId, path, env);
    }

    case 'finalize': {
      const video = await loadVideo(db, body.videoId);
      const publicId = body.publicId || video.cloudinary_public_id;

      if (!ownsPublicId(video.id, publicId)) {
        throw new HttpError(400, 'Invalid Cloudinary video.');
      }

      let keep = publicId === video.cloudinary_public_id
        ? video.storage_path
        : null;

      if (body.storagePath) {
        if (!ownsPath(video.id, body.storagePath)) {
          throw new HttpError(400, 'Invalid original file.');
        }

        keep = body.storagePath;
      }

      return attach(db, video, publicId, keep, env);
    }

    case 'delete': {
      const video = await loadVideo(db, body.videoId);

      if (video.cloudinary_public_id) {
        await destroyCloudinaryVideo(video.cloudinary_public_id, env);
      }

      for (const [bucket, folder] of [
        ['originals', video.id],
        ['thumbnails', video.id],
      ]) {
        const { data, error } = await db.storage
          .from(bucket)
          .list(folder);

        if (error) {
          throw new HttpError(502, `Storage: ${error.message}`);
        }

        if (data?.length) {
          const { error: removeError } = await db.storage
            .from(bucket)
            .remove(data.map((file) => `${folder}/${file.name}`));

          if (removeError) {
            throw new HttpError(502, `Storage: ${removeError.message}`);
          }
        }
      }

      const { error } = await db
        .from('videos')
        .delete()
        .eq('id', video.id);

      if (error) throw new Error(error.message);

      return { ok: true };
    }

    default:
      throw new HttpError(400, 'Unknown action.');
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const authorization = request.headers.get('authorization') || '';
    const token = authorization.replace(/^Bearer\s+/i, '').trim();

    if (!token) throw new HttpError(401, 'Please sign in.');

    const db = createClient(
      required(env, 'SUPABASE_URL'),
      required(env, 'SUPABASE_SERVICE_ROLE_KEY'),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const { data, error } = await db.auth.getUser(token);

    if (error || !data?.user) {
      throw new HttpError(401, 'Your session has expired. Please sign in again.');
    }

    const { data: admin, error: adminError } = await db
      .from('admins')
      .select('user_id')
      .eq('user_id', data.user.id)
      .maybeSingle();

    if (adminError) throw new Error(adminError.message);
    if (!admin) throw new HttpError(403, 'This account is not authorised.');

    const contentLength = Number(request.headers.get('content-length') || 0);

    if (contentLength > 20000) {
      throw new HttpError(413, 'Request is too large.');
    }

    const rawBody = await request.text();

    if (rawBody.length > 20000) {
      throw new HttpError(413, 'Request is too large.');
    }

    let body;

    try {
      body = JSON.parse(rawBody || '{}');
    } catch {
      throw new HttpError(400, 'Invalid request.');
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new HttpError(400, 'Invalid request.');
    }

    return json(
      await handleAction(body.action, db, body, env),
    );
  } catch (error) {
    console.error('Admin media function error:', error);

    return json(
      {
        error: error instanceof HttpError
          ? error.message
          : 'Something went wrong on the server. Please try again.',
      },
      error instanceof HttpError ? error.status : 500,
    );
  }
}
