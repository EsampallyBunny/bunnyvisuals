// Full-screen capable video player.
// Plays adaptive HLS first, then an optimised MP4, then the uploaded original.
import { el } from './dom.js';
import { cloudinaryUrls, thumbnailUrl } from './media-urls.js';

let dialog;
let stage;
let hls = null;
let hlsLoading = null;

function loadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  hlsLoading ||= new Promise((resolve) => {
    const script = el('script', { src: '/vendor/hls.min.js' });
    script.onload = () => resolve(window.Hls);
    script.onerror = () => { hlsLoading = null; script.remove(); resolve(null); };
    document.head.append(script);
  });
  return hlsLoading;
}

function stop() {
  hls?.destroy();
  hls = null;
  const video = stage?.querySelector('video');
  if (video) { video.removeAttribute('src'); video.load(); }
  stage?.replaceChildren();
}

function build() {
  if (dialog) return;
  stage = el('div', { class: 'player__stage' });
  dialog = el('dialog', { class: 'player', 'aria-labelledby': 'player-title' },
    el('div', { class: 'player__panel' },
      el('div', { class: 'player__bar' },
        el('h2', { id: 'player-title', class: 'player__title' }),
        el('div', { class: 'player__tools' },
          el('select', { class: 'player__quality', 'aria-label': 'Video quality', hidden: true }),
          el('button', { type: 'button', class: 'player__btn player__fs' }, 'Full screen'),
          el('button', { type: 'button', class: 'player__btn player__close', 'aria-label': 'Close player' }, 'Close'),
        ),
      ),
      stage,
      el('p', { class: 'player__desc' }),
      el('p', { class: 'player__note', role: 'status' }),
    ),
  );
  document.body.append(dialog);
  dialog.querySelector('.player__close').addEventListener('click', () => dialog.close());
  dialog.querySelector('.player__fs').addEventListener('click', () => {
    const media = stage.querySelector('video, iframe');
    if (!media) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (media.requestFullscreen) media.requestFullscreen().catch(() => {});
    else media.webkitEnterFullscreen?.(); // iPhone
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { stop(); document.documentElement.classList.remove('is-locked'); });
}

async function playUpload(video, cloudName) {
  const urls = cloudinaryUrls(cloudName, video);
  const note = dialog.querySelector('.player__note');
  const quality = dialog.querySelector('.player__quality');
  if (!urls) { note.textContent = 'This video is still being prepared.'; return; }

  const node = el('video', {
    controls: true, playsInline: true, preload: 'metadata', autoplay: true,
    poster: thumbnailUrl(cloudName, video),
  });
  stage.replaceChildren(node);
  const current = () => node.isConnected && dialog.open;
  const play = () => node.play().catch(() => {});

  const queue = [urls.mp4, urls.original];
  const useProgressive = () => {
    if (!current()) return;
    hls?.destroy();
    hls = null;
    quality.hidden = true;
    const next = queue.shift();
    if (!next) {
      note.textContent = 'This video could not be played yet. It may still be processing — try again in a few minutes.';
      return;
    }
    const position = node.currentTime;
    node.src = next;
    if (position) node.addEventListener('loadedmetadata', () => { node.currentTime = position; }, { once: true });
    play();
  };
  let usingHls = false;
  node.addEventListener('error', () => {
    if (hls) return; // hls.js reports its own errors
    if (usingHls) usingHls = false;
    useProgressive();
  });

  const Hls = await loadHls();
  if (!current()) return;
  if (Hls?.isSupported()) {
    hls = new Hls({ capLevelToPlayerSize: false, startLevel: -1 });
    let recovered = false;
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const levels = hls.levels
        .map((level, index) => ({ index, size: Math.min(level.width || level.height, level.height || level.width) }))
        .sort((a, b) => b.size - a.size);
      quality.replaceChildren(
        el('option', { value: '-1' }, 'Auto quality'),
        ...levels.map((l) => el('option', { value: String(l.index) }, `${l.size}p`)),
      );
      quality.hidden = levels.length < 2;
      quality.onchange = () => { if (hls) hls.currentLevel = Number(quality.value); };
      play();
    });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data.fatal) return;
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
        recovered = true;
        hls.recoverMediaError();
      } else useProgressive();
    });
    hls.loadSource(urls.hls);
    hls.attachMedia(node);
  } else if (node.canPlayType('application/vnd.apple.mpegurl')) {
    usingHls = true;
    node.src = urls.hls;
    play();
  } else useProgressive();
}

export function youtubeFrame(id, title) {
  return el('iframe', {
    src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&playsinline=1`,
    title,
    allow: 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen; web-share',
    allowFullscreen: true,
    referrerPolicy: 'strict-origin-when-cross-origin',
  });
}

export function openPlayer(video, cloudName) {
  build();
  stop();
  dialog.querySelector('.player__title').textContent = video.title;
  dialog.querySelector('.player__desc').textContent = video.description || '';
  dialog.querySelector('.player__note').textContent = '';
  dialog.querySelector('.player__quality').hidden = true;
  const portrait = video.height > video.width;
  dialog.classList.toggle('player--portrait', Boolean(portrait));
  dialog.showModal();
  document.documentElement.classList.add('is-locked');
  if (video.source_type === 'youtube') stage.replaceChildren(youtubeFrame(video.youtube_id, video.title));
  else playUpload(video, cloudName);
}
