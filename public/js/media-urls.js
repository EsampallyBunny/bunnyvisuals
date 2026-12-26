// How video, stream and thumbnail addresses are built.
// Used by the website AND the server, so the prepared files always match.

const MP4 = 'c_limit,h_1920,w_1920/q_auto,vc_h264';
const POSTER = 'so_auto/c_limit,h_1280,w_1280/q_auto';

/** Allow up to 4K when the original is larger than 1080p; never upscales. */
export function streamProfile(width, height) {
  const shortEdge = Math.min(width || 0, height || 0);
  return shortEdge > 1080 ? 'sp_auto:maxres_2160p' : 'sp_auto';
}

export function eagerTransformations(width, height) {
  return [`${streamProfile(width, height)}/m3u8`, `${MP4}/mp4`, `${POSTER}/jpg`];
}

export function cloudinaryUrls(cloudName, video) {
  if (!cloudName || !video?.cloudinary_public_id) return null;
  const base = `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/video/upload`;
  const version = video.cloudinary_version ? `v${video.cloudinary_version}/` : '';
  const id = video.cloudinary_public_id.split('/').map(encodeURIComponent).join('/');
  return {
    hls: `${base}/${streamProfile(video.width, video.height)}/${version}${id}.m3u8`,
    mp4: `${base}/${MP4}/${version}${id}.mp4`,
    original: `${base}/${version}${id}.mp4`,
    poster: `${base}/${POSTER}/${version}${id}.jpg`,
  };
}

export function youtubeId(input) {
  const text = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  try {
    const url = new URL(text);
    const host = url.hostname.replace(/^(www\.|m\.)/, '');
    let id = null;
    if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
  } catch {
    return null;
  }
}

export function thumbnailUrl(cloudName, video) {
  if (video.thumbnail_url) return video.thumbnail_url;
  if (video.source_type === 'youtube' && video.youtube_id) {
    return `https://i.ytimg.com/vi/${video.youtube_id}/hqdefault.jpg`;
  }
  return cloudinaryUrls(cloudName, video)?.poster || '';
}

export function formatDuration(seconds) {
  const s = Math.round(Number(seconds));
  if (!Number.isFinite(s) || s <= 0) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
