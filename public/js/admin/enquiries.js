// Client enquiries and new-enquiry notifications.
import { $, el } from '../dom.js';
import { db, formatDate, run, serverCall, toast, unwrap } from './api.js';

const PAGE = 100;
const POLL_MS = 45000;
const STATUSES = ['New', 'Contacted', 'Completed'];

let enquiries = [];
let limit = PAGE;
let counts = { total: 0, unread: 0, New: 0, Contacted: 0, Completed: 0 };
let known = null; // ids already seen in this session
let channel = null;
let timer = null;
const open = new Set();

async function count(filter) {
  let query = db.from('enquiries').select('id', { count: 'exact', head: true });
  if (filter) query = query.eq(...filter);
  const { count: total, error } = await query;
  if (error) throw new Error(error.message);
  return total;
}

export async function loadEnquiries() {
  const [rows, total, unread, ...byStatus] = await Promise.all([
    db.from('enquiries')
      .select('id,name,email,phone,service,details,status,is_read,email_status,created_at')
      .order('created_at', { ascending: false }).limit(limit).then(unwrap),
    count(), count(['is_read', false]), ...STATUSES.map((s) => count(['status', s])),
  ]);
  enquiries = rows;
  counts = { total, unread, New: byStatus[0], Contacted: byStatus[1], Completed: byStatus[2] };

  if (known) {
    const fresh = rows.filter((r) => !known.has(r.id) && !r.is_read && Date.parse(r.created_at) > known.since);
    if (fresh.length) announce(fresh);
    rows.forEach((r) => known.add(r.id));
  } else {
    known = new Set(rows.map((r) => r.id));
    known.since = Date.now() - 60000;
  }
  render();
}

function announce(fresh) {
  const text = fresh.length === 1 ? `New enquiry from ${fresh[0].name}` : `${fresh.length} new enquiries`;
  toast(text);
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification('BUNNY portfolio', { body: text, icon: '/assets/favicon.svg', tag: fresh[0].id }); } catch { /* some phones block this */ }
  }
}

function renderBadge() {
  const badge = $('#badge');
  badge.hidden = !counts.unread;
  badge.textContent = String(counts.unread);
  badge.setAttribute('aria-label', `${counts.unread} unread`);
  const banner = $('#new-banner');
  banner.hidden = !counts.unread || location.hash === '#enquiries';
  banner.textContent = `You have ${counts.unread} unread ${counts.unread === 1 ? 'enquiry' : 'enquiries'}. Open Client Enquiries`;
  document.title = `${counts.unread ? `(${counts.unread}) ` : ''}Dashboard — Bunny`;
}

async function update(id, values) {
  unwrap(await db.from('enquiries').update(values).eq('id', id));
  await loadEnquiries();
}

