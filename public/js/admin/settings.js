// Website settings: hero text, showreel, skills, contact and footer.
import { $, el } from '../dom.js';
import { db, run, toast, unwrap } from './api.js';
import { store } from './store.js';

const SUGGESTIONS = {
  skills: ['Video Editing', 'Cinematic Storytelling', 'Color Grading', 'Sound Design', 'Motion Graphics', 'Visual Effects', 'Short-form Editing', 'Long-form Editing'],
  software: ['DaVinci Resolve', 'Adobe Premiere Pro', 'After Effects'],
};
const TITLES = { skills: 'Skills (only what you can stand behind is shown publicly)', software: 'Software (only what you can stand behind is shown publicly)' };
const MAX_VIDEO = 20 * 1024 * 1024;

let saved = null;           // the row as last loaded
let lists = { skills: [], software: [] };
let socials = [];
const form = $('#settings-form');
const status = $('#settings-status');

const httpUrl = (value) => { try { return /^https?:$/.test(new URL(value).protocol); } catch { return false; } };

export async function loadSettings() {
  saved = unwrap(await db.from('site_settings').select('*').eq('id', 1).maybeSingle());
  fill();
}

function fill() {
  const s = saved || {};
  $('#s-name').value = s.portfolio_name || '';
  $('#s-heading').value = s.hero_heading || '';
  $('#s-description').value = s.hero_description || '';
  $('#s-email').value = s.contact_email || '';
  $('#s-footer').value = s.footer_text || '';
  lists = { skills: [...(s.skills || [])], software: [...(s.software || [])] };
  socials = (s.social_links || []).map((l) => ({ label: l.label || '', url: l.url || '' }));
  $('#s-video').value = '';
  $('#s-video-remove').checked = false;
  $('#s-video-remove-row').hidden = !s.hero_video_url;
  $('#s-video-current').textContent = s.hero_video_url ? 'A background video is set. Choose a file to replace it.' : 'No background video.';
  renderSettings();
}

export function renderSettings() {
  // Showreel menu
  const select = $('#s-showreel');
  const current = store.videos.find((v) => v.is_showreel)?.id || '';
  select.replaceChildren(el('option', { value: '' }, 'No showreel'),
    ...store.videos.filter((v) => v.is_published).map((v) => el('option', { value: v.id }, v.title)));
  select.value = current;
  select.dataset.initial = current;
  renderTags();
  renderSocials();
}

function renderTags() {
  for (const box of form.querySelectorAll('[data-tags]')) {
    const key = box.dataset.tags;
    const input = el('input', { placeholder: 'Add your own', maxLength: 40, 'aria-label': `Add your own ${key}` });
    const add = (value) => {
      const text = value.trim();
      if (text && !lists[key].some((x) => x.toLowerCase() === text.toLowerCase())) lists[key].push(text);
      renderTags();
    };
    box.replaceChildren(
      el('p', { class: 'tags__title' }, TITLES[key]),
      lists[key].length
        ? el('ul', { class: 'tags__list' }, ...lists[key].map((name, i) => el('li', { class: 'tag' }, name,
            el('button', { type: 'button', 'aria-label': `Remove ${name}`, onclick: () => { lists[key].splice(i, 1); renderTags(); } }, '×'))))
        : el('p', { class: 'hint' }, 'None added yet.'),
      el('div', { class: 'tags__suggest' }, ...SUGGESTIONS[key].filter((s) => !lists[key].includes(s)).map((s) =>
        el('button', { type: 'button', class: 'btn btn--small', onclick: () => add(s) }, `+ ${s}`))),
      el('div', { class: 'add-row' }, input,
        el('button', { type: 'button', class: 'btn btn--small', onclick: () => add(input.value) }, 'Add')));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(input.value); } });
  }
}

function renderSocials() {
  $('#s-socials').replaceChildren(...socials.map((link, i) => el('div', { class: 'social' },
    el('input', { value: link.label, placeholder: 'Name (e.g. Instagram)', maxLength: 40, 'aria-label': 'Link name', oninput: (e) => { link.label = e.target.value; } }),
    el('input', { value: link.url, type: 'url', placeholder: 'https://…', maxLength: 300, 'aria-label': 'Link address', oninput: (e) => { link.url = e.target.value; } }),
    el('button', { type: 'button', class: 'btn btn--small btn--danger', onclick: () => { socials.splice(i, 1); renderSocials(); } }, 'Remove'))));
}

async function save() {
  status.textContent = '';
  const links = socials.map((l) => ({ label: l.label.trim(), url: l.url.trim() })).filter((l) => l.label || l.url);
  const bad = links.find((l) => !httpUrl(l.url));
  if (bad) throw new Error(`“${bad.url || bad.label}” is not a valid link. Start it with https://`);
  const email = $('#s-email').value.trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid contact email.');

  const file = $('#s-video').files[0];
  if (file && (file.type !== 'video/mp4' || file.size > MAX_VIDEO)) throw new Error('The background video must be an MP4 file of 20 MB or less.');

  let url = saved?.hero_video_url ?? null;
  let path = saved?.hero_video_path ?? null;
  const oldPath = path;
  if (file) {
    path = `hero/${Date.now()}.mp4`;
    unwrap(await db.storage.from('site').upload(path, file, { contentType: 'video/mp4', cacheControl: '3600' }));
    url = db.storage.from('site').getPublicUrl(path).data.publicUrl;
  } else if ($('#s-video-remove').checked) {
    url = null; path = null;
  }

  saved = unwrap(await db.from('site_settings').upsert({
    id: 1,
    portfolio_name: $('#s-name').value.trim(),
    hero_heading: $('#s-heading').value.trim(),
    hero_description: $('#s-description').value.trim(),
    hero_video_url: url,
    hero_video_path: path,
    skills: lists.skills,
    software: lists.software,
    contact_email: email,
    social_links: links,
    footer_text: $('#s-footer').value.trim(),
    updated_at: new Date().toISOString(),
  }).select().single());
  if (oldPath && oldPath !== path) await db.storage.from('site').remove([oldPath]);

  // Showreel: the database keeps only one marked video.
  const choice = $('#s-showreel').value;
  if (choice !== $('#s-showreel').dataset.initial) {
    if (choice) unwrap(await db.from('videos').update({ is_showreel: true }).eq('id', choice).select());
    else unwrap(await db.from('videos').update({ is_showreel: false }).eq('is_showreel', true).select());
    store.videos = unwrap(await db.from('videos').select('*').order('created_at', { ascending: false }));
    store.emit('videos');
  }
  fill();
  toast('Settings saved. Refresh your website to see the changes.');
}

export function initSettings() {
  $('#s-social-add').addEventListener('click', () => { socials.push({ label: '', url: '' }); renderSocials(); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run($('#settings-save'), async () => {
      try { await save(); } catch (error) { status.textContent = error.message; throw error; }
    });
  });
}
