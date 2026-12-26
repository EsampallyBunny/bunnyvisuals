// Videos: list, upload, edit, publish, delete.
import { $, el } from '../dom.js';
import { openPlayer } from '../player.js';
import { formatDuration, thumbnailUrl, youtubeId } from '../media-urls.js';
import { config, db, formatDate, run, serverCall, toast, unwrap } from './api.js';
import { processVideo, uploadThumbnail } from './upload.js';
import { store } from './store.js';

const editor = $('#editor');
const form = $('#video-form');
const status = $('#editor-status');
const saveButton = $('#editor-save');
const progress = $('#progress');

let editing = null; // the video being edited, or null for a new one
let busy = null; // AbortController while saving
let previewUrl = null;

export async function loadVideos() {
  store.videos = unwrap(await db.from('videos').select('*').order('created_at', { ascending: false }));
  renderVideos();
  store.emit('videos');
}

const categoryName = (id) => store.categories.find((c) => c.id === id)?.name || 'No category';
const playable = (v) => (v.source_type === 'youtube' ? Boolean(v.youtube_id) : Boolean(v.cloudinary_public_id));

export function renderVideos() {
  const published = store.videos.filter((v) => v.is_published).length;
  $('#video-stats').replaceChildren(...[
    ['All videos', store.videos.length], ['Published', published], ['Drafts', store.videos.length - published],
  ].map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v)))));

  const select = $('#video-category');
  const chosen = select.value;
  select.replaceChildren(el('option', { value: '' }, 'All categories'),
    ...store.categories.map((c) => el('option', { value: c.id }, c.name)));
  select.value = store.categories.some((c) => c.id === chosen) ? chosen : '';

  const search = $('#video-search').value.trim().toLowerCase();
  const state = $('#video-state').value;
  const list = store.videos.filter((v) =>
    (!search || v.title.toLowerCase().includes(search)) &&
    (!select.value || v.category_id === select.value) &&
    (!state || v.is_published === (state === 'published')));

  $('#video-empty').textContent = list.length ? ''
    : store.videos.length ? 'No videos match these filters.' : 'No videos yet. Use “Upload new video” to add your first project.';
  $('#video-list').replaceChildren(...list.map(row));
}

function row(video) {
  const image = thumbnailUrl(config.cloudinaryCloudName, video);
  const ready = playable(video);
  const thumb = el('button', {
    type: 'button', class: 'video__thumb', 'aria-label': `Preview ${video.title}`, disabled: !ready,
    onclick: () => openPlayer(video, config.cloudinaryCloudName),
  }, ready ? 'Preview' : 'No video');
  if (image) {
    const img = el('img', { src: image, alt: '', loading: 'lazy' });
    img.addEventListener('error', () => img.remove(), { once: true });
    thumb.append(img);
  }

  const details = [
    categoryName(video.category_id),
    video.source_type === 'youtube' ? 'YouTube' : video.width && `${video.width}×${video.height}`,
    formatDuration(video.duration),
    formatDate(video.created_at),
  ].filter(Boolean).join(' · ');

  return el('li', { class: 'video', dataset: { id: video.id } },
    thumb,
    el('div', { class: 'video__info' },
      el('h2', {}, video.title),
      el('p', {},
        el('span', { class: `pill${video.is_published ? ' pill--live' : ''}` }, video.is_published ? 'Published' : 'Draft'),
        video.is_showreel && el('span', { class: 'pill pill--live' }, 'Showreel'),
        !ready && el('span', { class: 'pill pill--warn' }, 'Video not processed'),
        details)),
    el('div', { class: 'video__actions' },
      el('button', {
        type: 'button', class: `btn btn--small${video.is_published ? '' : ' btn--gold'}`,
        disabled: !video.is_published && !ready,
        onclick: (e) => run(e.currentTarget, () => setPublished(video, !video.is_published)),
      }, video.is_published ? 'Unpublish' : 'Publish'),
      el('button', { type: 'button', class: 'btn btn--small', onclick: () => openEditor(video) }, 'Edit'),
      video.source_type === 'upload' && (video.storage_path || video.cloudinary_public_id) && el('button', {
        type: 'button', class: 'btn btn--small',
        onclick: (e) => run(e.currentTarget, () => retry(video)),
      }, 'Retry processing'),
      el('button', {
        type: 'button', class: 'btn btn--small btn--danger',
        onclick: (e) => run(e.currentTarget, () => remove(video)),
      }, 'Delete')));
}

