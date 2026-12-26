// Admin only: send the email notification for an enquiry again.
import { HttpError, postHandler } from '../lib/http.mjs';
import { requireAdmin } from '../lib/supabase.mjs';
import { sendNotification } from '../lib/email.mjs';
import { isUuid } from '../../public/js/validate.js';

export default postHandler(async ({ req, body }) => {
  const { db } = await requireAdmin(req);
  if (!isUuid(body.enquiryId)) throw new HttpError(400, 'Invalid enquiry.');
  const { data, error } = await db.from('enquiries').select('*').eq('id', body.enquiryId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, 'Enquiry not found.');
  const sent = await sendNotification(data);
  await db.from('enquiries').update({ email_status: sent ? 'sent' : 'failed' }).eq('id', data.id);
  if (!sent) throw new HttpError(502, 'Email could not be sent. Check your Resend settings and function logs.');
  return { ok: true };
});

export const config = { path: '/api/admin/notify' };
