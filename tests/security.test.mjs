// Runs the real SQL files in an in-memory Postgres and checks who can do what.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const ADMIN = '11111111-1111-1111-1111-111111111111';
const STRANGER = '22222222-2222-2222-2222-222222222222';
const sql = (path) => readFile(new URL(path, import.meta.url), 'utf8');
let db;

/** Run a query the way Supabase would for a visitor, user or admin. */
async function as(role, userId, query) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${userId ? JSON.stringify({ sub: userId }) : ''}', false); set role ${role};`);
  try { return await db.query(query); }
  finally { await db.exec('reset role;'); }
}
const anon = (q) => as('anon', null, q);
const stranger = (q) => as('authenticated', STRANGER, q);
const admin = (q) => as('authenticated', ADMIN, q);
const denied = (promise) => assert.rejects(promise, /permission denied|row-level security/);

before(async () => {
  db = new PGlite();
  await db.exec(await sql('./supabase-stub.sql'));
  await db.exec(await sql('../supabase/01_schema.sql'));
  await db.exec(await sql('../supabase/01_schema.sql')); // safe to run twice
  await db.exec(`insert into auth.users values ('${ADMIN}', 'esampallybunny083@gmail.com'), ('${STRANGER}', 'someone@example.com')`);
  await db.exec(await sql('../supabase/02_make_admin.sql'));
  await db.exec(`
    insert into videos (title, category_id, source_type, youtube_id, is_published)
      select 'Live', id, 'youtube', '7NWLVjrzFls', true from categories where slug = 'other';
    insert into videos (title, category_id) select 'Secret draft', id from categories where slug = 'other';
    insert into enquiries (name, email, phone, service, details)
      values ('Private Client', 'client@example.com', '+91 98765 43210', 'Color grading', 'A confidential project brief.');
  `);
});

test('the eight categories exist and only the owner is admin', async () => {
  assert.equal((await anon('select * from categories')).rows.length, 8);
  const { rows } = await db.query('select user_id from admins');
  assert.deepEqual(rows.map((r) => r.user_id), [ADMIN]);
});

test('visitors see only published videos and no private columns', async () => {
  assert.deepEqual((await anon('select title from videos')).rows, [{ title: 'Live' }]);
  await denied(anon('select storage_path from videos'));
  await denied(anon('select * from videos'));
});

test('visitors cannot change anything', async () => {
  await denied(anon("update videos set title = 'hacked'"));
  await denied(anon('delete from videos'));
  await denied(anon("insert into categories (name, slug) values ('x', 'x')"));
  await denied(anon('delete from categories'));
  await denied(anon('select * from admins'));
  await denied(anon(`insert into admins values ('${STRANGER}')`));
});

test('visitors cannot read or write enquiries directly', async () => {
  await denied(anon('select * from enquiries'));
  await denied(anon("insert into enquiries (name,email,phone,service,details) values ('ab','a@b.co','1234567','Other','0123456789')"));
  await denied(anon('delete from enquiries'));
});

test('a signed-in non-admin gets no extra access', async () => {
  assert.equal((await stranger('select * from enquiries')).rows.length, 0);
  assert.equal((await stranger('select * from videos')).rows.length, 1);
  assert.equal((await stranger("update videos set title = 'hacked'")).affectedRows, 0);
  assert.equal((await stranger('delete from videos')).affectedRows, 0);
  assert.equal((await stranger("update enquiries set status = 'Completed'")).affectedRows, 0);
  assert.equal((await stranger('delete from enquiries')).affectedRows, 0);
  await denied(stranger("insert into categories (name, slug) values ('x', 'x')"));
  await denied(stranger(`insert into admins values ('${STRANGER}')`));
  await denied(stranger("insert into storage.objects (bucket_id, name) values ('originals', 'x')"));
});

test('the admin manages videos, categories, files and enquiries', async () => {
  assert.equal((await admin('select * from videos')).rows.length, 2);
  assert.equal((await admin('select * from enquiries')).rows.length, 1);
  await admin("insert into categories (name, slug) values ('Weddings', 'weddings')");
  await admin("insert into storage.objects (bucket_id, name) values ('originals', 'a/1.mp4')");
  await assert.rejects(admin("insert into storage.objects (bucket_id, name) values ('elsewhere', 'a')"), /row-level security/);
  for (const status of ['Contacted', 'Completed', 'New']) {
    assert.equal((await admin(`update enquiries set status = '${status}', is_read = true`)).affectedRows, 1);
  }
  await assert.rejects(admin("update enquiries set status = 'Archived'"), /check constraint/);
  await denied(admin("update enquiries set email = 'changed@example.com'"));
  assert.equal((await admin('delete from enquiries')).affectedRows, 1);
});

test('a video without media cannot be published; used categories cannot be deleted', async () => {
  await assert.rejects(admin("update videos set is_published = true where title = 'Secret draft'"), /videos_publishable/);
  await assert.rejects(admin("delete from categories where slug = 'other'"), /foreign key/);
});

test('publishing and unpublishing controls what visitors see', async () => {
  await admin("update videos set cloudinary_public_id = 'bunny-portfolio/x', is_published = true where title = 'Secret draft'");
  assert.equal((await anon('select id from videos')).rows.length, 2);
  await admin('update videos set is_published = false');
  assert.equal((await anon('select id from videos')).rows.length, 0);
});

test('only one video is the showreel, and only the admin can choose it', async () => {
  await admin("update videos set is_showreel = true where title = 'Live'");
  await admin("update videos set is_showreel = true where title = 'Secret draft'");
  assert.deepEqual((await admin('select title from videos where is_showreel')).rows, [{ title: 'Secret draft' }]);
  await denied(anon('update videos set is_showreel = false'));
  assert.equal((await stranger('update videos set is_showreel = false')).affectedRows, 0);
  assert.equal((await anon('select is_showreel from videos')).rows.length, 0, 'drafts stay hidden');
});

test('website settings are public to read but only the admin can change them', async () => {
  assert.equal((await anon('select * from site_settings')).rows.length, 0);
  await denied(anon("insert into site_settings (id, portfolio_name) values (1, 'x')"));
  await assert.rejects(stranger("insert into site_settings (id, portfolio_name) values (1, 'x')"), /row-level security/);
  await admin("insert into site_settings (id, portfolio_name, skills) values (1, 'Bunny', '{Color Grading}')");
  assert.equal((await anon('select portfolio_name from site_settings')).rows[0].portfolio_name, 'Bunny');
  await denied(anon("update site_settings set portfolio_name = 'hacked'"));
  assert.equal((await stranger("update site_settings set portfolio_name = 'hacked'")).affectedRows, 0);
  await assert.rejects(admin("insert into site_settings (id) values (2)"), /check constraint/);
  await assert.rejects(admin("update site_settings set contact_email = 'nope'"), /check constraint/);
  await assert.rejects(stranger("insert into storage.objects (bucket_id, name) values ('site', 'x')"), /row-level security/);
  await admin("insert into storage.objects (bucket_id, name) values ('site', 'hero/1.mp4')");
});
