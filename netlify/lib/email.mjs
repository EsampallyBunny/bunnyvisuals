// Email notification through Resend.
import { env } from './http.mjs';

const escape = (value) => String(value).replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function buildEmail(enquiry, siteUrl = '') {
  const rows = [
    ['Client name', enquiry.name],
    ['Email', enquiry.email],
    ['Phone', enquiry.phone],
    ['Service', enquiry.service],
    ['Received', new Date(enquiry.created_at || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST'],
  ];
  const adminUrl = siteUrl ? `${siteUrl.replace(/\/$/, '')}/admin.html` : '';
  const html = `<div style="background:#0b0a08;padding:28px;font-family:Arial,sans-serif;color:#f3ecdd">
  <h1 style="color:#d4af5f;font-size:20px;letter-spacing:4px;margin:0 0 20px">BUNNY · NEW ENQUIRY</h1>
  <table cellpadding="6" style="border-collapse:collapse;color:#f3ecdd;font-size:14px">
  ${rows.map(([k, v]) => `<tr><td style="color:#a89f8c">${k}</td><td>${escape(v)}</td></tr>`).join('')}
  </table>
  <p style="color:#a89f8c;margin:20px 0 6px;font-size:14px">Project details</p>
  <p style="white-space:pre-wrap;border-left:3px solid #d4af5f;padding-left:12px;margin:0;font-size:14px">${escape(enquiry.details)}</p>
  ${adminUrl ? `<p style="margin-top:24px"><a style="color:#d4af5f" href="${escape(adminUrl)}">Open your dashboard</a></p>` : ''}
</div>`;
  const text = [...rows.map(([k, v]) => `${k}: ${v}`), '', 'Project details:', enquiry.details, '', adminUrl].join('\n');
  const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ');
  return { subject: oneLine(`New enquiry from ${enquiry.name} (${enquiry.service})`), html, text };
}

/** Returns true when Resend accepted the message. Never throws. */
export async function sendNotification(enquiry) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `enquiry-${enquiry.id}`,
      },
      body: JSON.stringify({
        from: env('RESEND_FROM', { required: false }) || 'BUNNY Portfolio <onboarding@resend.dev>',
        to: [env('NOTIFY_EMAIL', { required: false }) || 'esampallybunny083@gmail.com'],
        reply_to: enquiry.email,
        ...buildEmail(enquiry, process.env.SITE_URL || process.env.URL || ''),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) console.error('Resend error', response.status, await response.text());
    return response.ok;
  } catch (error) {
    console.error('Email notification failed:', error.message);
    return false;
  }
}