async function setPublished(video, value) {
  unwrap(await db.from('videos').update({ is_published: value }).eq('id', video.id).select().single());
  toast(value ? 'Published. It is now visible on your website.' : 'Unpublished. It is hidden from your website.');
  await loadVideos();
}

async function retry(video) {
  // A stored original with no streaming copy is sent again; otherwise only re-prepare.
  const action = video.cloudinary_public_id ? 'finalize' : 'ingest';
  const result = await serverCall('/api/admin/media', { action, videoId: video.id });
  toast(result.streaming ? 'Processing started. Streaming may take a few minutes to be ready.' : 'Cloudinary could not start streaming yet. Try again later.');
  await loadVideos();
}

async function remove(video) {
  if (!confirm(`Delete “${video.title}” and its files permanently?`)) return;
  await serverCall('/api/admin/media', { action: 'delete', videoId: video.id });
  toast('Video deleted.');
  await loadVideos();
}

/* ── Editor ── */

function showSource() {
  const youtube = form.elements.source.value === 'youtube';
  $('#v-youtube-field').hidden = !youtube;
  $('#v-file-field').hidden = youtube;
}

function showPreview(url) {
  const box = $('#thumb-preview');
  box.hidden = !url;
  if (url) box.querySelector('img').src = url;
}

function openEditor(video = null) {
  if (!store.categories.length) { toast('Add a category first.', 'error'); return; }
  if (busy) { toast('The previous video is still saving. Please wait a moment.', 'error'); return; }
  editing = video;
  form.reset();
  status.textContent = '';
  progress.hidden = true;
  $('#editor-title').textContent = video ? 'Edit video' : 'Upload new video';
  $('#v-category').replaceChildren(el('option', { value: '' }, 'Choose a category'),
    ...store.categories.map((c) => el('option', { value: c.id }, c.name)));
  if (video) {
    form.elements.title.value = video.title;
    form.elements.description.value = video.description;
    form.elements.category.value = video.category_id;
    form.elements.source.value = video.source_type;
    form.elements.youtube.value = video.youtube_id ? `https://youtu.be/${video.youtube_id}` : '';
    form.elements.published.checked = video.is_published;
    form.elements.showreel.checked = video.is_showreel;
  } else {
    form.elements.published.checked = true;
  }
  $('#v-file-label').textContent = video?.cloudinary_public_id ? 'Replace video file (optional)' : 'Video file *';
  $('#thumb-remove-row').hidden = !video?.thumbnail_url;
  showPreview(video?.thumbnail_url || '');
  showSource();
  editor.showModal();
}

function setBusy(controller) {
  busy = controller;
  saveButton.disabled = Boolean(controller);
  saveButton.textContent = controller ? 'Saving…' : 'Save video';
  for (const field of form.querySelectorAll('input, select, textarea')) field.disabled = Boolean(controller);
}

function onStep(label, fraction) {
  progress.hidden = false;
  const bar = $('#progress-bar');
  if (fraction === null) {
    bar.removeAttribute('value');
    $('#progress-text').textContent = `${label}… keep this tab open.`;
  } else {
    const percent = Math.round(fraction * 100);
    bar.value = percent;
    $('#progress-text').textContent = `${label} — ${percent}%`;
  }
}

