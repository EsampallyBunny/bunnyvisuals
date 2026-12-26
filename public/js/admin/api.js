// Shared dashboard services: Supabase client, server calls and messages.
import { $, el } from '../dom.js';

export const config = window.BUNNY_CONFIG || {};
export const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey);

export const db = configured
  ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey)
  : null;

/** Supabase returns { data, error } instead of throwing. */
export function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

export async function accessToken() {
  const { data } = await db.auth.getSession();
  if (!data.session) throw new Error('Your session has expired. Please sign in again.');
  return data.session.access_token;
}

/** Call one of the private server functions as the signed-in admin. */
export async function serverCall(path, body) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken()}` },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new Error(error.message === 'Failed to fetch' ? 'Could not reach the server. Check your connection.' : error.message);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || `The server did not respond correctly (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return result;
}

export function toast(text, tone = 'info') {
  const node = el('div', { class: `toast${tone === 'error' ? ' toast--error' : ''}` }, text);
  $('#toasts').append(node);
  setTimeout(() => node.remove(), tone === 'error' ? 9000 : 5000);
}

/** Run a button action once, showing any error to the user. */
export async function run(button, task) {
  if (button) button.disabled = true;
  try {
    await task();
  } catch (error) {
    console.error(error);
    toast(error.message, 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

export const formatDate = (value) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
