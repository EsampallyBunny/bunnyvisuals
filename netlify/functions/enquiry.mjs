// Public endpoint: saves a client enquiry and emails the notification.
import { createHash } from 'node:crypto';
import { env, HttpError, postHandler } from '../lib/http.mjs';
import { serviceClient } from '../lib/supabase.mjs';
import { sendNotification } from '../lib/email.mjs';
import { validateEnquiry } from '../../public/js/validate.js';

const MAX_PER_HOUR = 5;

export default postHandler(async ({ req, body, context }) => {
  // Honeypot: real people never see or fill this field.
  if (body.website) return { ok: true };

  const { values, errors } = validateEnquiry(body);
  if (Object.keys(errors).length) throw new HttpError(422, 'Please correct the highlighted fields.', errors);

  const db = serviceClient();
  const ip = context.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
  const salt = env('IP_HASH_SALT', { required: false }) || env('SUPABASE_SERVICE_ROLE_KEY');
  const ipHash = createHash('sha256').update(`${salt}:${ip}`).digest('hex');

  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count, error: countError } = await db
    .from('enquiries').select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash).gte('created_at', since);
  if (countError) throw new Error(countError.message);
  if (count >= MAX_PER_HOUR) {
    throw new HttpError(429, 'You have sent several enquiries already. Please try again later or email directly.');
  }

  const { data, error } = await db
    .from('enquiries').insert({ ...values, ip_hash: ipHash }).select().single();
  if (error) throw new Error(error.message);

  const sent = await sendNotification(data);
  const { error: statusError } = await db
    .from('enquiries').update({ email_status: sent ? 'sent' : 'failed' }).eq('id', data.id);
  if (statusError) console.error(statusError.message);

  // The enquiry is saved even if the email failed; the dashboard shows it.
  return { ok: true };
});

export const config = {
  path: '/api/enquiry',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
