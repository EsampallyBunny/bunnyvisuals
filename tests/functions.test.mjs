// Checks the server functions with Supabase, Cloudinary and Resend simulated.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import enquiry from '../netlify/functions/enquiry.mjs';
import media from '../netlify/functions/media.mjs';
import notify from '../netlify/functions/notify.mjs';
import { sign } from '../netlify/lib/cloudinary.mjs';
import { buildEmail } from '../netlify/lib/email.mjs';
import { cloudinaryUrls, eagerTransformations, youtubeId } from '../public/js/media-urls.js';
import { validateEnquiry } from '../public/js/validate.js';
import { isSecretKey } from '../scripts/build.mjs';

Object.assign(process.env, {
  SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test',
  RESEND_API_KEY: 're_test', CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'secret', ALLOWED_ORIGINS: 'https://bunny.framer.website', SITE_URL: 'https://bunny.test',
});

const realFetch = globalThis.fetch;
let calls;
let world;
beforeEach(() => {
  calls = [];
  world = { recent: 0, resendStatus: 200, isAdmin: true, validToken: true };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input.url || input);
    const method = init.method || 'GET';
    calls.push({ url, method, body: init.body, headers: new Headers(init.headers) });
    if (url.host === 'api.resend.com') return Response.json({ id: 'mail' }, { status: world.resendStatus });
    if (url.pathname === '/auth/v1/user') {
      return world.validToken ? Response.json({ id: 'user-1' }) : Response.json({ msg: 'bad token' }, { status: 401 });
    }
    if (url.pathname === '/rest/v1/admins') return Response.json(world.isAdmin ? [{ user_id: 'user-1' }] : []);
    if (url.pathname === '/rest/v1/enquiries') {
      if (method === 'HEAD') return new Response(null, { headers: { 'content-range': `*/${world.recent}` } });
      if (method === 'POST') return Response.json({ ...JSON.parse(init.body), id: 'enquiry-1', created_at: new Date().toISOString() }, { status: 201 });
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const good = { name: 'Asha', email: 'Asha@Example.com', phone: '+91 98765 43210', service: 'Color grading', details: 'Please grade my short film.' };
const request = (body, headers = {}) => new Request('https://bunny.test/api/enquiry', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('a valid enquiry is saved, then emailed to the owner', async () => {
  const response = await enquiry(request({ ...good, status: 'Completed', is_read: true }), { ip: '1.2.3.4' });
  assert.equal(response.status, 200);
  const saved = JSON.parse(calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('enquiries')).body);
  assert.equal(saved.email, 'asha@example.com');
  assert.equal(saved.status, undefined, 'visitors cannot set the status');
  assert.equal(saved.is_read, undefined);
  assert.match(saved.ip_hash, /^[0-9a-f]{64}$/);
  const mail = JSON.parse(calls.find((c) => c.url.host === 'api.resend.com').body);
  assert.deepEqual(mail.to, ['esampallybunny083@gmail.com']);
  assert.equal(mail.reply_to, 'asha@example.com');
  assert.deepEqual(JSON.parse(calls.at(-1).body), { email_status: 'sent' });
});

test('the enquiry is kept when the email service fails', async () => {
  world.resendStatus = 403;
  const response = await enquiry(request(good), { ip: '1.2.3.4' });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(calls.at(-1).body), { email_status: 'failed' });
});

test('every field is required', async () => {
  const response = await enquiry(request({}), {});
  assert.equal(response.status, 422);
  assert.deepEqual(Object.keys((await response.json()).fields), ['name', 'email', 'phone', 'service', 'details']);
  assert.equal(calls.length, 0);
});

test('spam trap, rate limit, foreign websites and wrong methods are handled', async () => {
  assert.equal((await enquiry(request({ ...good, website: 'spam' }), {})).status, 200);
  assert.equal(calls.length, 0);
  world.recent = 5;
  assert.equal((await enquiry(request(good), {})).status, 429);
  assert.equal((await enquiry(request(good, { origin: 'https://evil.example' }), {})).status, 403);
  assert.equal((await enquiry(new Request('https://bunny.test/api/enquiry'), {})).status, 405);
});

test('an allowed Framer site receives CORS headers', async () => {
  const response = await enquiry(request(good, { origin: 'https://bunny.framer.website' }), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://bunny.framer.website');
});

test('private endpoints reject visitors, expired sessions and non-admins', async () => {
  for (const handler of [media, notify]) {
    assert.equal((await handler(request({ action: 'delete' }))).status, 401);
    const auth = { authorization: 'Bearer token' };
    world.validToken = false;
    assert.equal((await handler(request({ action: 'delete' }, auth))).status, 401);
    world.validToken = true;
    world.isAdmin = false;
    assert.equal((await handler(request({ action: 'delete' }, auth))).status, 403);
  }
});

test('missing configuration gives a clear message', async () => {
  const saved = process.env.SUPABASE_URL;
  delete process.env.SUPABASE_URL;
  const response = await enquiry(request(good), {});
  process.env.SUPABASE_URL = saved;
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /SUPABASE_URL/);
});

test('Cloudinary signature matches the documented algorithm', () => {
  // Example from Cloudinary's "Generating authentication signatures" guide.
  assert.equal(sign({ timestamp: 1315060510, public_id: 'sample_image', eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop' }, 'abcd'),
    'bfd09f95f331f558cbd1320e67aa8d488770583e');
});

test('streaming addresses allow 4K only for sources above 1080p', () => {
  const urls = (width, height) => cloudinaryUrls('demo', { cloudinary_public_id: 'a/b', cloudinary_version: 5, width, height });
  assert.equal(urls(1920, 1080).hls, 'https://res.cloudinary.com/demo/video/upload/sp_auto/v5/a/b.m3u8');
  assert.match(urls(3840, 2160).hls, /sp_auto:maxres_2160p/);
  assert.match(urls(2160, 3840).hls, /maxres_2160p/);
  assert.equal(eagerTransformations(3840, 2160)[0], 'sp_auto:maxres_2160p/m3u8');
});

test('YouTube links are recognised', () => {
  for (const link of ['https://youtu.be/7NWLVjrzFls?si=6UfRMkB2rBJwIAD4', 'https://www.youtube.com/watch?v=7NWLVjrzFls', 'https://youtube.com/shorts/7NWLVjrzFls']) {
    assert.equal(youtubeId(link), '7NWLVjrzFls');
  }
  assert.equal(youtubeId('https://example.com/watch?v=7NWLVjrzFls'), null);
});

test('client text cannot inject HTML into the email', () => {
  const mail = buildEmail({ ...good, name: '<img src=x>\r\nBcc: x', details: '<script>1</script>' });
  assert.doesNotMatch(mail.html, /<script>|<img/);
  assert.doesNotMatch(mail.subject, /[\r\n]/);
});

test('bad phone numbers and services are rejected', () => {
  assert.ok(validateEnquiry({ ...good, phone: 'call me' }).errors.phone);
  assert.ok(validateEnquiry({ ...good, service: 'Hacking' }).errors.service);
});

test('the build refuses to publish a secret key', () => {
  const jwt = (role) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`;
  assert.ok(isSecretKey('sb_secret_abc'));
  assert.ok(isSecretKey(jwt('service_role')));
  assert.ok(!isSecretKey(jwt('anon')));
  assert.ok(!isSecretKey('sb_publishable_abc'));
});
