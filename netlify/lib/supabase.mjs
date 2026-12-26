// Server-only Supabase client. The secret key never reaches the browser.
import { createClient } from '@supabase/supabase-js';
import { env, HttpError } from './http.mjs';

export function serviceClient() {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Rejects the request unless it carries a valid session of the authorised admin. */
export async function requireAdmin(req) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Please sign in.');
  const db = serviceClient();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'Your session has expired. Please sign in again.');
  const { data: admin, error: adminError } = await db
    .from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  if (adminError) throw new Error(adminError.message);
  if (!admin) throw new HttpError(403, 'This account is not authorised.');
  return { db, user: data.user };
}