function item(enquiry) {
  const field = (label, value) => el('div', {}, el('dt', {}, label), el('dd', {}, value));
  const select = el('select', { id: `status-${enquiry.id}` }, ...STATUSES.map((s) => el('option', { value: s }, s)));
  select.value = enquiry.status;
  select.addEventListener('change', () => run(select, async () => {
    await update(enquiry.id, { status: select.value, is_read: true });
    toast(`Marked as ${select.value}.`);
  }));

  const mailto = `mailto:${encodeURIComponent(enquiry.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(`Your ${enquiry.service} enquiry — Bunny`)}`;
  const details = el('details', { class: `enquiry${enquiry.is_read ? '' : ' is-unread'}`, open: open.has(enquiry.id) },
    el('summary', {},
      el('span', { class: 'enquiry__name' }, enquiry.name),
      el('span', { class: 'enquiry__service' }, enquiry.service),
      el('span', { class: `pill pill--${enquiry.status}` }, enquiry.status),
      el('span', { class: 'enquiry__date' }, formatDate(enquiry.created_at))),
    el('div', { class: 'enquiry__body' },
      el('dl', {},
        field('Client name', enquiry.name),
        field('Email address', el('a', { href: mailto }, enquiry.email)),
        field('Phone number', el('a', { href: `tel:${enquiry.phone.replace(/[^\d+]/g, '')}` }, enquiry.phone)),
        field('Service requested', enquiry.service),
        field('Submitted', formatDate(enquiry.created_at)),
        field('Email notification', { sent: 'Sent to your inbox', failed: 'Failed to send', pending: 'Not confirmed' }[enquiry.email_status])),
      el('p', { class: 'hint' }, 'Project description'),
      el('p', { class: 'enquiry__details' }, enquiry.details),
      el('div', { class: 'enquiry__actions' },
        el('label', { htmlFor: `status-${enquiry.id}` }, 'Status'),
        select,
        el('button', {
          type: 'button', class: 'btn btn--small',
          onclick: (e) => run(e.currentTarget, async () => {
            if (enquiry.is_read) open.delete(enquiry.id);
            await update(enquiry.id, { is_read: !enquiry.is_read });
          }),
        }, enquiry.is_read ? 'Mark unread' : 'Mark read'),
        enquiry.email_status !== 'sent' && el('button', {
          type: 'button', class: 'btn btn--small',
          onclick: (e) => run(e.currentTarget, async () => {
            try {
              await serverCall('/api/admin/notify', { enquiryId: enquiry.id });
              toast('Notification email sent.');
            } finally {
              await loadEnquiries();
            }
          }),
        }, 'Send email again'),
        el('button', {
          type: 'button', class: 'btn btn--small btn--danger',
          onclick: (e) => run(e.currentTarget, async () => {
            if (!confirm(`Delete the enquiry from ${enquiry.name} permanently?`)) return;
            unwrap(await db.from('enquiries').delete().eq('id', enquiry.id));
            open.delete(enquiry.id);
            toast('Enquiry deleted.');
            await loadEnquiries();
          }),
        }, 'Delete'))));

  details.addEventListener('toggle', () => {
    if (!details.open) { open.delete(enquiry.id); return; }
    open.add(enquiry.id);
    if (!enquiry.is_read && details.isConnected) run(null, () => update(enquiry.id, { is_read: true }));
  });
  return el('li', { dataset: { id: enquiry.id } }, details);
}

function render() {
  renderBadge();
  $('#enquiry-stats').replaceChildren(...[
    ['All enquiries', counts.total], ['New', counts.New], ['Contacted', counts.Contacted], ['Completed', counts.Completed],
  ].map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v)))));

  const search = $('#enquiry-search').value.trim().toLowerCase();
  const status = $('#enquiry-status').value;
  const list = enquiries.filter((e) =>
    (!status || e.status === status) &&
    (!search || [e.name, e.email, e.phone, e.service, e.details].join('\n').toLowerCase().includes(search)));
  $('#enquiry-empty').textContent = list.length ? ''
    : enquiries.length ? 'No enquiries match these filters.' : 'No enquiries yet. They will appear here as soon as a client sends one.';

  // Do not rebuild the list while a status menu is being used.
  if (!document.activeElement?.matches('#enquiry-list select:not(:disabled)')) {
    $('#enquiry-list').replaceChildren(...list.map(item));
  }
  $('#enquiry-more').hidden = counts.total <= enquiries.length;
}

const refreshQuietly = () => loadEnquiries().catch((error) => console.error(error));

export function startNotifications() {
  stopNotifications();
  // Instant updates through Supabase Realtime, with regular checks as a backup.
  channel = db.channel('enquiries')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'enquiries' }, refreshQuietly)
    .subscribe();
  timer = setInterval(refreshQuietly, POLL_MS);
}

export function stopNotifications() {
  if (channel) db.removeChannel(channel);
  channel = null;
  clearInterval(timer);
}

export function resetEnquiries() {
  stopNotifications();
  enquiries = [];
  known = null;
  open.clear();
  $('#enquiry-list').replaceChildren();
}

export function initEnquiries() {
  $('#enquiry-search').addEventListener('input', render);
  $('#enquiry-status').addEventListener('change', render);
  $('#refresh-enquiries').addEventListener('click', (e) => run(e.currentTarget, loadEnquiries));
  $('#enquiry-more').addEventListener('click', (e) => run(e.currentTarget, () => { limit += PAGE; return loadEnquiries(); }));
  $('#new-banner').addEventListener('click', () => { location.hash = 'enquiries'; });
  addEventListener('hashchange', renderBadge);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && channel) refreshQuietly(); });

  const alerts = $('#alerts');
  alerts.hidden = !('Notification' in window) || Notification.permission !== 'default';
  alerts.addEventListener('click', async () => {
    const result = await Notification.requestPermission();
    alerts.hidden = result !== 'default';
    if (result === 'granted') toast('Desktop alerts are on while this dashboard is open.');
  });
}
