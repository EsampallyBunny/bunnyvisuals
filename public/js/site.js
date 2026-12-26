// Public website behaviour.
import { $, $$, el } from './dom.js';
import { openPlayer } from './player.js';
import { formatDuration, thumbnailUrl } from './media-urls.js';
import { SERVICES, validateEnquiry } from './validate.js';

const config = window.BUNNY_CONFIG || {};
const DEFAULT_CATEGORIES = [
  'Color Grading', 'Transitions', 'Visual Effects (VFX)', 'Cinematic Edits',
  'Instagram Reels', 'YouTube Videos', 'Automotive Edits', 'Other',
].map((name) => ({ id: name, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '') }));
const PAGE_SIZE = 12;

const state = { categories: DEFAULT_CATEGORIES, videos: [], active: 'all', shown: PAGE_SIZE, status: 'loading' };

/* ── Navigation ── */
const nav = $('.nav');
const menuButton = $('.nav__toggle');
function setMenu(open) {
  nav.classList.toggle('is-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.textContent = open ? 'Close' : 'Menu';
}
menuButton.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')));
$$('.nav__links a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

function onScroll() {
  const max = document.documentElement.scrollHeight - innerHeight;
  document.documentElement.style.setProperty('--progress', max > 0 ? Math.min(1, scrollY / max) : 0);
  nav.classList.toggle('is-solid', scrollY > 24);
}
addEventListener('scroll', onScroll, { passive: true });
onScroll();

if ('IntersectionObserver' in window) {
  const spy = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      $$('.nav__links a').forEach((a) =>
        a.toggleAttribute('aria-current', a.getAttribute('href') === `#${entry.target.id}`));
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  $$('main section[id]').forEach((s) => spy.observe(s));

  const reveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) { entry.target.classList.add('is-visible'); reveal.unobserve(entry.target); }
    }
  }, { threshold: 0.08 });
  $$('[data-reveal]').forEach((n) => { n.classList.add('reveal'); reveal.observe(n); });
}

/* ── Hero timecode ── */
const timecode = $('#timecode');
if (timecode && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const start = performance.now();
  const pad = (n) => String(n).padStart(2, '0');
  setInterval(() => {
    const frames = Math.floor(((performance.now() - start) / 1000) * 24);
    const s = Math.floor(frames / 24);
    timecode.textContent = `00:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(frames % 24)}`;
  }, 83);
}

/* ── Portfolio ── */
const grid = $('#grid');
const filters = $('#filters');
const message = $('#work-message');
const more = $('#more');

const categoryName = (id) => state.categories.find((c) => c.id === id)?.name || '';

function card(video) {
  const image = el('img', {
    src: thumbnailUrl(config.cloudinaryCloudName, video), alt: '', loading: 'lazy', decoding: 'async',
  });
  image.addEventListener('error', () => image.remove(), { once: true });
  const length = formatDuration(video.duration);
  return el('li', { class: 'card' },
    el('button', {
      type: 'button', class: 'card__button', 'aria-label': `Play ${video.title}`,
      onclick: () => openPlayer(video, config.cloudinaryCloudName),
    },
      el('span', { class: 'card__media' }, image,
        el('span', { class: 'card__play', 'aria-hidden': 'true' }),
        length && el('span', { class: 'card__time' }, length)),
      el('span', { class: 'card__body' },
        el('span', { class: 'card__category' }, categoryName(video.category_id)),
        el('span', { class: 'card__title' }, video.title),
        video.description && el('span', { class: 'card__text' }, video.description)),
    ),
  );
}

const safeUrl = (value) => { try { return /^https?:$/.test(new URL(value).protocol) ? value : null; } catch { return null; } };
const hostLabel = (url) => new URL(url).hostname.replace(/^www\./, '').split('.')[0].replace(/^./, (c) => c.toUpperCase());

