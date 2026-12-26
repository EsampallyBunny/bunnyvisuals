// Small helpers shared by the server functions.
export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function env(name, { required = true } = {}) {
  const value = (process.env[name] || '').trim();
  if (!value && required) throw new HttpError(503, `The server is not configured yet (missing ${name}).`);
  return value;
}

// Same-origin requests are always allowed. Add other sites (for example your
// Framer site) to ALLOWED_ORIGINS, separated by commas.
function corsHeaders(req) {
  const origin = req.headers.get('origin');
  if (!origin) return {};
  const allowed = (process.env.ALLOWED_ORIGINS || '')
    .split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
  if (!allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

export function isAllowedOrigin(req) {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  if (corsHeaders(req)['Access-Control-Allow-Origin']) return true;
  try {
    const host = req.headers.get('host') || new URL(req.url).host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Wraps a POST handler with CORS, JSON parsing and safe error responses. */
export function postHandler(fn) {
  return async (req, context = {}) => {
    const headers = { 'Cache-Control': 'no-store', ...corsHeaders(req) };
    const send = (status, body) => Response.json(body, { status, headers });
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' });
      if (!isAllowedOrigin(req)) return send(403, { error: 'This website is not allowed to use this service.' });
      const text = await req.text();
      if (text.length > 20000) return send(413, { error: 'Request is too large.' });
      let body;
      try { body = JSON.parse(text || '{}'); } catch { return send(400, { error: 'Invalid request.' }); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'Invalid request.' });
      return send(200, await fn({ req, body, context }));
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message, fields: error.fields });
      console.error(error);
      return send(500, { error: 'Something went wrong on the server. Please try again.' });
    }
  };
}
