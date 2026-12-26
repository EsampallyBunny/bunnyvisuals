// Admin only: everything that needs the Cloudinary secret.
//   sign     – signature for a direct browser upload (large files)
//   ingest   – copy an original from Supabase Storage to Cloudinary
//   finalize – attach an uploaded Cloudinary video and prepare streaming
//   delete   – remove a video, its files and its database row
import { HttpError, env, postHandler } from '../lib/http.mjs';
import { requireAdmin } from '../lib/supabase.mjs';
import * as cloudinary from '../lib/cloudinary.mjs';
import { isUuid } from '../../public/js/validate.js';

async function loadVideo(db, id) {
  if (!isUuid(id)) throw new HttpError(400, 'Invalid video.');
  const { data, error } = await db.from('videos').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, 'Video not found.');
  return data;
}

const ownsPublicId = (videoId, publicId) =>
  typeof publicId === 'string' &&
  new RegExp(`^${cloudinary.FOLDER}/${videoId}-\\d+$`).test(publicId);

const ownsPath = (videoId, path) =>
  typeof path === 'string' && new RegExp(`^${videoId}/\\d+\\.[a-z0-9]{2,5}$`).test(path);

/** Save the new Cloudinary video on the row, then clean up whatever it replaced. */
async function attach(db, video, publicId, storagePath) {
  const asset = await cloudinary.getVideo(publicId);
  let streaming = true;
  try {
    await cloudinary.prepareStreaming(publicId, asset.width, asset.height);
  } catch (error) {
    // The original still plays; "Retry processing" in the dashboard tries again.
    console.error(error.message);
    streaming = false;
  }
  const { data, error } = await db.from('videos').update({
    source_type: 'upload',
    youtube_id: null,
    cloudinary_public_id: publicId,
    cloudinary_version: asset.version,
    width: asset.width ?? null,
    height: asset.height ?? null,
    duration: asset.duration ?? asset.video_metadata?.duration ?? null,
    storage_path: storagePath,
  }).eq('id', video.id).select().single();
  if (error) throw new Error(error.message);

  if (video.cloudinary_public_id && video.cloudinary_public_id !== publicId) {
    await cloudinary.destroyVideo(video.cloudinary_public_id).catch((e) => console.error(e.message));
  }
  if (video.storage_path && video.storage_path !== storagePath) {
    await db.storage.from('originals').remove([video.storage_path]);
  }
  return { video: data, streaming };
}

const actions = {
  async sign({ db, body }) {
    const video = await loadVideo(db, body.videoId);
    const publicId = `${cloudinary.FOLDER}/${video.id}-${Date.now()}`;
    return {
      publicId,
      uploadUrl: `https://api.cloudinary.com/v1_1/${env('CLOUDINARY_CLOUD_NAME')}/video/upload`,
      fields: cloudinary.signedParams({ public_id: publicId }),
    };
  },

  async ingest({ db, body }) {
    const video = await loadVideo(db, body.videoId);
    const path = body.storagePath || video.storage_path;
    if (!ownsPath(video.id, path)) throw new HttpError(400, 'No original file found for this video.');
    const publicId = `${cloudinary.FOLDER}/${video.id}-${path.match(/(\d+)\./)[1]}`;

    // Remember the original first, so a retry is possible if the copy fails.
    if (!video.storage_path) {
      const { error } = await db.from('videos').update({ storage_path: path }).eq('id', video.id);
      if (error) throw new Error(error.message);
      video.storage_path = path;
    }

    // A previous attempt may have reached Cloudinary already.
    let exists = true;
    try { await cloudinary.getVideo(publicId); }
    catch (error) { if (error.status !== 404) throw error; exists = false; }

    if (!exists) {
      const { data, error } = await db.storage.from('originals').createSignedUrl(path, 3600);
      if (error) throw new HttpError(502, `Storage: ${error.message}`);
      await cloudinary.uploadFromUrl(data.signedUrl, publicId);
    }
    return attach(db, video, publicId, path);
  },

  async finalize({ db, body }) {
    const video = await loadVideo(db, body.videoId);
    const publicId = body.publicId || video.cloudinary_public_id;
    if (!ownsPublicId(video.id, publicId)) throw new HttpError(400, 'Invalid Cloudinary video.');
    // Keep a stored original only if it belongs to this video (new upload),
    // or to the upload that is already attached (retry).
    let keep = publicId === video.cloudinary_public_id ? video.storage_path : null;
    if (body.storagePath) {
      if (!ownsPath(video.id, body.storagePath)) throw new HttpError(400, 'Invalid original file.');
      keep = body.storagePath;
    }
    return attach(db, video, publicId, keep);
  },

  async delete({ db, body }) {
    const video = await loadVideo(db, body.videoId);
    // Remove files first: if this fails the row stays, so you can retry.
    if (video.cloudinary_public_id) await cloudinary.destroyVideo(video.cloudinary_public_id);
    for (const [bucket, folder] of [['originals', video.id], ['thumbnails', video.id]]) {
      const { data, error } = await db.storage.from(bucket).list(folder);
      if (error) throw new HttpError(502, `Storage: ${error.message}`);
      if (data?.length) {
        const { error: removeError } = await db.storage.from(bucket).remove(data.map((f) => `${folder}/${f.name}`));
        if (removeError) throw new HttpError(502, `Storage: ${removeError.message}`);
      }
    }
    const { error } = await db.from('videos').delete().eq('id', video.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },
};

export default postHandler(async ({ req, body }) => {
  const { db } = await requireAdmin(req);
  if (!Object.hasOwn(actions, body.action)) throw new HttpError(400, 'Unknown action.');
  return actions[body.action]({ db, body });
});

export const config = { path: '/api/admin/media' };
