-- BUNNY portfolio: database, security policies and storage.
-- Run this whole file once in Supabase > SQL Editor. It is safe to run again.

-- ───────────────────────── Tables ─────────────────────────

-- Who is allowed to manage the site. Rows are added only from the SQL editor.
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (char_length(btrim(name)) between 1 and 60),
  slug       text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sort_order int  not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.videos (
  id                   uuid primary key default gen_random_uuid(),
  title                text not null check (char_length(btrim(title)) between 1 and 120),
  description          text not null default '' check (char_length(description) <= 3000),
  category_id          uuid not null references public.categories (id) on delete restrict,
  source_type          text not null default 'upload' check (source_type in ('upload', 'youtube')),
  youtube_id           text check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  storage_path         text,
  cloudinary_public_id text,
  cloudinary_version   bigint,
  width                int,
  height               int,
  duration             numeric,
  thumbnail_url        text,
  thumbnail_path       text,
  is_published         boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- A video cannot be published unless there is something to play.
  constraint videos_publishable check (
    not is_published
    or (source_type = 'youtube' and youtube_id is not null)
    or (source_type = 'upload'  and cloudinary_public_id is not null)
  )
);

-- The one video shown in the website's Showreel section.
alter table public.videos add column if not exists is_showreel boolean not null default false;
create unique index if not exists videos_one_showreel on public.videos (is_showreel) where is_showreel;

create index if not exists videos_public_idx   on public.videos (is_published, created_at desc);
create index if not exists videos_category_idx on public.videos (category_id);

create table if not exists public.enquiries (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 2 and 100),
  email        text not null check (char_length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone        text not null check (char_length(btrim(phone)) between 7 and 30),
  service      text not null check (char_length(btrim(service)) between 1 and 80),
  details      text not null check (char_length(btrim(details)) between 10 and 4000),
  status       text not null default 'New' check (status in ('New', 'Contacted', 'Completed')),
  is_read      boolean not null default false,
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'failed')),
  ip_hash      text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists enquiries_created_idx on public.enquiries (created_at desc);
create index if not exists enquiries_rate_idx    on public.enquiries (ip_hash, created_at desc);

-- ───────────────────────── Functions and triggers ─────────────────────────

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()));
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists videos_touch on public.videos;
create trigger videos_touch before update on public.videos
  for each row execute function public.touch_updated_at();

drop trigger if exists enquiries_touch on public.enquiries;
create trigger enquiries_touch before update on public.enquiries
  for each row execute function public.touch_updated_at();

-- Choosing a new showreel removes the mark from the previous one.
create or replace function public.single_showreel()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.is_showreel then
    update public.videos set is_showreel = false where is_showreel and id <> new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists videos_single_showreel on public.videos;
create trigger videos_single_showreel before insert or update of is_showreel on public.videos
  for each row execute function public.single_showreel();

-- Website settings: always exactly one row (id = 1). Empty values mean "use the built-in text".
create table if not exists public.site_settings (
  id               int primary key default 1 check (id = 1),
  portfolio_name   text not null default '' check (char_length(portfolio_name) <= 60),
  hero_heading     text not null default '' check (char_length(hero_heading) <= 160),
  hero_description text not null default '' check (char_length(hero_description) <= 600),
  hero_video_url   text,
  hero_video_path  text,
  skills           text[] not null default '{}' check (cardinality(skills) <= 30),
  software         text[] not null default '{}' check (cardinality(software) <= 30),
  contact_email    text not null default '' check (contact_email = '' or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  social_links     jsonb not null default '[]' check (jsonb_typeof(social_links) = 'array' and jsonb_array_length(social_links) <= 10),
  footer_text      text not null default '' check (char_length(footer_text) <= 200),
  updated_at       timestamptz not null default now()
);

-- ───────────────────────── Row Level Security ─────────────────────────

alter table public.admins     enable row level security;
alter table public.categories enable row level security;
alter table public.videos     enable row level security;
alter table public.enquiries  enable row level security;
alter table public.site_settings enable row level security;

-- Start from zero privileges, then grant only what is needed.
revoke all on public.admins, public.categories, public.videos, public.enquiries, public.site_settings from anon, authenticated;

grant select on public.site_settings to anon, authenticated;
grant insert, update on public.site_settings to authenticated;

grant select on public.admins to authenticated;

grant select on public.categories to anon, authenticated;
grant insert, update, delete on public.categories to authenticated;

-- Visitors may read only display columns (never storage paths).
grant select (id, title, description, category_id, source_type, youtube_id,
              cloudinary_public_id, cloudinary_version, width, height, duration,
              thumbnail_url, is_published, is_showreel, created_at)
  on public.videos to anon;
grant select, insert, update, delete on public.videos to authenticated;

-- Visitors get NO access to enquiries. The website's server function inserts them.
grant select, delete on public.enquiries to authenticated;
grant update (status, is_read) on public.enquiries to authenticated;

grant all on public.admins, public.categories, public.videos, public.enquiries, public.site_settings to service_role;

drop policy if exists "anyone reads settings" on public.site_settings;
create policy "anyone reads settings" on public.site_settings
  for select to anon, authenticated using (true);

drop policy if exists "admin writes settings" on public.site_settings;
create policy "admin writes settings" on public.site_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin reads own row" on public.admins;
create policy "admin reads own row" on public.admins
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "anyone reads categories" on public.categories;
create policy "anyone reads categories" on public.categories
  for select to anon, authenticated using (true);

drop policy if exists "admin manages categories" on public.categories;
create policy "admin manages categories" on public.categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "anyone reads published videos" on public.videos;
create policy "anyone reads published videos" on public.videos
  for select to anon, authenticated using (is_published);

drop policy if exists "admin manages videos" on public.videos;
create policy "admin manages videos" on public.videos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin reads enquiries" on public.enquiries;
create policy "admin reads enquiries" on public.enquiries
  for select to authenticated using (public.is_admin());

drop policy if exists "admin updates enquiries" on public.enquiries;
create policy "admin updates enquiries" on public.enquiries
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin deletes enquiries" on public.enquiries;
create policy "admin deletes enquiries" on public.enquiries
  for delete to authenticated using (public.is_admin());

-- ───────────────────────── Storage ─────────────────────────

-- site: public homepage background video (MP4, up to 20 MB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site', 'site', true, 20971520, array['video/mp4'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- originals: private master files. thumbnails: public images.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('originals', 'originals', false, array['video/*'])
on conflict (id) do update set public = false, allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('thumbnails', 'thumbnails', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "bunny admin manages media" on storage.objects;
create policy "bunny admin manages media" on storage.objects
  for all to authenticated
  using      (bucket_id in ('originals', 'thumbnails', 'site') and public.is_admin())
  with check (bucket_id in ('originals', 'thumbnails', 'site') and public.is_admin());

-- ───────────────────────── Live dashboard notifications ─────────────────────────

do $$
begin
  alter publication supabase_realtime add table public.enquiries;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- ───────────────────────── Categories ─────────────────────────

insert into public.categories (name, slug, sort_order) values
  ('Color Grading',         'color-grading',    10),
  ('Transitions',           'transitions',      20),
  ('Visual Effects (VFX)',  'visual-effects',   30),
  ('Cinematic Edits',       'cinematic-edits',  40),
  ('Instagram Reels',       'instagram-reels',  50),
  ('YouTube Videos',        'youtube-videos',   60),
  ('Automotive Edits',      'automotive-edits', 70),
  ('Other',                 'other',            80)
on conflict do nothing;