async function save() {
  const f = form.elements;
  const youtube = f.source.value === 'youtube';
  const title = f.title.value.trim();
  const file = youtube ? null : f.file.files[0];
  const thumbnail = f.thumbnail.files[0];
  const ytId = youtube ? youtubeId(f.youtube.value) : null;

  if (!title) throw new Error('Enter a title.');
  if (!f.category.value) throw new Error('Choose a category.');
  if (youtube && !ytId) throw new Error('Enter a valid YouTube video link.');
  if (!youtube && !file && !editing?.cloudinary_public_id) throw new Error('Choose a video file.');

  const publish = f.published.checked;
  const showreel = f.showreel.checked;
  const removeThumb = $('#thumb-remove').checked;
  const details = { title, description: f.description.value.trim(), category_id: f.category.value };

  const controller = new AbortController();
  setBusy(controller);
  const warnings = [];

  // 1. Make sure the row exists (new videos start as drafts).
  if (!editing) {
    editing = unwrap(await db.from('videos')
      .insert({ ...details, source_type: youtube ? 'youtube' : 'upload', youtube_id: ytId, is_published: false })
      .select().single());
  } else {
    editing = unwrap(await db.from('videos').update(details).eq('id', editing.id).select().single());
  }

  // 2. Thumbnail.
  const oldThumb = editing.thumbnail_path;
  if (thumbnail) {
    onStep('Uploading the thumbnail', null);
    const { path, url } = await uploadThumbnail(editing.id, thumbnail);
    editing = unwrap(await db.from('videos').update({ thumbnail_path: path, thumbnail_url: url }).eq('id', editing.id).select().single());
    if (oldThumb) await db.storage.from('thumbnails').remove([oldThumb]);
  } else if (removeThumb) {
    editing = unwrap(await db.from('videos').update({ thumbnail_path: null, thumbnail_url: null }).eq('id', editing.id).select().single());
    if (oldThumb) await db.storage.from('thumbnails').remove([oldThumb]);
  }

  // 3. The video itself.
  if (youtube) {
    editing = unwrap(await db.from('videos').update({ source_type: 'youtube', youtube_id: ytId }).eq('id', editing.id).select().single());
  } else if (file) {
    const result = await processVideo(editing.id, file, { onStep, signal: controller.signal });
    editing = result.video;
    warnings.push(...result.warnings);
  } else if (editing.source_type !== 'upload') {
    editing = unwrap(await db.from('videos').update({ source_type: 'upload', youtube_id: null }).eq('id', editing.id).select().single());
  }

  // 4. Publish state, once there is something to play.
  controller.signal.throwIfAborted();
  editing = unwrap(await db.from('videos').update({ is_published: publish, is_showreel: showreel }).eq('id', editing.id).select().single());

  warnings.forEach((w) => toast(w, 'error'));
  toast(publish ? 'Saved and published.' : 'Saved as a draft.');
}

export function initVideos() {
  $('#add-video').addEventListener('click', () => openEditor());
  $('#video-search').addEventListener('input', renderVideos);
  $('#video-category').addEventListener('change', renderVideos);
  $('#video-state').addEventListener('change', renderVideos);
  $('#v-source').addEventListener('change', showSource);

  $('#v-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file && !form.elements.title.value) form.elements.title.value = file.name.replace(/\.[^.]+$/, '').slice(0, 120);
    $('#v-file-hint').textContent = file
      ? `${file.name} — ${(file.size / 1048576).toFixed(1)} MB. Check this is within your Supabase and Cloudinary plan limits.`
      : 'MP4 or MOV (H.264 / H.265) recommended. 1080p and 4K originals are supported.';
  });
  $('#v-thumb').addEventListener('change', (e) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = e.target.files[0] ? URL.createObjectURL(e.target.files[0]) : null;
    showPreview(previewUrl || editing?.thumbnail_url || '');
  });

  const cancel = () => {
    if (busy) {
      if (!confirm('Stop this upload? The video stays in your list as saved so far.')) return;
      busy.abort();
    }
    editor.close();
  };
  $('#editor-cancel').addEventListener('click', cancel);
  editor.addEventListener('cancel', (e) => { e.preventDefault(); cancel(); });
  addEventListener('beforeunload', (e) => { if (busy) e.preventDefault(); });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    status.textContent = '';
    try {
      await save();
      setBusy(null);
      editor.close();
    } catch (error) {
      setBusy(null);
      progress.hidden = true;
      if (error.name !== 'AbortError') {
        console.error(error);
        status.textContent = editing
          ? `${error.message} Your details are saved as shown in the list; fix the problem and press Save again.`
          : error.message;
      }
    }
    await loadVideos().catch((e) => toast(e.message, 'error'));
  });
}