/** Applies what the owner saved in the dashboard. Empty values keep the built-in text. */
function applySettings(s) {
  if (!s) return;
  if (s.portfolio_name) {
    $('#hero-name').textContent = s.portfolio_name;
    $('#footer-name').textContent = s.portfolio_name;
    $('a.logo').textContent = s.portfolio_name.toUpperCase();
    $('#footer-logo').textContent = s.portfolio_name.toUpperCase();
    document.title = `${s.portfolio_name} — Video Editor`;
  }
  if (s.hero_heading) $('#hero-lead').textContent = s.hero_heading;
  if (s.hero_description) $('#hero-text').textContent = s.hero_description;
  const videoUrl = s.hero_video_url && safeUrl(s.hero_video_url);
  if (videoUrl && !matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.connection?.saveData) {
    $('#home').prepend(el('video', { class: 'hero__video', src: videoUrl, autoplay: true, muted: true, loop: true, playsinline: true, 'aria-hidden': 'true' }));
    const video = $('.hero__video'); video.muted = true; video.play().catch(() => {});
  }
  if (s.skills?.length) {
    $('#skills-list').replaceChildren(...s.skills.map((name) => el('li', { dataset: { reveal: '' }, class: 'is-visible' }, el('h3', {}, name))));
  }
  if (s.software?.length) $('#software-name').textContent = s.software.join(' · ');

  const socials = (s.social_links || []).map((l) => ({ label: String(l.label || ''), url: safeUrl(l.url) })).filter((l) => l.url);
  if (s.contact_email) {
    for (const a of $$('a[href^="mailto:"]')) { a.href = `mailto:${s.contact_email}`; if (a.textContent.includes('@')) a.textContent = s.contact_email; }
  }
  if (socials.length) {
    const emailItem = $('#contact-links li:first-child');
    $('#contact-links').replaceChildren(emailItem, ...socials.map((l) =>
      el('li', {}, el('span', {}, l.label || hostLabel(l.url)), el('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '')))));
    const mail = $('#footer-links li:last-child');
    $('#footer-links').replaceChildren(...socials.map((l) =>
      el('li', {}, el('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.label || hostLabel(l.url)))), mail);
  }
  if (s.footer_text) { $('#footer-text').textContent = s.footer_text; $('#footer-text').hidden = false; }
}

/** Shows the video marked as showreel in the dashboard, or an empty frame. */
function renderShowreel() {
  const video = state.videos.find((v) => v.is_showreel);
  if (!video) return;
  const image = el('img', { src: thumbnailUrl(config.cloudinaryCloudName, video), alt: '', loading: 'lazy' });
  image.addEventListener('error', () => image.remove(), { once: true });
  $('#reel-frame').replaceChildren(el('button', {
    type: 'button', class: 'reel__facade', 'aria-label': `Play showreel: ${video.title}`,
    onclick: () => openPlayer(video, config.cloudinaryCloudName),
  }, image, el('span', { class: 'card__play card__play--large', 'aria-hidden': 'true' })));
}

function renderFilters() {
  const options = [{ slug: 'all', name: 'All', count: state.videos.length },
    ...state.categories.map((c) => ({ ...c, count: state.videos.filter((v) => v.category_id === c.id).length }))];
  filters.replaceChildren(...options.map((option) =>
    el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(state.active === option.slug),
      dataset: { slug: option.slug },
      onclick: () => {
        state.active = option.slug;
        state.shown = PAGE_SIZE;
        history.replaceState(null, '', option.slug === 'all' ? location.pathname + '#work' : `?category=${option.slug}#work`);
        $$('.chip', filters).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === state.active)));
        renderGrid();
      },
    }, option.name, state.status === 'ready' && el('span', { class: 'chip__count' }, String(option.count)))));
}

function renderGrid() {
  const category = state.categories.find((c) => c.slug === state.active);
  const list = category ? state.videos.filter((v) => v.category_id === category.id) : state.videos;
  grid.replaceChildren(...list.slice(0, state.shown).map(card));
  more.hidden = list.length <= state.shown;

  let text = '';
  if (state.status === 'loading') text = 'Loading projects…';
  else if (state.status === 'error') text = 'Projects could not be loaded right now. Please try again later.';
  else if (!list.length) {
    text = category
      ? `No ${category.name} projects are published yet.`
      : 'Projects are being added.';
  }
  message.textContent = text;
  message.hidden = !text;
}

more.addEventListener('click', () => { state.shown += PAGE_SIZE; renderGrid(); });

async function query(path) {
  const response = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
    headers: { apikey: config.supabaseAnonKey },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

async function loadPortfolio() {
  const wanted = new URLSearchParams(location.search).get('category');
  if (wanted) state.active = wanted;
  renderFilters();
  renderGrid();
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    state.status = 'ready';
  } else {
    try {
      const columns = 'id,title,description,category_id,source_type,youtube_id,cloudinary_public_id,cloudinary_version,width,height,duration,thumbnail_url,is_showreel,created_at';
      const [categories, videos, settings] = await Promise.all([
        query('categories?select=id,name,slug&order=sort_order.asc,name.asc'),
        query(`videos?select=${columns}&is_published=eq.true&order=created_at.desc&limit=500`),
        query('site_settings?select=*&id=eq.1').catch(() => []),
      ]);
      applySettings(settings[0]);
      state.categories = categories;
      state.videos = videos;
      state.status = 'ready';
      renderShowreel();
    } catch (error) {
      console.error(error);
      state.status = 'error';
    }
  }
  if (state.active !== 'all' && !state.categories.some((c) => c.slug === state.active)) state.active = 'all';
  renderFilters();
  renderGrid();
}
loadPortfolio();

/* ── Enquiry form ── */
const form = $('#enquiry-form');
const formStatus = $('#form-status');
const submit = $('#enquiry-submit');
const service = $('#f-service');
service.append(...SERVICES.map((name) => el('option', { value: name }, name)));

function showErrors(errors) {
  for (const field of ['name', 'email', 'phone', 'service', 'details']) {
    const input = form.elements[field];
    const text = errors[field] || '';
    $(`#error-${field}`).textContent = text;
    input.setAttribute('aria-invalid', String(Boolean(text)));
  }
  const first = Object.keys(errors)[0];
  if (first) form.elements[first]?.focus();
}

form.addEventListener('input', (e) => {
  const name = e.target.name;
  if (e.target.getAttribute('aria-invalid') === 'true') {
    e.target.setAttribute('aria-invalid', 'false');
    $(`#error-${name}`).textContent = '';
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const { errors } = validateEnquiry(data);
  showErrors(errors);
  formStatus.dataset.tone = '';
  formStatus.textContent = '';
  if (Object.keys(errors).length) return;

  submit.disabled = true;
  submit.textContent = 'Sending…';
  try {
    const response = await fetch('/api/enquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(25000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (result.fields) showErrors(result.fields);
      throw new Error(response.status === 429
        ? 'Too many attempts. Please wait a while, or email me directly.'
        : result.error || 'Your enquiry could not be sent.');
    }
    form.reset();
    formStatus.dataset.tone = 'success';
    formStatus.textContent = 'Enquiry sent. Thank you — I will get back to you soon.';
  } catch (error) {
    formStatus.dataset.tone = 'error';
    const reason = error.name === 'TimeoutError' || error.name === 'TypeError'
      ? 'Your enquiry could not be sent. Check your connection and try again.'
      : error.message;
    formStatus.replaceChildren(`${reason} `,
      el('a', { href: 'mailto:esampallybunny083@gmail.com' }, 'Email esampallybunny083@gmail.com'));
  } finally {
    submit.disabled = false;
    submit.textContent = 'Send enquiry';
  }
});

$('#year').textContent = new Date().getFullYear();
