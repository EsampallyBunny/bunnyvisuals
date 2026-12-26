
import { createClient } from '@supabase/supabase-js';
import { validateEnquiry } from '../../public/js/validate.js';

const MAX_PER_HOUR = 5;

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function hashIp(salt, ip) {
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

function buildEmail(enquiry, siteUrl) {
  const rows = [
    ['Client name', enquiry.name],
    ['Email', enquiry.email],
    ['Phone', enquiry.phone],
    ['Service', enquiry.service],
    [
      'Received',
      new Date(enquiry.created_at || Date.now())
        .toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST',
    ],
  ];

  const adminUrl = siteUrl
    ? `${siteUrl.replace(/\/$/, '')}/admin.html`
    : '';

  const html = `<div style="background:#0b0a08;padding:28px;font-family:Arial,sans-serif;color:#f3ecdd">
    <h1 style="color:#d4af5f;font-size:20px;letter-spacing:4px;margin:0 0 20px">BUNNY · NEW ENQUIRY</h1>
    <table cellpadding="6" style="border-collapse:collapse;color:#f3ecdd;font-size:14px">
      ${rows.map(([key, value]) =>
        `<tr><td style="color:#a89f8c">${key}</td><td>${escapeHtml(value)}</td></tr>`
      ).join('')}
    </table>
    <p style="color:#a89f8c;margin:20px 0 6px;font-size:14px">Project details</p>
    <p style="white-space:pre-wrap;border-left:3px solid #d4af5f;padding-left:12px;margin:0;font-size:14px">${escapeHtml(enquiry.details)}</p>
    ${adminUrl ? `<p style="margin-top:24px"><a style="color:#d4af5f" href="${escapeHtml(adminUrl)}">Open your dashboard</a></p>` : ''}
  </div>`;

  const text = [
    ...rows.map(([key, value]) => `${key}: ${value}`),
    '',
    'Project details:',
    enquiry.details,
    '',
    adminUrl,
  ].join('\n');

  return {
    subject: `New enquiry from ${enquiry.name} (${enquiry.service})`
      .replace(/[\r\n]+/g, ' '),
    html,
    text,
  };
}

async function sendNotification(enquiry, env) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `enquiry-${enquiry.id}`,
      },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'BUNNY Portfolio <onboarding@resend.dev>',
        to: [env.NOTIFY_EMAIL || 'esampallybunny083@gmail.com'],
        reply_to: enquiry.email,
        ...buildEmail(enquiry, env.SITE_URL || 'https://bunnyvisuals.pages.dev'),
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      console.error('Resend error:', response.status, await response.text());
    }

    return response.ok;
  } catch (error) {
    console.error('Email notification failed:', error);
    return false;
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return json({ error: 'Server configuration is incomplete.' }, 503);
    }

    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > 20000) {
      return json({ error: 'Request is too large.' }, 413);
    }

    const rawBody = await request.text();
    if (rawBody.length > 20000) {
      return json({ error: 'Request is too large.' }, 413);
    }

    let body;
    try {
      body = JSON.parse(rawBody || '{}');
    } catch {
      return json({ error: 'Invalid request.' }, 400);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'Invalid request.' }, 400);
    }

    // Only allow requests from this website and explicitly approved origins.
    const origin = request.headers.get('origin');
    if (origin) {
      const allowedOrigins = (env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((item) => item.trim().replace(/\/$/, ''))
        .filter(Boolean);

      const requestHost = new URL(request.url).host;
      let originHost = '';

      try {
        originHost = new URL(origin).host;
      } catch {
        return json({ error: 'This website is not allowed to use this service.' }, 403);
      }

      if (originHost !== requestHost && !allowedOrigins.includes(origin.replace(/\/$/, ''))) {
        return json({ error: 'This website is not allowed to use this service.' }, 403);
      }
    }

    // Honeypot: silently accept automated bot submissions.
    if (body.website) return json({ ok: true });

    const { values, errors } = validateEnquiry(body);

    if (Object.keys(errors).length) {
      return json({
        error: 'Please correct the highlighted fields.',
        fields: errors,
      }, 422);
    }

    const db = createClient(
      env.SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const salt = env.IP_HASH_SALT || env.SUPABASE_SERVICE_ROLE_KEY;
    const ipHash = await hashIp(salt, ip);

    const since = new Date(Date.now() - 3600_000).toISOString();

    const { count, error: countError } = await db
      .from('enquiries')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipHash)
      .gte('created_at', since);

    if (countError) throw new Error(countError.message);

    if (count >= MAX_PER_HOUR) {
      return json({
        error: 'You have sent several enquiries already. Please try again later or email directly.',
      }, 429);
    }

    const { data, error } = await db
      .from('enquiries')
      .insert({ ...values, ip_hash: ipHash })
      .select()
      .single();

    if (error) throw new Error(error.message);

    const sent = await sendNotification(data, env);

    const { error: statusError } = await db
      .from('enquiries')
      .update({ email_status: sent ? 'sent' : 'failed' })
      .eq('id', data.id);

    if (statusError) console.error('Email status update failed:', statusError.message);

    return json({ ok: true });
  } catch (error) {
    console.error('Enquiry function error:', error);
    return json({
      error: 'Something went wrong on the server. Please try again.',
    }, 500);
  }
}
