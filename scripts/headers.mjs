// Security headers, used by the local server and written to dist/_headers for Netlify.
export function securityHeaders({ supabaseUrl = '' } = {}) {
  const supabase = ['https://*.supabase.co', 'wss://*.supabase.co'];
  // Support a custom Supabase domain or a local Supabase.
  if (supabaseUrl) {
    try {
      const url = new URL(supabaseUrl);
      if (!url.hostname.endsWith('.supabase.co')) supabase.push(url.origin, url.origin.replace(/^http/, 'ws'));
    } catch { /* ignore an invalid address */ }
  }
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: https: ${supabase.slice(2).join(' ')}`.trim(),
    `media-src 'self' blob: https://res.cloudinary.com ${supabase[0]}`,
    `connect-src 'self' ${supabase.join(' ')} https://res.cloudinary.com https://api.cloudinary.com`,
    'frame-src https://www.youtube-nocookie.com https://www.youtube.com',
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  return {
    '/*': {
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    },
    '/admin.html': {
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'no-store',
    },
  };
}
