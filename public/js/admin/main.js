// Sign in, sign out and section switching.
// The database rules (not this file) are what keep the data private.
import { $, $$ } from '../dom.js';
import { configured, db, toast, unwrap } from './api.js';
import { initVideos, loadVideos, renderVideos } from './videos.js';
import { initCategories, loadCategories } from './categories.js';
import { initEnquiries, loadEnquiries, resetEnquiries, startNotifications } from './enquiries.js';
import { initSettings, loadSettings, renderSettings } from './settings.js';
import { store } from './store.js';

const TABS = ['videos', 'categories', 'settings', 'enquiries'];
const loginForm = $('#login-form');
const loginStatus = $('#login-status');
let currentUser = null;

function show(view) {
  $('#boot').hidden = true;
  $('#login-view').hidden = view !== 'login';
  $('#app-view').hidden = view !== 'app';
}

function showTab() {
  const name = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'videos';
  for (const tab of TABS) $(`#tab-${tab}`).hidden = tab !== name;
  $$('.tab').forEach((b) => {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}

function leave(message = '') {
  currentUser = null;
  resetEnquiries();
  store.videos = [];
  store.categories = [];
  $('#video-list').replaceChildren();
  $('#category-list').replaceChildren();
  $$('dialog[open]').forEach((d) => d.close());
  document.title = 'Dashboard — Bunny';
  loginStatus.textContent = message;
  show('login');
}

async function enter(user) {
  if (currentUser === user.id) return;
  const admin = unwrap(await db.from('admins').select('user_id').eq('user_id', user.id).maybeSingle());
  if (!admin) {
    await db.auth.signOut();
    leave('This account is not authorised to use the dashboard.');
    return;
  }
  currentUser = user.id;
  $('#user-email').textContent = user.email;
  loginForm.reset();
  showTab();
  show('app');
  const results = await Promise.allSettled([loadCategories().then(loadVideos), loadEnquiries(), loadSettings()]);
  results.filter((r) => r.status === 'rejected').forEach((r) => toast(r.reason.message, 'error'));
  if (currentUser) startNotifications();
}

async function start() {
  if (!configured) {
    $('#boot').textContent = 'The dashboard is not connected yet. Add SUPABASE_URL and SUPABASE_ANON_KEY to your environment variables, then build the site again. See README.md.';
    return;
  }
  initVideos();
  initCategories();
  initEnquiries();
  initSettings();
  store.on('categories', () => { if (currentUser) renderVideos(); });
  store.on('videos', () => { if (currentUser) renderSettings(); });
  addEventListener('hashchange', showTab);
  $$('.tab').forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.tab; }));

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = loginForm.querySelector('button');
    button.disabled = true;
    loginStatus.textContent = '';
    try {
      const { data, error } = await db.auth.signInWithPassword({
        email: loginForm.elements.email.value.trim(),
        password: loginForm.elements.password.value,
      });
      if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);
      await enter(data.user);
    } catch (error) {
      loginStatus.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  $('#logout').addEventListener('click', async () => {
    await db.auth.signOut();
    leave();
  });

  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && currentUser) leave('You have been signed out.');
  });

  try {
    // getUser() checks the saved session with the server.
    const { data: session } = await db.auth.getSession();
    if (!session.session) return leave();
    const { data, error } = await db.auth.getUser();
    if (error || !data.user) {
      await db.auth.signOut();
      return leave('Your session has expired. Please sign in again.');
    }
    await enter(data.user);
  } catch (error) {
    leave(error.message);
  }
}

start();
